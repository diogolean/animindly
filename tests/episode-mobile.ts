import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

/** Optional browser leg of the loopback test. No production endpoint, credentials or image API. */
export async function verifyMobile(baseURL: string, email: string, password: string, video: Buffer, block: () => void) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.name));
    const fits = async () => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    };
    const login = await page.request.post("/api/auth/login", { data: { email, password } });
    assert.equal(login.status(), 200);
    await page.goto("/");
    await expect(page.getByTestId("core-mode")).toContainText("live core");
    await fits();
    await page.getByTestId("creation-prompt").fill("Debate: Luna and Max discuss space");
    await expect(page.getByTestId("episode-cast")).toContainText("Luna + Max");
    await page.getByTestId("generate").click();
    await expect(page.getByTestId("job-status")).toContainText("voices");
    await fits();
    const player = page.getByTestId("core-player");
    await expect(player).toBeVisible();
    await player.evaluate((el: HTMLVideoElement) => el.play());
    await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0);
    await expect(page.getByTestId("transcript")).toContainText("Hello");
    const download = page.waitForEvent("download");
    await page.getByTestId("download-core").click();
    assert.ok((await readFile(await (await download).path())).equals(video));
    await fits();
    block();
    await page.getByTestId("creation-prompt").fill("Monologue by Max about space");
    await expect(page.getByTestId("episode-cast")).toContainText("Monologue");
    await page.getByTestId("generate").click();
    await expect(page.getByTestId("generation-block")).toContainText("spend cap");
    await expect(player).toHaveCount(0);
    await fits();

    await page.goto("/biblioteca");
    await page.getByTestId("asset-filter-character").click();
    const cards = page.getByTestId("asset-card");
    await expect(cards).toHaveCount(2, { timeout: 30_000 });
    await expect(cards.filter({ hasText: "Einstein realista" })).toHaveCount(1);
    await expect(cards.filter({ hasText: "Einstein charge" })).toHaveCount(1);
    const stages = cards.locator('canvas[data-template="face"]:not([data-plate="pending"])');
    await expect(stages).toHaveCount(2);
    for (const stage of await stages.all()) {
      await expect(stage).toBeVisible();
      const bounds = await stage.boundingBox();
      assert.ok(bounds && Math.abs(bounds.width / bounds.height - 0.8) < 0.01);
    }
    await fits();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
