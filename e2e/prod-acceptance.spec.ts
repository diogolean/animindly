import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

/**
 * Production acceptance against ANIMINDLY_E2E_BASE_URL (default https://animindly.com).
 * Login uses ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD. Those steps skip when either is unset.
 * Credentials are never logged.
 */
const ARTIFACTS = path.join(process.cwd(), "e2e", "artifacts");
const EMAIL = process.env.ANIMINDLY_E2E_EMAIL?.trim() ?? "";
const PASSWORD = process.env.ANIMINDLY_E2E_PASSWORD?.trim() ?? "";
const CAN_LOGIN = Boolean(EMAIL && PASSWORD);

const CHARACTER_PROMPT = "Luna speaks about astronomy";
const MONOLOGUE_PROMPT = "Luna talks about the moon";
const DIALOGUE_PROMPT = "Uma conversa entre Luna e Orion sobre viver em Marte";

test("health reports a usable mode", async ({ request, page }, info) => {
  const response = await request.get("/api/health");
  expect(response.ok(), `GET /api/health status ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { mode?: string };
  expect(body.mode, "health.mode").toEqual(expect.stringMatching(/^(core|mock|off)$/));
  expect(body.mode, "production studio should be connected").not.toBe("off");

  await open(page, "/");
  await expect(page.getByTestId("core-mode")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "home");

  await open(page, "/login");
  await expect(page.getByTestId("login-email")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "login-page");

  await open(page, "/characters");
  await expect(page.getByTestId("my-characters")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "characters-guest");
});

test("login when credentials are set", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to run login");
  await login(page);
  await expect(page.getByTestId("logout")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "login");
});

test("Einstein cards show a face, not Pending", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to check Einstein cards");
  await login(page);
  await open(page, "/characters");
  await expect(page.getByTestId("my-characters")).toBeVisible();
  await expect(page.getByTestId("character-card").first()).toBeVisible({ timeout: 30_000 });

  const realistic = page.getByTestId("character-card").filter({ hasText: /Albert\s+Einstein|Einstein\s+(realista|realistic)/i });
  const charge = page.getByTestId("character-card").filter({ hasText: /Einstein\s+charge/i });
  await expect(realistic, "realistic Einstein card").toHaveCount(1);
  await expect(charge, "charge Einstein card").toHaveCount(1);
  await expectFaceCard(realistic);
  await expectFaceCard(charge);
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "einstein-cards");
});

test("creates a character from a prompt", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to create a character");
  await login(page);
  await open(page, "/");
  await page.getByTestId("creation-prompt").fill(CHARACTER_PROMPT);
  await page.getByTestId("avatar-only-toggle").click();
  const avatar = page.getByTestId("generate-avatar");
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute("data-state", /preview|confirm|sign-in/, { timeout: 15_000 });
  await avatar.click();
  await expect
    .poll(async () => {
      const result = page.getByTestId("avatar-preview-result");
      const progress = page.getByTestId("avatar-progress");
      const stage = page.getByTestId("avatar-core-stage");
      const blocked = page.getByTestId("generation-block");
      if (await blocked.count()) return `blocked:${(await blocked.textContent()) ?? ""}`;
      if (await result.isVisible().catch(() => false)) return "preview";
      if (await progress.isVisible().catch(() => false)) return "progress";
      if (await stage.isVisible().catch(() => false)) return "stage";
      return "";
    }, { timeout: 120_000 })
    .not.toBe("");
  const blocked = page.getByTestId("generation-block");
  if (await blocked.count()) throw new Error(`character creation blocked: ${await blocked.textContent()}`);
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "character-from-prompt");
});

test("monologue episode yields a playable video", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to generate a monologue");
  await login(page);
  await generateEpisode(page, MONOLOGUE_PROMPT, 1);
  await expectPlayableVideo(page);
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "monologue");
});

test("two-character dialogue episode yields a playable video", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to generate a dialogue");
  await login(page);
  await generateEpisode(page, DIALOGUE_PROMPT, 2);
  await expect(page.getByTestId("transcript")).toContainText(/Luna/i);
  await expect(page.getByTestId("transcript")).toContainText(/Orion/i);
  await expectPlayableVideo(page);
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "dialogue");
});

async function open(page: Page, pathname: string) {
  await page.goto(pathname, { waitUntil: "domcontentloaded" });
  await dismissConsent(page);
}

async function dismissConsent(page: Page) {
  const deny = page.getByTestId("consent-deny");
  if (await deny.isVisible().catch(() => false)) await deny.click();
}

async function login(page: Page) {
  await open(page, "/login?next=/characters");
  await page.getByTestId("login-email").fill(EMAIL);
  await page.getByTestId("login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-error")).toHaveCount(0);
  await expect(page.getByTestId("my-characters")).toBeVisible({ timeout: 30_000 });
}

async function expectFaceCard(card: Locator) {
  await expect(card).toBeVisible();
  await expect(card.locator("[data-plate='pending']")).toHaveCount(0, { timeout: 30_000 });
  await expect(card.getByTestId("pending-face")).toHaveCount(0);
  await expect(card.getByText(/^(Pending|Pendente)$/)).toHaveCount(0);
  const face = card.locator("[data-testid='card-view-front'], [data-testid='avatar-canvas'], [data-testid='card-stage'] canvas, img");
  await expect(face.first(), "card shows a face").toBeVisible({ timeout: 30_000 });
}

async function generateEpisode(page: Page, prompt: string, characters: number) {
  await open(page, "/");
  await page.getByTestId("creation-prompt").fill(prompt);
  await expect(page.getByTestId("generate")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("generate").click();
  await expect(page.getByTestId("login-gate")).toHaveCount(0);
  const blocked = page.getByTestId("generation-block");
  const off = page.getByTestId("generation-off");
  const stream = page.getByTestId("stream-character-0");
  await expect
    .poll(async () => {
      if (await blocked.isVisible().catch(() => false)) return `blocked:${(await blocked.textContent()) ?? ""}`;
      if (await off.isVisible().catch(() => false)) return `off:${(await off.textContent()) ?? ""}`;
      if (await stream.isVisible().catch(() => false)) return "stream";
      if (await page.getByTestId("render-result").isVisible().catch(() => false)) return "done";
      return "";
    }, { timeout: renderTimeoutMs() })
    .toMatch(/^(stream|done)$/);
  if (characters > 1) {
    await expect
      .poll(async () => {
        if (await page.getByTestId("stream-character-1").isVisible().catch(() => false)) return true;
        if (await page.getByTestId("render-result").isVisible().catch(() => false)) return true;
        return false;
      }, { timeout: 60_000 })
      .toBeTruthy();
  }
  await expect(page.getByTestId("render-result")).toBeVisible({ timeout: renderTimeoutMs() });
}

async function expectPlayableVideo(page: Page) {
  const core = page.getByTestId("core-player");
  if (await core.count()) {
    await expect(core).toBeVisible();
    await expect(core).toHaveAttribute("src", /.+/);
    await expect.poll(async () => core.evaluate((el: HTMLVideoElement) => el.readyState), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
    const duration = await core.evaluate((el: HTMLVideoElement) => el.duration);
    expect(duration, "core video duration").toBeGreaterThan(1);
    await core.evaluate((el: HTMLVideoElement) => {
      el.muted = true;
      return el.play();
    });
    await expect.poll(async () => core.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.1);
    return;
  }

  const canvas = page.getByTestId("preview-canvas");
  await expect(canvas).toBeVisible();
  await expect(async () => {
    const first = await canvas.screenshot();
    await page.waitForTimeout(700);
    const second = await canvas.screenshot();
    expect(Buffer.compare(first, second), "preview frames should change while playing").not.toBe(0);
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId("download")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("download")).toHaveAttribute("download", /\.(webm|mp4)$/);
}

async function expectNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      scrollWidth: Math.max(doc.scrollWidth, body.scrollWidth),
      clientWidth: doc.clientWidth,
    };
  });
  expect(metrics.scrollWidth, `horizontal overflow ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function snap(page: Page, info: TestInfo, name: string) {
  await mkdir(ARTIFACTS, { recursive: true });
  const file = path.join(ARTIFACTS, `${info.project.name}-${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  await info.attach(name, { path: file, contentType: "image/png" });
}

function renderTimeoutMs() {
  return process.env.ANIMINDLY_E2E_RENDER_TIMEOUT_MS ? Number(process.env.ANIMINDLY_E2E_RENDER_TIMEOUT_MS) : 15 * 60_000;
}
