import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
import { avatarBuilds } from "../app/api/avatars/attempts";
import { avatarMessageCode, avatarReconnect, avatarSubmission, coreAvatarIdentity, readAvatarAttempt, rememberedAvatarPoll, submitCoreAvatar } from "../lib/avatar-core";
import { ownsResource } from "../lib/accounts/owned";
import { apiErrorMessage, translate } from "../lib/i18n";

// Run the real route and proxy in this test process, with no Next request context or sockets.
const load = createRequire(import.meta.url);
const dir = mkdtempSync(path.join(tmpdir(), "avatar-reconnect-"));
after(() => rmSync(dir, { recursive: true, force: true }));
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.VERCEL;
Object.assign(process.env, {
  ANIMINDLY_DATA_DIR: dir, ANIMINDLY_GENERATION: "1", ANIMINDLY_CORE_MOCK: "0",
  ANIMINDLY_CORE_URL: "https://core.invalid", ANIMINDLY_ADMIN_TOKEN: "test-admin-only", ANIMINDLY_CORE_KEY: "test_core_key",
});
const owner = { id: "usr_owner", role: "admin" };
let actor = owner;
const scheduled: Array<() => Promise<void>> = [];
function stub(id: string, exports: object) {
  const filename = load.resolve(id);
  load.cache[filename] = { exports, loaded: true, filename } as NodeModule;
}
stub("server-only", {});
stub("next/server", { after: (task: () => Promise<void>) => scheduled.push(task) });
stub("../lib/accounts/http", { requireUser: async () => actor, isUser: () => true });
stub("../lib/spend/policy", {
  readSpendLimits: () => ({ ok: true, limits: {} }),
  providerForMode: () => ({ provider: "core", model: "unspecified" }),
  quoteCall: () => ({ minor: 1 }),
});
const { GET, POST, maxDuration } = load("../app/api/avatars/route") as typeof import("../app/api/avatars/route");
const { proxyJson } = load("../lib/core") as typeof import("../lib/core");
const signal = new AbortController().signal;
const storage = {
  value: "",
  getItem() { return this.value; },
  setItem(_key: string, value: string) { this.value = value; },
};
const body = { prompt: "A speech by Ada", language: "en-US" as const, addedNames: [], selectedIds: [] };
const puppet = {
  schema: "animind.puppet.v3", id: "ada_1234", name: "Ada", status: "ready", ready: true,
  provenance: { realImage: true },
  views: { front: { canvas: { w: 100, h: 100 }, layers: [
    { name: "head", url: "/v1/files/ada/head.png", x: 0, y: 0, w: 10, h: 10, z: 1 },
  ] } },
};
const get = (id: string) => GET(new Request(`https://web.invalid/api/avatars?requestId=${id}`));
const post = (input = body) => POST(new Request("https://web.invalid/api/avatars", {
  method: "POST", body: JSON.stringify(input),
}));

beforeEach(() => {
  actor = owner;
  scheduled.length = 0;
  storage.value = "";
});

it("reconnects during a dropped POST, isolates owners and delivers the saved puppet without another build", async (t) => {
  assert.equal(maxDuration, 300);
  const log = t.mock.method(console, "warn", () => {});
  let calls = 0;
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let accepted = false;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/avatars") {
      assert.ok(rememberedAvatarPoll(storage), "poll handle must be saved before fetch");
      assert.equal(new Headers(init.headers).has("x-animind-admin"), false);
      const response = await POST(new Request(`https://web.invalid${url}`, init));
      accepted = response.status === 202;
      throw new TypeError("lost browser response");
    }
    if (url.startsWith("/api/avatars?")) {
      assert.equal(init.method, "GET");
      return GET(new Request(`https://web.invalid${url}`, init));
    }
    if (url === "https://core.invalid/v1/health") return Response.json({ dryRun: false });
    assert.equal(url, "https://core.invalid/v1/avatars");
    assert.equal(init.method, "POST");
    const identity = coreAvatarIdentity(String(init.body), 1);
    const headers = new Headers(init.headers);
    assert.equal(headers.get("x-animind-admin"), "test-admin-only");
    assert.equal(headers.get("x-animind-user"), owner.id);
    assert.equal(headers.get("idempotency-key"), identity["idempotency-key"]);
    assert.equal(headers.get("x-request-id"), identity["x-request-id"]);
    assert.notEqual(identity["x-request-id"], storage.value);
    calls++;
    await waiting;
    return Response.json(puppet);
  });
  assert.deepEqual(await submitCoreAvatar(storage, body, signal), { pending: true });
  assert.ok(accepted);
  assert.equal(scheduled.length, 1);
  const running = scheduled[0]();
  now += 270_000;
  const spec = avatarReconnect(rememberedAvatarPoll(storage))!;
  const store = await avatarBuilds(owner.id);
  assert.equal((await store.find(storage.value))?.coreId, `${storage.value}_a1`);
  assert.deepEqual(await readAvatarAttempt(spec.path, signal), { pending: true });
  assert.equal((await post()).status, 202);
  assert.equal(calls, 1);
  actor = { ...owner, id: "usr_other" };
  assert.equal((await get(storage.value)).status, 404);
  actor = owner;
  release();
  await running;
  const saved = await readAvatarAttempt(spec.path, signal);
  assert.ok("jobs" in saved && saved.review?.ready);
  assert.equal(saved.requestId, puppet.id);
  assert.equal((await store.find(storage.value))?.coreId, puppet.id);
  assert.equal(saved.views?.front.layers[0].url, "/api/files/ada/head.png");
  assert.equal(await ownsResource(owner.id, "file", "ada/head.png"), true);
  assert.deepEqual(await (await post()).json(), saved);
  assert.deepEqual(await (await get(puppet.id)).json(), saved);
  actor = { ...owner, id: "usr_other" };
  for (const id of [storage.value, puppet.id]) {
    const response = await get(id);
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /Ada|head.png|test-admin-only/);
  }
  assert.equal(await ownsResource(actor.id, "file", "ada/head.png"), false);
  assert.equal(calls, 1);
  assert.equal(log.mock.callCount(), 0);
});

const failures: [number, unknown, string, number, string?][] = [
  [403, { detail: "admin" }, "admin", 503],
  [403, { detail: "login" }, "login", 403],
  [400, { detail: "user" }, "user", 400],
  [403, { detail: "dry_run_disabled" }, "dry_run_disabled", 403],
  [403, { detail: "spend:disabled" }, "disabled", 403],
  [403, { detail: "spend:approval" }, "approval", 403],
  [503, { detail: "spend:credential" }, "credential", 503],
  [503, { detail: "spend:price_unavailable" }, "price_unavailable", 503],
  [402, { detail: "spend:budget" }, "budget", 402],
  [402, { detail: { code: "spend:request_budget" } }, "request_budget", 402],
  [402, { code: "spend_cap" }, "spend_cap", 402],
  [400, { detail: "spend:over_cap" }, "over_cap", 400],
  [429, { detail: "spend:rate" }, "rate", 429],
  [429, { detail: "spend:busy" }, "busy", 429],
  [503, { detail: "spend:ledger" }, "ledger", 503],
  [503, { detail: "spend:unavailable" }, "unavailable", 503],
  [504, { detail: "spend:timeout" }, "timeout", 504],
  [409, { detail: "spend:conflict" }, "conflict", 409],
  [409, { detail: "spend:replay" }, "replay", 409],
  [503, { detail: "spend:stream" }, "stream", 503],
  [400, { detail: "spend:idempotency" }, "idempotency", 400],
  [400, { detail: "spend:idempotency_required" }, "idempotency_required", 400],
  [400, { detail: "spend:request_id_required" }, "request_id_required", 400],
  [500, { code: "core_error" }, "core_error", 502],
  [502, { code: "core_unavailable" }, "core_unavailable", 502],
  [504, { code: "core_timed_out" }, "core_timed_out", 504],
  [500, { detail: "avatar_build:rig:ValueError" }, "avatar_build_failed", 502, "avatar_build:rig:ValueError"],
  [502, { detail: "avatar_build:image:Timeout:limit_1.2" }, "avatar_build_failed", 502, "avatar_build:image:Timeout:limit_1.2"],
  [502, { detail: "avatar_build:image:Timeout:/private/file" }, "avatar_build_failed", 502],
  [500, { code: "constructor" }, "core_error", 502],
  [502, { detail: "private unexpected failure" }, "core_error", 502],
  [404, { detail: "unexpected failure" }, "core_error", 502],
  [200, { status: "needs_choice" }, "avatar_incomplete", 400],
  [200, { unexpected: true }, "avatar_unreadable", 502],
  [200, "not JSON", "avatar_unreadable", 502],
];

for (const [index, [coreStatus, payload, code, status, reason]] of failures.entries()) {
  it(`delivers ${code} (${coreStatus} → ${status}, case ${index}) with one safe log`, async (t) => {
    const input = { ...body, prompt: `A speech by Lin about private topic ${index}` };
    const { pollId } = avatarSubmission(input.prompt, input.language);
    const log = t.mock.method(console, "warn", () => {});
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    t.mock.method(globalThis, "fetch", async (url: string) => {
      if (url.startsWith("/api/avatars?")) return get(pollId);
      if (url.endsWith("/health")) return Response.json({});
      now += 9400;
      if (typeof payload === "string") return new Response(payload, { status: coreStatus });
      return Response.json({
        ...payload as object, error: `private ${owner.id} ${input.prompt} test-admin-only`,
      }, { status: coreStatus });
    });
    const first = await post(input);
    assert.equal(first.status, status);
    const message = { code: avatarMessageCode(code) };
    const diagnostic = reason ? { reason } : {};
    const error = { code, error: apiErrorMessage("pt-BR", message), ...diagnostic };
    assert.deepEqual(await first.json(), error);
    for (const locale of ["en", "pt-BR"] as const) {
      const text = apiErrorMessage(locale, message);
      assert.ok(text && text !== translate(locale, "requestFailed"));
      assert.doesNotMatch(text, /Pedido não encontrado|private|test-admin-only|usr_owner|avatar_build:/i);
    }
    assert.deepEqual(await readAvatarAttempt(avatarReconnect(pollId)!.path, signal), { failure: code });
    assert.deepEqual(await (await get(pollId)).json(), error);
    if (reason) {
      actor = { ...owner, role: "user" };
      assert.deepEqual(await (await get(pollId)).json(), { code, error: error.error });
    }
    assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
      [JSON.stringify({ coreStatus, code, durationMs: 9400, ...diagnostic })],
    ]);
  });
}

it("returns and logs only complete build reasons on the two generation paths", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  let detail: unknown;
  t.mock.method(globalThis, "fetch", async () => Response.json({
    detail, reason: "avatar_build:fake:Injected", error: "private prompt test-admin-only",
  }, { status: 500 }));
  const request = (path: string) => proxyJson(path, { method: "POST" }).then((r) => r.json());
  const valid = ["avatar_build:cut_out:ValueError", `avatar_build:${"a".repeat(48)}:Image_Error:${"A_8.".repeat(12)}`];
  for (const path of ["/avatars", "/characters"]) {
    for (const reason of valid) {
      detail = reason;
      assert.deepEqual(await request(path), { code: "avatar_build_failed", reason });
      const line = JSON.parse(log.mock.calls.at(-1)!.arguments[0]);
      assert.deepEqual(line, { coreStatus: 500, code: "avatar_build_failed", durationMs: line.durationMs, reason });
      assert.equal(typeof line.durationMs, "number");
    }
    for (detail of [
      "avatar_build:cut:Error:private text", "avatar_build:cut:Error:/tmp/file",
      "avatar_build:cut:Error:extra:field", "avatar_build:cut:Error:\n", "avatar_build:cut:Error\n",
      "avatar_build:cut:Error:", "avatar_build::Error", "avatar_build:cut2:Error",
      "avatar_build:cut:Error2", "avatar_build:cut:Error:test_core_key",
      `avatar_build:${"a".repeat(49)}:Error`, `avatar_build:cut:${"b".repeat(49)}`,
      `avatar_build:cut:Error:${"c".repeat(49)}`, { code: valid[0] },
    ]) {
      const result = await request(path);
      assert.equal("reason" in result, false);
      assert.doesNotMatch(JSON.stringify(result), /avatar_build:|test-admin-only|test_core_key|private/);
    }
  }
  detail = valid[0];
  for (const path of ["/avatars/plan", "/avatars/other", "/characters/other", "/render"]) {
    assert.equal("reason" in await request(path), false);
  }
  assert.equal(log.mock.callCount(), 4);
});

function wireRequest(init: RequestInit) {
  const headers = new Headers(init.headers);
  return {
    body: String(init.body),
    "x-request-id": headers.get("x-request-id"),
    "idempotency-key": headers.get("idempotency-key"),
  };
}

// A failed build still consumed the identity at the core's paid-step ledger.
function reserve(calls: ReturnType<typeof wireRequest>[], init: RequestInit) {
  const next = wireRequest(init);
  const replay = calls.some((prior) => prior["idempotency-key"] === next["idempotency-key"]
    || prior["x-request-id"] === next["x-request-id"]);
  calls.push(next);
  if (replay) return Response.json({ detail: "spend:replay" }, { status: 409 });
}

it("lets one parallel retry replace a failed build with a new paid-step identity", async (t) => {
  t.mock.method(console, "warn", () => {});
  const input = { ...body, prompt: "A speech by Lin about retries" };
  const { pollId } = avatarSubmission(input.prompt, input.language);
  const calls: ReturnType<typeof wireRequest>[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({ dryRun: calls.length > 0 });
    const refused = reserve(calls, init);
    if (refused) return refused;
    if (calls.length === 1) return Response.json({ detail: "avatar_build:rig:PrivateError" }, { status: 500 });
    return Response.json({ ...puppet, id: "lin_retry" });
  });
  assert.equal((await (await post(input)).json()).code, "avatar_build_failed");
  assert.equal((await (await get(pollId)).json()).code, "avatar_build_failed");
  assert.equal(calls.length, 1);

  const retries = await Promise.all([post(input), post(input)]);
  assert.deepEqual(retries.map((res) => res.status).sort(), [200, 202]);
  assert.equal((await (await get(pollId)).json()).requestId, "lin_retry");
  assert.equal((await (await post(input)).json()).requestId, "lin_retry");
  const expected = JSON.stringify({
    prompt: input.prompt, name: "Lin", language: input.language, reuse: false, generate: true,
  });
  assert.deepEqual(calls, [1, 2].map((attempt) => ({ body: expected, ...coreAvatarIdentity(expected, attempt) })));
});

it("rotates both legacy headers for a saved failure without an attempt number", async (t) => {
  const input = { ...body, prompt: "A speech by Leo" };
  const { pollId } = avatarSubmission(input.prompt, input.language);
  const wire = JSON.stringify({ prompt: input.prompt, name: "Leo", language: input.language, reuse: false, generate: true });
  const legacy = coreAvatarIdentity(wire);
  assert.equal(pollId, legacy["x-request-id"]);
  const store = await avatarBuilds(owner.id);
  assert.ok(await store.claim({
    pollId, coreId: legacy["x-request-id"], startedAt: Date.now(),
    result: { status: 502, body: { code: "avatar_build_failed", error: "Failed" } },
  }));
  const calls = [{ body: wire, ...legacy }];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    return reserve(calls, init) ?? Response.json({ ...puppet, id: "leo_retry" });
  });
  assert.equal((await (await post(input)).json()).requestId, "leo_retry");
  assert.equal((await (await get(pollId)).json()).requestId, "leo_retry");
  assert.deepEqual(calls[1], { body: wire, ...coreAvatarIdentity(wire, 2) });
  assert.equal(calls.length, 2);
});

it("retries a lost response only on explicit POST after expiry and a final core miss", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  const input = { ...body, prompt: "A speech by Grace" };
  const { pollId } = avatarSubmission(input.prompt, input.language);
  const calls: string[] = [];
  const builds: ReturnType<typeof wireRequest>[] = [];
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({});
    calls.push(`${init.method} ${url}`);
    if (init.method === "GET") return Response.json({}, { status: 404 });
    const refused = reserve(builds, init);
    if (refused) return refused;
    if (builds.length === 1) throw new TypeError("connection closed");
    return Response.json({ ...puppet, id: "grace_retry" });
  });
  assert.equal((await post(input)).status, 202);
  now += 300_000;
  assert.equal((await get(pollId)).status, 202);
  assert.equal((await post(input)).status, 202);
  assert.equal(calls.length, 1);
  now += 30_000;
  const timeout = await get(pollId);
  assert.equal(timeout.status, 504);
  assert.equal((await timeout.json()).code, "avatar_result_unknown");
  assert.equal(builds.length, 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    [JSON.stringify({ coreStatus: null, code: "core_unavailable", durationMs: 0 })],
  ]);
  assert.equal((await (await post(input)).json()).requestId, "grace_retry");
  assert.equal((await (await get(pollId)).json()).requestId, "grace_retry");
  assert.deepEqual(builds[1], { body: builds[0].body, ...coreAvatarIdentity(builds[0].body, 2) });
  const lookup = `GET https://core.invalid/v1/avatars/${builds[0]["x-request-id"]}`;
  assert.deepEqual(calls, [
    "POST https://core.invalid/v1/avatars",
    lookup,
    lookup,
    "POST https://core.invalid/v1/avatars",
  ]);
});

it("does not replace a timed-out claim on an unavailable lookup or a recovered success", async (t) => {
  t.mock.method(console, "warn", () => {});
  const input = { ...body, prompt: "A speech by Toni" };
  const { pollId } = avatarSubmission(input.prompt, input.language);
  let now = Date.now();
  let reads = 0;
  let builds = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({});
    if (init.method === "POST") {
      builds++;
      throw new TypeError("connection closed");
    }
    if (++reads === 1) return Response.json({ code: "unavailable" }, { status: 503 });
    return Response.json({ ...puppet, id: "toni_recovered" });
  });
  assert.equal((await post(input)).status, 202);
  now += 360_000;
  assert.equal((await post(input)).status, 503);
  assert.equal((await (await post(input)).json()).requestId, "toni_recovered");
  assert.equal((await (await get(pollId)).json()).requestId, "toni_recovered");
  assert.equal((await (await post(input)).json()).requestId, "toni_recovered");
  assert.equal(reads, 2);
  assert.equal(builds, 1);
});
