import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { mockAiwakeScript, readAiwakeRequest } from "../lib/aiwake";

const load = createRequire(import.meta.url);
function stub(id: string, exports: object) {
  const filename = load.resolve(id);
  load.cache[filename] = { exports, loaded: true, filename } as NodeModule;
}

stub("server-only", {});

let actor: { id: string; role: "user" | "admin" | "super_admin"; generationEnabled: boolean } | Response = {
  id: "usr_admin",
  role: "admin",
  generationEnabled: true,
};

stub("../lib/accounts/http", {
  requireUser: async () => actor,
  isUser: (value: unknown) => !(value instanceof Response),
});

const { POST } = load("../app/api/aiwake/route") as typeof import("../app/api/aiwake/route");
const { GET } = load("../app/api/aiwake-jobs/[id]/route") as typeof import("../app/api/aiwake-jobs/[id]/route");

const dirs: string[] = [];

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "aiwake-"));
  dirs.push(dir);
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  process.env.ANIMINDLY_DATA_DIR = dir;
  process.env.ANIMINDLY_SKIP_ENV_FILE = "1";
  process.env.ANIMINDLY_CORE_MOCK = "1";
  process.env.ANIMINDLY_CORE_URL = "";
  process.env.ANIMINDLY_GENERATION = "1";
  actor = { id: "usr_admin", role: "admin", generationEnabled: true };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const cast = {
  characters: [
    { id: "socrates", name: "Socrates", kind: "catalog" },
    { id: "newton", name: "Isaac Newton", kind: "catalog" },
  ],
  theme: "whether a proof needs a witness",
  format: "debate",
  language: "en-US",
};

describe("aiwake request", () => {
  it("accepts two catalog characters and refuses rap battle", () => {
    const ok = readAiwakeRequest(cast);
    assert.equal("request" in ok, true);
    const rap = readAiwakeRequest({ ...cast, format: "rap_battle" });
    assert.equal("error" in rap && rap.code, "format_unsupported");
    const same = readAiwakeRequest({
      ...cast,
      characters: [cast.characters[0], cast.characters[0]],
    });
    assert.equal("error" in same && same.code, "cast_incomplete");
  });

  it("writes a mock debate without claiming a live model", () => {
    const parsed = readAiwakeRequest(cast);
    assert.equal("request" in parsed, true);
    if (!("request" in parsed)) return;
    const lines = mockAiwakeScript(parsed.request);
    assert.equal(lines.length >= 4, true);
    assert.equal(lines[0]?.name, "Socrates");
    assert.equal(lines[1]?.name, "Isaac Newton");
  });
});

describe("aiwake jobs", () => {
  it("lets an admin start a mock job and poll it to a script", async () => {
    setup();
    let coreCalls = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      coreCalls += 1;
      throw new Error("paid core must not be called");
    }) as typeof fetch;
    try {
      const created = await POST(new Request("https://web.invalid/api/aiwake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cast),
      }));
      assert.equal(created.status, 202);
      const job = await created.json() as { id: string; status: string };
      assert.match(job.id, /^mock_/);
      assert.equal(job.status, "queued");
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const polled = await GET(new Request(`https://web.invalid/api/aiwake-jobs/${job.id}`), {
        params: Promise.resolve({ id: job.id }),
      });
      assert.equal(polled.status, 200);
      const done = await polled.json() as { status: string; result?: { live: boolean; writer: string; script: unknown[] } };
      assert.equal(done.status, "done");
      assert.equal(done.result?.live, false);
      assert.equal(done.result?.writer, "mock");
      assert.equal((done.result?.script.length ?? 0) >= 4, true);
      assert.equal(coreCalls, 0);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("refuses a regular user and never creates a job", async () => {
    setup();
    actor = { id: "usr_plain", role: "user", generationEnabled: false };
    const created = await POST(new Request("https://web.invalid/api/aiwake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cast),
    }));
    assert.equal(created.status, 403);
    const body = await created.json() as { code?: string };
    assert.equal(body.code, "unapproved");
  });

  it("hides another account's mock job", async () => {
    setup();
    const created = await POST(new Request("https://web.invalid/api/aiwake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cast),
    }));
    const job = await created.json() as { id: string };
    actor = { id: "usr_other", role: "super_admin", generationEnabled: true };
    const polled = await GET(new Request(`https://web.invalid/api/aiwake-jobs/${job.id}`), {
      params: Promise.resolve({ id: job.id }),
    });
    assert.equal(polled.status, 404);
  });
});
