import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { mockAiwakeScript, readAiwakeRequest } from "../lib/aiwake";
import { aiwakeMockAllowed } from "../lib/aiwake-mode";
import {
  AIWAKE_POLL_LIMIT_MS,
  AIWAKE_POLL_MAX_MS,
  nextAiwakePollDelay,
  pollAiwakeJob,
} from "../lib/aiwake-poll";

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

function spendEnv() {
  process.env.ANIMINDLY_GENERATION = "1";
  process.env.ANIMINDLY_GENERATION_CONCURRENCY = "1";
  process.env.ANIMINDLY_SPEND_BUDGET_CENTS = "100";
  process.env.ANIMINDLY_SPEND_USER_CENTS = "100";
  process.env.ANIMINDLY_SPEND_TIMEOUT_MS = "5000";
  process.env.ANIMINDLY_SPEND_MAX_RETRIES = "0";
  process.env.ANIMINDLY_SPEND_RATE_PER_MIN = "100";
  process.env.ANIMINDLY_SPEND_MAX_INPUT_TOKENS = "1000";
  process.env.ANIMINDLY_SPEND_MAX_OUTPUT_TOKENS = "1000";
  process.env.ANIMINDLY_SPEND_MAX_TOTAL_TOKENS = "2000";
  process.env.ANIMINDLY_SPEND_MAX_IMAGES = "1";
  process.env.ANIMINDLY_SPEND_MAX_AUDIO_SEC = "60";
  process.env.ANIMINDLY_SPEND_MAX_VIDEO_SEC = "60";
  process.env.ANIMINDLY_PRICE_TABLE_JSON = JSON.stringify({
    version: "test",
    source: "fixture",
    sourceDate: "2026-12-30",
    entries: [
      { operation: "aiwake", provider: "mock", model: "mock", currency: "USD", minor: 1, unit: "call", source: "fixture", sourceDate: "2026-12-30" },
      { operation: "aiwake", provider: "core", model: "unspecified", currency: "USD", minor: 1, unit: "call", source: "fixture", sourceDate: "2026-12-30" },
    ],
  });
}

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "aiwake-"));
  dirs.push(dir);
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.ANIMINDLY_AIWAKE_MOCK;
  process.env.ANIMINDLY_DATA_DIR = dir;
  process.env.ANIMINDLY_SKIP_ENV_FILE = "1";
  process.env.ANIMINDLY_CORE_MOCK = "1";
  process.env.ANIMINDLY_CORE_URL = "";
  spendEnv();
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

  it("keeps the mock off in production and shows a core 404", async () => {
    setup();
    process.env.VERCEL_ENV = "production";
    process.env.ANIMINDLY_CORE_MOCK = "1";
    process.env.ANIMINDLY_CORE_URL = "https://core.invalid";
    process.env.ANIMINDLY_CORE_KEY = "core-test-key";
    assert.equal(aiwakeMockAllowed(), false);
    delete process.env.VERCEL_ENV;
    assert.equal(aiwakeMockAllowed("animindly.com"), false);
    assert.equal(aiwakeMockAllowed("www.animindly.com"), false);
    assert.equal(aiwakeMockAllowed("localhost"), true);
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ detail: "not found" }), { status: 404 })) as typeof fetch;
    try {
      const created = await POST(new Request("https://animindly.com/api/aiwake", {
        method: "POST",
        headers: { "content-type": "application/json", host: "animindly.com" },
        body: JSON.stringify(cast),
      }));
      assert.equal(created.status, 404);
      const body = await created.json() as { id?: string; code?: string; status?: string };
      assert.equal(body.id, undefined);
      assert.equal(body.status, undefined);
      assert.equal(typeof body.code, "string");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("aiwake polling", () => {
  it("backs off from 1s to 5s, stops at 6 minutes, and retries a network error", async () => {
    assert.equal(nextAiwakePollDelay(0), 1000);
    assert.equal(nextAiwakePollDelay(1), 2000);
    assert.equal(nextAiwakePollDelay(2), 3000);
    assert.equal(nextAiwakePollDelay(3), 4000);
    assert.equal(nextAiwakePollDelay(4), 5000);
    assert.equal(nextAiwakePollDelay(9), AIWAKE_POLL_MAX_MS);
    assert.equal(AIWAKE_POLL_LIMIT_MS, 6 * 60 * 1000);

    let clock = 0;
    const waits: number[] = [];
    let calls = 0;
    const timed = await pollAiwakeJob("ajob_wait", {
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      fetchJob: async () => {
        calls += 1;
        return Response.json({ id: "ajob_wait", status: "running", progress: 0.2 });
      },
    });
    assert.equal(timed.ok, false);
    assert.equal(timed.ok ? "" : timed.code, "timeout");
    assert.deepEqual(waits.slice(0, 5), [1000, 2000, 3000, 4000, 5000]);
    assert.equal(clock >= AIWAKE_POLL_LIMIT_MS, true);
    assert.equal(calls > 1, true);

    clock = 0;
    let networkCalls = 0;
    const recovered = await pollAiwakeJob("ajob_net", {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      fetchJob: async () => {
        networkCalls += 1;
        if (networkCalls === 1) throw new Error("network down");
        return Response.json({
          id: "ajob_net",
          status: "done",
          progress: 1,
          result: { writer: "deepseek", live: true, script: [] },
        });
      },
    });
    assert.equal(recovered.ok, true);
    assert.equal(networkCalls, 2);

    clock = 0;
    const lost = await pollAiwakeJob("ajob_lost", {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      fetchJob: async () => {
        throw new Error("network down");
      },
    });
    assert.equal(lost.ok, false);
    assert.equal(lost.ok ? "" : lost.code, "network");
  });
});
