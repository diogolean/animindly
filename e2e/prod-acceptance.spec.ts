import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  assertFinishedEpisodeJob,
  readJobFromBrowser,
  watchBrowserJobs,
  type AcceptanceEpisodeKind,
} from "./acceptance-jobs";
import {
  AVATAR_POLL_KEY,
  AVATAR_TIMEOUT_MS,
  EPISODE_TIMEOUT_MS,
  isCreateProject,
  readAcceptanceRunState,
  writeAcceptanceRunState,
} from "./acceptance-state";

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
const CHARACTER_NAME = "Luna";
const MONOLOGUE_PROMPT = "Luna talks about the moon";
const DIALOGUE_PROMPT = "Uma conversa entre Luna e Orion sobre viver em Marte";
const EINSTEIN_PROMPT = "Einstein talks about curiosity";
const REALISTIC_EINSTEIN = /Albert\s+Einstein|Einstein\s+(realista|realistic)/i;

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
});

test.afterEach(async ({ page }) => {
  const errors = pageErrors.get(page) ?? [];
  expect(errors, `uncaught page errors: ${errors.join(" | ")}`).toEqual([]);
  if (!page.isClosed()) await expectNoHorizontalOverflow(page);
});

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

  const realistic = page.getByTestId("character-card").filter({ hasText: REALISTIC_EINSTEIN });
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
  test.setTimeout(AVATAR_TIMEOUT_MS + 90_000);
  await login(page);
  if (isCreateProject(info.project.name)) {
    await createCharacter(page);
    const requestId = await page.evaluate((key) => window.sessionStorage.getItem(key), AVATAR_POLL_KEY);
    expect(requestId, "avatar poll id after a finished character").toBeTruthy();
    await writeAcceptanceRunState({ characterRequestId: requestId ?? "", characterName: CHARACTER_NAME });
  } else {
    await viewCreatedCharacter(page);
  }
  await expectFinishedAvatar(page);
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "character-from-prompt");
});

test("monologue episode yields a playable video", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to generate a monologue");
  test.setTimeout(EPISODE_TIMEOUT_MS + 90_000);
  await login(page);
  if (isCreateProject(info.project.name)) {
    const jobs = watchBrowserJobs(page);
    await generateEpisode(page, MONOLOGUE_PROMPT, 1);
    const videoUrl = await expectPlayableVideo(page.getByTestId("core-player"));
    const episode = assertFinishedEpisodeJob(await waitForDoneJob(jobs), "monologue");
    await writeAcceptanceRunState({ monologueVideoUrl: videoUrl, episodes: [episode] });
  } else {
    await viewSavedEpisodeJob(page, "monologue", "monologueVideoUrl");
  }
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "monologue");
});

test("two-character dialogue episode yields a playable video", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to generate a dialogue");
  test.setTimeout(EPISODE_TIMEOUT_MS + 90_000);
  await login(page);
  if (isCreateProject(info.project.name)) {
    const jobs = watchBrowserJobs(page);
    await generateEpisode(page, DIALOGUE_PROMPT, 2);
    await expect(page.getByTestId("transcript")).toContainText(/Luna/i);
    await expect(page.getByTestId("transcript")).toContainText(/Orion/i);
    const videoUrl = await expectPlayableVideo(page.getByTestId("core-player"));
    const episode = assertFinishedEpisodeJob(await waitForDoneJob(jobs), "dialogue");
    expect(episode.rigged.length, "dialogue result.rigged").toBeGreaterThan(1);
    await writeAcceptanceRunState({ dialogueVideoUrl: videoUrl, episodes: [episode] });
  } else {
    await viewSavedEpisodeJob(page, "dialogue", "dialogueVideoUrl");
  }
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "dialogue");
});

test("library Einstein episode yields a playable video", async ({ page }, info) => {
  test.skip(!CAN_LOGIN, "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to generate a library Einstein episode");
  test.setTimeout(EPISODE_TIMEOUT_MS + 90_000);
  await login(page);
  if (isCreateProject(info.project.name)) {
    const jobs = watchBrowserJobs(page);
    await generateLibraryEinsteinEpisode(page);
    const videoUrl = await expectPlayableVideo(page.getByTestId("core-player"));
    const episode = assertFinishedEpisodeJob(await waitForDoneJob(jobs), "einstein");
    await writeAcceptanceRunState({ einsteinVideoUrl: videoUrl, episodes: [episode] });
  } else {
    await viewSavedEpisodeJob(page, "einstein", "einsteinVideoUrl");
  }
  await expectNoHorizontalOverflow(page);
  await snap(page, info, "einstein-episode");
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

async function createCharacter(page: Page) {
  await open(page, "/");
  await page.getByTestId("creation-prompt").fill(CHARACTER_PROMPT);
  const toggle = page.getByTestId("avatar-only-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  const avatar = page.getByTestId("generate-avatar");
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute("data-state", /preview|confirm|sign-in/, { timeout: 15_000 });
  await avatar.click();
  await waitForFinishedAvatar(page);
}

async function viewCreatedCharacter(page: Page) {
  const state = await readAcceptanceRunState();
  expect(state.characterRequestId, "character request from the create project").toBeTruthy();
  await open(page, "/");
  await page.evaluate(
    ({ key, requestId }) => {
      window.sessionStorage.setItem(key, requestId);
    },
    { key: AVATAR_POLL_KEY, requestId: state.characterRequestId ?? "" },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await dismissConsent(page);
  const toggle = page.getByTestId("avatar-only-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await waitForFinishedAvatar(page);
}

async function waitForFinishedAvatar(page: Page) {
  const deadline = Date.now() + AVATAR_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const blocked = await visibleBlockMessage(page, ["generation-block", "generation-off"]);
    if (blocked) throw new Error(blocked);
    if (await page.getByTestId("avatar-preview-result").isVisible().catch(() => false)) {
      const text = ((await page.getByTestId("avatar-preview-result").textContent()) ?? "").trim();
      throw new Error(`character creation showed a labeled fixture: ${text}`);
    }
    const review = page.getByTestId("avatar-review");
    if (await review.isVisible().catch(() => false)) {
      const ready = await review.getAttribute("data-ready");
      if (ready !== "true") {
        const text = ((await review.textContent()) ?? "").trim();
        throw new Error(text || "avatar review is not ready");
      }
    }
    if (await finishedAvatarVisible(page)) return;
    await page.waitForTimeout(500);
  }
  const blocked = await visibleBlockMessage(page);
  throw new Error(blocked || "character creation did not show a finished avatar with a loaded face");
}

async function finishedAvatarVisible(page: Page): Promise<boolean> {
  const review = page.getByTestId("avatar-review");
  if ((await review.getAttribute("data-ready").catch(() => null)) !== "true") return false;
  const stage = page.getByTestId("avatar-core-stage");
  if (!(await stage.isVisible().catch(() => false))) return false;
  return faceLoaded(stage);
}

async function expectFinishedAvatar(page: Page) {
  const blocked = await visibleBlockMessage(page);
  if (blocked) throw new Error(blocked);
  await expect(page.getByTestId("avatar-preview-result"), "labeled fixture is not a finished avatar").toHaveCount(0);
  await expect(page.getByTestId("avatar-progress")).toBeVisible();
  const review = page.getByTestId("avatar-review");
  await expect(review, "core review for the finished avatar").toBeVisible();
  await expect(review).toHaveAttribute("data-ready", "true");
  const stage = page.getByTestId("avatar-core-stage");
  await expect(stage, "finished avatar stage").toBeVisible();
  await expectLoadedFace(stage);
}

async function expectFaceCard(card: Locator) {
  await expect(card).toBeVisible();
  await expect(card.locator("[data-plate='pending']")).toHaveCount(0, { timeout: 30_000 });
  await expect(card.getByTestId("pending-face")).toHaveCount(0);
  await expect(card.getByText(/^(Pending|Pendente)$/)).toHaveCount(0);
  await expectLoadedFace(card);
}

async function expectLoadedFace(root: Locator) {
  await expect
    .poll(async () => faceLoaded(root), { timeout: 30_000 })
    .toBeTruthy();
}

async function faceLoaded(root: Locator): Promise<boolean> {
  const image = root.locator("[data-testid='card-view-front'], img").first();
  if (await image.count()) {
    const loaded = await image.evaluate((el) => {
      if (!(el instanceof HTMLImageElement)) return false;
      return el.complete && el.naturalWidth > 0 && el.naturalHeight > 0;
    }).catch(() => false);
    if (loaded && (await image.isVisible().catch(() => false))) return true;
  }
  const canvas = root.locator("[data-testid='avatar-canvas'], canvas").first();
  if (!(await canvas.count())) return false;
  if (!(await canvas.isVisible().catch(() => false))) return false;
  return canvas.evaluate((el) => {
    if (!(el instanceof HTMLCanvasElement)) return false;
    if (el.dataset.plate === "pending") return false;
    if (el.width < 2 || el.height < 2) return false;
    return getComputedStyle(el).visibility !== "hidden";
  }).catch(() => false);
}

async function waitForDoneJob(jobs: ReturnType<typeof watchBrowserJobs>) {
  await expect.poll(async () => Boolean(await jobs.lastDone()), { timeout: 15_000 }).toBeTruthy();
  return jobs.lastDone();
}

async function generateLibraryEinsteinEpisode(page: Page) {
  await open(page, "/characters");
  await expect(page.getByTestId("character-card").first()).toBeVisible({ timeout: 30_000 });
  const realistic = page.getByTestId("character-card").filter({ hasText: REALISTIC_EINSTEIN });
  await expect(realistic, "realistic Einstein card").toHaveCount(1);
  await realistic.click();
  await expect(page.getByTestId("character-detail")).toBeVisible();
  await expect(page.getByRole("heading", { name: REALISTIC_EINSTEIN })).toBeVisible();
  await page.getByTestId("use-video").click();
  await expect(page.getByTestId("library-character")).toContainText(/Einstein/i);
  await expect(page.getByTestId("library-character")).not.toContainText(/Luna/i);
  await generateEpisode(page, EINSTEIN_PROMPT, 1, { alreadyOpen: true });
}

async function generateEpisode(page: Page, prompt: string, characters: number, options?: { alreadyOpen?: boolean }) {
  if (!options?.alreadyOpen) await open(page, "/");
  await page.getByTestId("creation-prompt").fill(prompt);
  await expect(page.getByTestId("generate")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("generate").click();
  await expect(page.getByTestId("login-gate")).toHaveCount(0);
  const deadline = Date.now() + EPISODE_TIMEOUT_MS;
  let finished = false;
  while (Date.now() < deadline) {
    const blocked = await visibleBlockMessage(page, ["generation-block", "generation-off"]);
    if (blocked) throw new Error(blocked);
    if (await page.getByTestId("core-player").isVisible().catch(() => false)) {
      finished = true;
      break;
    }
    if (await page.getByTestId("preview-canvas").isVisible().catch(() => false)) {
      throw new Error("episode finished as a canvas preview instead of a video element");
    }
    await page.waitForTimeout(500);
  }
  if (!finished) {
    const blocked = await visibleBlockMessage(page, ["generation-block", "generation-off"]);
    throw new Error(blocked || "episode did not show a video element");
  }
  if (characters > 1) {
    await expect(page.getByTestId("transcript")).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.getByTestId("render-result")).toBeVisible();
  await expect(page.getByTestId("core-player"), "episode must finish as a video element").toBeVisible();
}

async function viewSavedEpisodeJob(
  page: Page,
  kind: AcceptanceEpisodeKind,
  videoKey: "monologueVideoUrl" | "dialogueVideoUrl" | "einsteinVideoUrl",
) {
  const state = await readAcceptanceRunState();
  const videoUrl = state[videoKey];
  const saved = state.episodes?.find((episode) => episode.kind === kind);
  expect(videoUrl, `${kind} video from the create project`).toBeTruthy();
  expect(saved?.job_id, `${kind} job id from the create project`).toBeTruthy();
  await viewSavedEpisode(page, videoUrl ?? "");
  assertFinishedEpisodeJob(await readJobFromBrowser(page, saved?.job_id ?? ""), kind);
}

async function viewSavedEpisode(page: Page, videoUrl: string) {
  await open(page, "/biblioteca");
  const filter = page.getByTestId("asset-filter-video");
  if (await filter.isVisible().catch(() => false)) await filter.click();
  const tail = pathTail(videoUrl);
  const videos = page.locator("video");
  await expect
    .poll(async () => {
      const count = await videos.count();
      for (let index = 0; index < count; index += 1) {
        const src = (await videos.nth(index).getAttribute("src")) ?? "";
        if (src === videoUrl || src.endsWith(tail) || videoUrl.endsWith(src)) return index;
      }
      return -1;
    }, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(0);
  const count = await videos.count();
  let target = videos.first();
  for (let index = 0; index < count; index += 1) {
    const src = (await videos.nth(index).getAttribute("src")) ?? "";
    if (src === videoUrl || src.endsWith(tail) || videoUrl.endsWith(src)) {
      target = videos.nth(index);
      break;
    }
  }
  await expect(target, `saved episode video ${tail}`).toBeVisible();
  await expectPlayableVideo(target);
}

async function expectPlayableVideo(video: Locator): Promise<string> {
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("src", /.+/);
  await expect
    .poll(async () => video.evaluate((el: HTMLVideoElement) => el.readyState), { timeout: 60_000 })
    .toBeGreaterThanOrEqual(1);
  const duration = await video.evaluate((el: HTMLVideoElement) => el.duration);
  expect(duration, "video duration").toBeGreaterThan(0);
  await video.evaluate((el: HTMLVideoElement) => {
    el.muted = true;
    return el.play();
  });
  await expect
    .poll(async () => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  return (await video.getAttribute("src")) ?? "";
}

async function visibleBlockMessage(page: Page, testIds = ["generation-block", "generation-off", "avatar-core-block"]): Promise<string> {
  for (const testId of testIds) {
    const loc = page.getByTestId(testId);
    if (await loc.first().isVisible().catch(() => false)) {
      const text = ((await loc.first().textContent()) ?? "").trim();
      return text || `${testId} is visible`;
    }
  }
  return "";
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

function pathTail(url: string): string {
  try {
    return new URL(url, "https://animindly.com").pathname;
  } catch {
    return url;
  }
}
