import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { importCharacterPackage } from "../lib/accounts/import-character";
import { importOwnedCharacter } from "../lib/accounts/import-owned";
import { assetUrl } from "../lib/accounts/object-store";
import { SESSION_COOKIE, signSession } from "../lib/accounts/session";
import { createAccount, upsertPilotSuperAdmin } from "../lib/accounts/store";
import type { RenderRequest } from "../lib/contract";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

const secret = randomBytes(32).toString("hex");
const now = () => Math.floor(Date.now() / 1000);
function query(key: string, exp: number) {
  const sig = createHmac("sha256", secret).update(`animind-asset\n${key}\n${exp}`).digest("hex");
  return `?exp=${exp}&sig=${sig}`;
}

it("signs only authorized, stored layers for the core and serves them without cookies", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "animind-signed-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls: string[] = [];
  const renders: RenderRequest[] = [];
  const core = createServer(async (req, res) => {
    calls.push(req.url!);
    res.setHeader("content-type", "application/json");
    if (req.url !== "/v1/render") return res.end("{}");
    let text = "";
    for await (const chunk of req) text += chunk;
    renders.push(JSON.parse(text));
    res.writeHead(202);
    // Even a core that echoes the payload must not send a capability back to the browser.
    res.end(JSON.stringify({ id: `job_${renders.length}`, status: "queued", echo: JSON.parse(text) }));
  });
  t.after(() => { core.close(); });
  const auth = randomBytes(32).toString("hex");
  const source = { source: "fixture", sourceDate: "2026-12-30" };
  Object.assign(process.env, {
    ANIMINDLY_DATA_DIR: dir, ANIMINDLY_SKIP_ENV_FILE: "1", ANIMINDLY_AUTH_SECRET: auth,
    DATABASE_URL: "", POSTGRES_URL: "", BLOB_STORE_ID: "", BLOB_READ_WRITE_TOKEN: "", VERCEL: "",
    ANIMINDLY_CORE_URL: await listen(core), ANIMINDLY_CORE_MOCK: "0", ANIMINDLY_CORE_KEY: secret,
    ANIMIND_CORE_KEY: "", CORE_API_KEY: "", ANIMINDLY_GENERATION: "1", ANIMINDLY_GENERATION_CONCURRENCY: "1",
    ANIMINDLY_SPEND_BUDGET_CENTS: "100", ANIMINDLY_SPEND_USER_CENTS: "100", ANIMINDLY_SPEND_RATE_PER_MIN: "100",
    ANIMINDLY_SPEND_TIMEOUT_MS: "5000", ANIMINDLY_SPEND_MAX_RETRIES: "0", ANIMINDLY_SPEND_MAX_INPUT_TOKENS: "100",
    ANIMINDLY_SPEND_MAX_OUTPUT_TOKENS: "100", ANIMINDLY_SPEND_MAX_TOTAL_TOKENS: "200", ANIMINDLY_SPEND_MAX_IMAGES: "0",
    ANIMINDLY_SPEND_MAX_AUDIO_SEC: "0", ANIMINDLY_SPEND_MAX_VIDEO_SEC: "90", ANIMINDLY_SPEND_ORIGIN: "test",
    ANIMINDLY_PRICE_TABLE_JSON: JSON.stringify({
      ...source, version: "fixture", entries: [
        { ...source, operation: "render", provider: "core", model: "unspecified", currency: "USD", minor: 1, unit: "call" },
      ],
    }),
  });
  const password = randomBytes(24).toString("hex");
  const other = await upsertPilotSuperAdmin("other@example.com", password);
  const owner = await createAccount(other, { name: "Owner", email: "owner@example.com", role: "admin", password });
  assert.ok(owner.ok);
  const cookie = `${SESSION_COOKIE}=${signSession(owner.value.id, auth)}`;
  const pack = (ownerId: string, name: string, eye = "íris azul.png") => importCharacterPackage({
    ownerId, name, files: [
      { path: "puppet.json", bytes: Buffer.from(JSON.stringify({ views: { front: {
        layers: [{ name: "head", url: "head.png", x: 0, y: 0, w: 4, h: 5, z: 1 }],
        eyes: { states: [{ url: eye }] },
      } } })) },
      { path: "head.png", bytes: Buffer.from("head") },
      { path: "íris azul.png", bytes: Buffer.from("iris") },
    ],
  });
  const own = await pack(owner.value.id, "Mine");
  const foreign = await pack(other.id, "Private");
  const foreignPath = assetUrl(`characters/${foreign.id}/head.png`);
  const forged = await pack(owner.value.id, "Imported foreign reference", foreignPath);
  const einstein = await importOwnedCharacter({
    email: owner.value.email, dir: path.resolve("private/characters/einstein-realista"),
  });
  const { default: next } = await import("next");
  const app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  const web = createServer(app.getRequestHandler());
  const base = await listen(web);
  t.after(async () => { web.close(); await app.close(); });
  const render = (...characters: unknown[]) => fetch(`${base}/api/render`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ template: "debate", scenario: "studio", characters }),
  });

  await t.test("refuses unreadable ids and cross-folder references before any core request", async () => {
    const views = { front: { layers: [{ url: foreignPath }] } };
    assert.equal((await render({ id: own.id }, { id: foreign.id, views })).status, 403);
    assert.equal((await render({ id: "not_library", views })).status, 403);
    assert.equal((await render({ id: forged.id })).status, 403);
    assert.deepEqual(calls, []);
  });

  const key = `characters/${own.id}/íris azul.png`;
  const head = `characters/${own.id}/head.png`;
  const download = (suffix: string) => fetch(base + assetUrl(key) + suffix);
  await t.test("binds the signature to the decoded key and exact expiry; bad signatures still allow a session", async () => {
    const exp = now() + 900;
    const valid = query(key, exp);
    const asset = await download(valid);
    assert.equal(asset.status, 200);
    assert.equal(await asset.text(), "iris");
    assert.match(asset.headers.get("cache-control")!, /no-store/);
    assert.equal((await fetch(base + assetUrl(head) + valid)).status, 401);
    for (const suffix of ["", query(key, now() - 1), query(head, exp), valid.replace(String(exp), String(exp + 1)),
      valid.slice(0, -1), `${valid}&exp=${exp}`, `${valid}&sig=extra`]) {
      assert.equal((await download(suffix)).status, 401);
    }
    assert.equal((await fetch(base + assetUrl(key) + "?sig=bad", { headers: { cookie } })).status, 200);
  });

  await t.test("rebuilds the cast, signs all nested library urls and keeps them out of responses and storage", async () => {
    const generated = { id: "char_generated", views: { front: { layers: [{ url: "data:image/png,fixture" }] } } };
    const before = now();
    const response = await render({ id: own.id, name: "Edited", views: { front: { layers: [{ url: foreignPath }] } } },
      { id: einstein.id }, generated);
    assert.equal(response.status, 202);
    assert.doesNotMatch(await response.text(), /[?&](exp|sig)=/);
    assert.deepEqual(calls, ["/v1/tones", "/v1/render"]);
    const [first, second, third] = renders[0].characters;
    assert.equal(first.name, "Edited");
    assert.deepEqual(third, generated);
    assert.ok(!JSON.stringify(first).includes(foreign.id));
    const exp = Number(new URL(first.views.front.layers[0].url).searchParams.get("exp"));
    assert.ok(exp >= before + 900 && exp <= now() + 900);
    assert.equal(first.views.front.layers[0].url, "https://animindly.com" + assetUrl(head) + query(head, exp));
    assert.ok(JSON.stringify(first.views).includes("https://animindly.com" + assetUrl(key) + query(key, exp)));
    assert.ok(second.views.front.visemes.X && second.views.front.expressions && second.views.left.layers.length);
    let count = 0;
    JSON.stringify(second.views, (field, value) => {
      if (field === "url") {
        const url = new URL(value);
        const decoded = decodeURIComponent(url.pathname.slice("/api/library/assets/".length));
        assert.ok(decoded.startsWith(`characters/${einstein.id}/`));
        assert.equal(value, "https://animindly.com" + assetUrl(decoded) + query(decoded, exp));
        count++;
      }
      return value;
    });
    assert.ok(count > 30);
    for (const file of ["accounts.json", "owned.json", "spend.json"]) {
      assert.doesNotMatch(await readFile(path.join(dir, file), "utf8"), /[?&](exp|sig)=/);
    }
  });

  await t.test("an unset core key disables both issuing and accepting signatures", async () => {
    delete process.env.ANIMINDLY_CORE_KEY;
    const original = { id: own.id, views: { front: { layers: [{ url: assetUrl(head) }] } } };
    assert.equal((await render(original)).status, 202);
    assert.deepEqual(renders.at(-1)?.characters, [original]);
    assert.equal((await download(query(key, now() + 900))).status, 401);
  });
});
