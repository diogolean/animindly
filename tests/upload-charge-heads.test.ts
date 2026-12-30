import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  blobAccess,
  CHARGE_HEAD_FILES,
  CHARGE_HEAD_MAX_BYTES,
  ChargeHeadUploadError,
  DEFAULT_HEADS_DIR,
  loadChargeHeads,
  parseArgs,
  redactSecrets,
  uploadChargeHeads,
} from "../scripts/upload-charge-heads.mjs";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function tinyPng(fill = 1): Buffer {
  return Buffer.concat([PNG_MAGIC, Buffer.from([fill, 2, 3, 4])]);
}

function writeHeads(dir: string, overrides: Partial<Record<(typeof CHARGE_HEAD_FILES)[number], Buffer>> = {}) {
  mkdirSync(dir, { recursive: true });
  for (const file of CHARGE_HEAD_FILES) {
    writeFileSync(path.join(dir, file), overrides[file] ?? tinyPng(file.length));
  }
}

const temps: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "charge-heads-"));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("upload-charge-heads args and access", () => {
  it("defaults the folder and matches blobAccess()", () => {
    const parsed = parseArgs([]);
    assert.equal(parsed.folder, DEFAULT_HEADS_DIR);
    assert.equal(parsed.dryRun, false);
    assert.equal(blobAccess({}), "public");
    assert.equal(blobAccess({ ANIMINDLY_BLOB_ACCESS: "private" }), "private");
    assert.equal(blobAccess({ ANIMIND_BLOB_ACCESS: "private" }), "private");
    assert.equal(blobAccess({ ANIMINDLY_BLOB_ACCESS: "public" }), "public");
  });
});

describe("upload-charge-heads validation", () => {
  it("rejects a missing file, a non-PNG, and a file over 10MB", () => {
    const dir = tempDir();
    writeHeads(dir);
    rmSync(path.join(dir, "head_3q_left.png"));
    assert.throws(() => loadChargeHeads(dir), (error: unknown) => {
      assert.ok(error instanceof ChargeHeadUploadError);
      assert.match(error.message, /head_3q_left\.png/);
      return true;
    });

    writeHeads(dir, { "head_front.png": Buffer.from("not-a-png") });
    assert.throws(() => loadChargeHeads(dir), /not a PNG/);

    const tooBig = Buffer.alloc(CHARGE_HEAD_MAX_BYTES + 1, 0);
    PNG_MAGIC.copy(tooBig, 0);
    writeHeads(dir, { "head_3q_right.png": tooBig });
    assert.throws(() => loadChargeHeads(dir), /larger than 10MB/);
  });
});

describe("upload-charge-heads Blob SDK mock", () => {
  it("dry-run validates the three PNGs and never calls the Blob SDK", async () => {
    const dir = tempDir();
    writeHeads(dir);
    const puts: unknown[] = [];
    const logs: string[] = [];
    const result = await uploadChargeHeads({
      folder: dir,
      dryRun: true,
      via: "blob",
      env: { BLOB_READ_WRITE_TOKEN: "secret-blob-token", ANIMINDLY_BLOB_ACCESS: "private" },
      put: async (...args: unknown[]) => {
        puts.push(args);
      },
      log: (line: string) => logs.push(line),
    });
    assert.equal(result.dryRun, true);
    assert.equal(result.access, "private");
    assert.equal(puts.length, 0);
    assert.equal(result.files.length, 3);
    assert.deepEqual(
      result.files.map((item: { key: string }) => item.key),
      [
        "packs/charge-approved/head_front.png",
        "packs/charge-approved/head_3q_left.png",
        "packs/charge-approved/head_3q_right.png",
      ],
    );
    const joined = logs.join("\n");
    assert.match(joined, /dry-run/);
    assert.doesNotMatch(joined, /secret-blob-token/);
  });

  it("puts each PNG at packs/charge-approved/<file> with the mocked Blob SDK", async () => {
    const dir = tempDir();
    writeHeads(dir);
    const puts: { key: string; bytes: Buffer; options: Record<string, unknown> }[] = [];
    const logs: string[] = [];
    const token = "secret-blob-token-value";
    const blobSdk = {
      async put(key: string, bytes: Buffer, options: Record<string, unknown>) {
        puts.push({ key, bytes: Buffer.from(bytes), options });
        return { url: `https://blob.example/${key}`, pathname: key };
      },
    };

    const result = await uploadChargeHeads({
      folder: dir,
      via: "blob",
      env: { BLOB_READ_WRITE_TOKEN: token, ANIMINDLY_BLOB_ACCESS: "private" },
      put: blobSdk.put,
      log: (line: string) => logs.push(line),
    });

    assert.equal(result.ok, true);
    assert.equal(result.via, "blob");
    assert.equal(puts.length, 3);
    for (const [index, file] of CHARGE_HEAD_FILES.entries()) {
      const call = puts[index];
      assert.ok(call);
      assert.equal(call.key, `packs/charge-approved/${file}`);
      assert.equal(call.options.access, "private");
      assert.equal(call.options.addRandomSuffix, false);
      assert.equal(call.options.allowOverwrite, true);
      assert.equal(call.options.contentType, "image/png");
      assert.equal(call.options.token, token);
      assert.equal(call.bytes.subarray(0, 8).equals(PNG_MAGIC), true);
    }
    const joined = logs.join("\n");
    assert.match(joined, /packs\/charge-approved\/head_front\.png/);
    assert.doesNotMatch(joined, new RegExp(token));
  });

  it("uses public access when ANIMINDLY_BLOB_ACCESS is unset", async () => {
    const dir = tempDir();
    writeHeads(dir);
    const accesses: unknown[] = [];
    await uploadChargeHeads({
      folder: dir,
      via: "blob",
      env: { BLOB_READ_WRITE_TOKEN: "secret-blob-token" },
      put: async (_key: string, _bytes: Buffer, options: { access: string }) => {
        accesses.push(options.access);
      },
      log: () => {},
    });
    assert.deepEqual(accesses, ["public", "public", "public"]);
  });
});

describe("upload-charge-heads admin PUT mock", () => {
  it("PUTs each file with the session cookie and never logs the cookie", async () => {
    const dir = tempDir();
    writeHeads(dir);
    const cookie = "cookie-secret-value";
    const calls: { url: string; method: string; cookie: string | null; type: string | null }[] = [];
    const logs: string[] = [];

    const result = await uploadChargeHeads({
      folder: dir,
      via: "api",
      origin: "https://animindly.com",
      env: { ANIMINDLY_SESSION_COOKIE: cookie },
      fetchImpl: async (url: string, init: { method: string; headers: Record<string, string> }) => {
        calls.push({
          url: String(url),
          method: init.method,
          cookie: init.headers.cookie ?? null,
          type: init.headers["content-type"] ?? null,
        });
        return { ok: true, status: 200 };
      },
      log: (line: string) => logs.push(line),
    });

    assert.equal(result.via, "api");
    assert.equal(calls.length, 3);
    assert.deepEqual(
      calls.map((call) => call.url),
      [
        "https://animindly.com/api/packs/charge-approved/head_front.png",
        "https://animindly.com/api/packs/charge-approved/head_3q_left.png",
        "https://animindly.com/api/packs/charge-approved/head_3q_right.png",
      ],
    );
    for (const call of calls) {
      assert.equal(call.method, "PUT");
      assert.equal(call.cookie, `animind_session=${cookie}`);
      assert.equal(call.type, "image/png");
    }
    const joined = logs.join("\n");
    assert.doesNotMatch(joined, new RegExp(cookie));
  });
});

describe("upload-charge-heads secret redaction", () => {
  it("strips token and cookie values from log text", () => {
    const text = "failed with secret-blob-token and cookie-secret-value";
    assert.equal(
      redactSecrets(text, ["secret-blob-token", "cookie-secret-value"]),
      "failed with [redacted] and [redacted]",
    );
  });
});
