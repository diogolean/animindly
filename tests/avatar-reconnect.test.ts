import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
import { avatarReconnect, avatarSubmission, coreAvatarIdentity, readAvatarAttempt, rememberedAvatarPoll, submitCoreAvatar } from "../lib/avatar-core";
import { ownsResource } from "../lib/accounts/owned";
import { apiErrorMessage } from "../lib/i18n";

// Run the real route and proxy in this test process, with no Next request context or sockets.
const load = createRequire(import.meta.url);
const dir = mkdtempSync(path.join(tmpdir(), "avatar-reconnect-"));
after(() => rmSync(dir, { recursive: true, force: true }));
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.VERCEL;
Object.assign(process.env, {
  ANIMINDLY_DATA_DIR: dir, ANIMINDLY_GENERATION: "1", ANIMINDLY_CORE_MOCK: "0",
  ANIMINDLY_CORE_URL: "https://core.invalid", ANIMINDLY_ADMIN_TOKEN: "test-admin-only",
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
    const identity = coreAvatarIdentity(String(init.body));
    const headers = new Headers(init.headers);
    assert.equal(headers.get("x-animind-admin"), "test-admin-only");
    assert.equal(headers.get("x-animind-user"), owner.id);
    assert.equal(headers.get("idempotency-key"), identity["idempotency-key"]);
    assert.equal(headers.get("x-request-id"), storage.value);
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
});

it("stores only a localized failure code on build errors, including on reconnect and retry", async (t) => {
  for (const status of [500, 502]) {
    let calls = 0;
    const input = { ...body, prompt: `A speech by Lin about ${status}` };
    const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
      if (url.endsWith("/health")) return Response.json({});
      calls++;
      return Response.json({ detail: "avatar_build:rig:PrivateError test-admin-only" }, { status });
    });
    const first = await post(input);
    assert.equal(first.status, 502);
    const error = await first.json();
    assert.deepEqual(error, { code: "avatar_build_failed", error: "A geração do avatar falhou" });
    assert.match(apiErrorMessage("en", error), /generation failed/);
    assert.match(apiErrorMessage("pt-BR", error), /geração do avatar falhou/);
    const id = avatarSubmission(input.prompt, input.language).pollId;
    assert.deepEqual(await (await get(id)).json(), error);
    assert.deepEqual(await (await post(input)).json(), error);
    assert.equal(calls, 1);
    mock.mock.restore();
  }
});

it("bounds an uncertain upstream result and never reopens a paid claim, even after timeout", async (t) => {
  const input = { ...body, prompt: "A speech by Grace" };
  const { pollId } = avatarSubmission(input.prompt, input.language);
  const calls: string[] = [];
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({});
    calls.push(`${init.method} ${url}`);
    if (init.method === "POST") throw new TypeError("connection closed");
    return Response.json({}, { status: 404 });
  });
  assert.equal((await post(input)).status, 504);
  assert.equal((await get(pollId)).status, 202);
  now += 360_000;
  const timeout = await get(pollId);
  assert.equal(timeout.status, 504);
  assert.equal((await timeout.json()).code, "avatar_result_unknown");
  assert.equal((await post(input)).status, 202);
  assert.deepEqual(calls, [
    "POST https://core.invalid/v1/avatars",
    `GET https://core.invalid/v1/avatars/${pollId}`,
    `GET https://core.invalid/v1/avatars/${pollId}`,
  ]);
});
