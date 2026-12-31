import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { generateEpisode } from "../lib/episode";
import { inferCreationPlan } from "../lib/planner";
import { runWithSpend } from "../lib/spend/context";
import { listEntries, reconcileStale } from "../lib/spend/ledger";
import { fallbackVoiceCatalog } from "../lib/voices";

// Use the actual route, spend guard and local ledger. Only Next's request context
// and the HTTP transport are replaced; no credentials or network are needed.
const load = createRequire(import.meta.url);
function stub(id: string, exports: object) {
  const filename = load.resolve(id);
  load.cache[filename] = { exports, loaded: true, filename } as NodeModule;
}
stub("server-only", {});
stub("../lib/accounts/http", {
  requireUser: async () => ({ id: "usr_test", role: "admin" }),
  isUser: () => true,
});
const { POST, maxDuration } = load("../app/api/characters/route") as typeof import("../app/api/characters/route");
const { GET } = load("../app/api/character-jobs/[id]/route") as typeof import("../app/api/character-jobs/[id]/route");
const { proxyJson } = load("../lib/core") as typeof import("../lib/core");

function setup(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "character-timeout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  const source = { source: "test fixture", sourceDate: "2026-12-30" };
  Object.assign(process.env, {
    ANIMINDLY_DATA_DIR: dir, ANIMINDLY_CORE_URL: "https://core.invalid", ANIMINDLY_CORE_MOCK: "0",
    ANIMINDLY_GENERATION: "1", ANIMINDLY_GENERATION_CONCURRENCY: "1",
    ANIMINDLY_SPEND_BUDGET_CENTS: "10", ANIMINDLY_SPEND_USER_CENTS: "10",
    ANIMINDLY_SPEND_TIMEOUT_MS: "120000", ANIMINDLY_SPEND_MAX_RETRIES: "2",
    ANIMINDLY_SPEND_RATE_PER_MIN: "10", ANIMINDLY_SPEND_MAX_INPUT_TOKENS: "1000",
    ANIMINDLY_SPEND_MAX_OUTPUT_TOKENS: "1000", ANIMINDLY_SPEND_MAX_TOTAL_TOKENS: "2000",
    ANIMINDLY_SPEND_MAX_IMAGES: "1", ANIMINDLY_SPEND_MAX_AUDIO_SEC: "60", ANIMINDLY_SPEND_MAX_VIDEO_SEC: "60",
    ANIMINDLY_PRICE_TABLE_JSON: JSON.stringify({
      ...source, version: "test",
      entries: [{ ...source, operation: "character", provider: "core", model: "unspecified", currency: "USD", minor: 1, unit: "call" }],
    }),
  });
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  // Native AbortSignal.timeout uses an internal timer outside Node's mock clock.
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("deadline", "TimeoutError")), ms);
    return controller.signal;
  });
}

it("returns a character job immediately and keeps the reservation until the poll finishes", async (t) => {
  setup(t);
  assert.equal(maxDuration, 300);
  const controller = new AbortController();
  const events: string[] = [];
  const character = { id: "char_1", name: "Luna", generator: "fixture" };
  const job = { id: "cjob_luna", status: "queued" };
  let duringBuild: Awaited<ReturnType<typeof listEntries>> | undefined;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/characters") {
      assert.equal(init.signal, controller.signal);
      return POST(new Request(`https://web.invalid${url}`, init));
    }
    if (url === "/api/character-jobs/cjob_luna") {
      return GET(new Request(`https://web.invalid${url}`), { params: Promise.resolve({ id: "cjob_luna" }) });
    }
    if (url === "/api/scenarios") return Response.json({ scenario: "studio" });
    if (url === "/api/library") return Response.json({ characters: [] });
    if (url === "/api/render") return Response.json({
      id: "mock_job", status: "done", result: { characters: [character], script: [] },
    });
    events.push(String(url));
    if (String(url).endsWith("/v1/characters")) return Response.json(job);
    assert.equal(new Headers(init.headers).get("x-animind-user"), "usr_test");
    t.mock.timers.tick(400_000);
    await reconcileStale(120_000);
    duringBuild = await listEntries();
    return Response.json({ ...job, status: "done", result: character });
  });
  const plan = inferCreationPlan("Monologue by Luna about stars");
  const pending = generateEpisode({
    plan, automatic: true, format: "16:9", catalog: fallbackVoiceCatalog(plan.language),
    signal: controller.signal,
    onCharacter(index, result) { events.push(result ? result.id : `creating ${index}`); },
    onScene() {}, onJob() {},
  });
  await Promise.resolve();
  t.mock.timers.tick(1500);
  const episode = await pending;
  assert.equal(episode.result.characters[0].id, character.id);
  assert.deepEqual(events, ["creating 0", "https://core.invalid/v1/characters", "https://core.invalid/v1/character-jobs/cjob_luna", "char_1"]);
  assert.equal(controller.signal.aborted, false);
  assert.ok(duringBuild);
  assert.equal(duringBuild.entries[0].status, "reserved");
  assert.equal((await listEntries()).entries[0].status, "succeeded");
});

it("answers the character post with a job id and does not start a second build", async (t) => {
  setup(t);
  const core = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "cjob_luna", status: "queued" }));
  const result = await POST(new Request("https://web.invalid/api/characters", {
    method: "POST", body: JSON.stringify({ name: "Luna", source: { kind: "prompt", prompt: "Luna" } }),
  }));
  assert.equal(core.mock.callCount(), 1);
  assert.equal(result.status, 202);
  assert.equal((await result.json()).id, "cjob_luna");
  const { entries } = await listEntries();
  assert.equal(entries[0].status, "reserved");
});

it("keeps the configured deadline for other operations and character reads", async (t) => {
  setup(t);
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    t.mock.timers.tick(119_999);
    if (init.signal!.aborted) return Response.json({}, { status: 500 });
    t.mock.timers.tick(1);
    init.signal!.throwIfAborted();
    return Response.json({});
  });
  for (const [method, path] of [["POST", "/render"], ["GET", "/characters"]]) {
    const result = await runWithSpend({ timeoutMs: 120_000, maxRetries: 0, retries: 0, noteRetry() {} },
      () => proxyJson(path, { method }));
    assert.equal(result.status, 504);
    assert.equal((await result.json()).code, "core_timed_out");
  }
});

it("preserves the timeout code when the character core itself returns 504", async (t) => {
  setup(t);
  const core = t.mock.method(globalThis, "fetch", async () => Response.json({ detail: "spend:timeout" }, { status: 504 }));
  const result = await runWithSpend({ timeoutMs: 120_000, maxRetries: 2, retries: 0, noteRetry() {} },
    () => proxyJson("/characters", { method: "POST" }));
  assert.equal(result.status, 504);
  assert.equal((await result.json()).code, "core_timed_out");
  assert.equal(core.mock.callCount(), 1);
});
