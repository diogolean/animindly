import assert from "node:assert/strict";
import { it } from "node:test";
import { generateEpisode, packIdForName } from "../lib/episode";
import { inferCreationPlan } from "../lib/planner";
import { fallbackVoiceCatalog } from "../lib/voices";

const view = { canvas: { w: 8, h: 8 }, layers: [], visemes: {} };
const rig = (id: string, name: string) => ({
  id, name, status: "ready", style: "rig", generator: "gemini",
  views: { front: view, left: view, right: view },
});

it("maps Newton and realistic Einstein to the saved packs", () => {
  assert.equal(packIdForName("Isaac Newton"), "isaac_newton");
  assert.equal(packIdForName("Albert Einstein"), "albert_einstein");
  assert.equal(packIdForName("Einstein charge"), null);
});

it("renders a Newton and Einstein debate from the library without creating characters", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(String(url));
    if (url === "/api/library") {
      return Response.json({
        characters: [
          { id: "chr_newton", name: "Isaac Newton" },
          { id: "chr_einstein", name: "Albert Einstein" },
        ],
      });
    }
    if (url === "/api/library/chr_newton") return Response.json({ rig: rig("chr_newton", "Isaac Newton") });
    if (url === "/api/library/chr_einstein") return Response.json({ rig: rig("chr_einstein", "Albert Einstein") });
    if (url === "/api/scenarios") return Response.json({ scenario: "studio" });
    if (url === "/api/render") {
      return Response.json({
        id: "job_debate", status: "queued", progress: 0,
      });
    }
    if (url === "/api/jobs/job_debate") {
      return Response.json({
        id: "job_debate", status: "done", progress: 1,
        result: {
          videoUrl: "/api/files/jobs/job_debate/preview.mp4",
          characters: [rig("isaac_newton", "Isaac Newton"), rig("albert_einstein", "Albert Einstein")],
          script: [],
        },
      });
    }
    throw new Error(`unexpected ${url}`);
  });
  const plan = inferCreationPlan("Debate: Isaac Newton and Albert Einstein discuss gravity");
  const done = await generateEpisode({
    plan, automatic: true, format: "16:9", catalog: fallbackVoiceCatalog(plan.language),
    onCharacter() {}, onScene() {}, onJob() {},
  });
  assert.equal(done.status, "done");
  assert.equal(calls.includes("/api/characters"), false);
  assert.deepEqual(calls.filter((url) => url.startsWith("/api/library")), [
    "/api/library", "/api/library/chr_newton", "/api/library", "/api/library/chr_einstein",
  ]);
});
