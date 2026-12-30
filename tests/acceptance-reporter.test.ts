import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACCEPTANCE_PROJECTS,
  ACCEPTANCE_TITLES,
  TITLE_CHARACTER,
  TITLE_DIALOGUE,
  TITLE_EPISODE,
  buildAcceptanceProof,
  type AcceptanceEpisodeRecord,
  type AcceptanceTestRecord,
} from "../e2e/acceptance-proof";

function record(title: string, project: string, status: string, error: string | null = null): AcceptanceTestRecord {
  return { title, project, status, error };
}

function allPassed(): AcceptanceTestRecord[] {
  return ACCEPTANCE_PROJECTS.flatMap((project) => ACCEPTANCE_TITLES.map((title) => record(title, project, "passed")));
}

function episode(kind: string, overrides: Partial<AcceptanceEpisodeRecord> = {}): AcceptanceEpisodeRecord {
  return {
    kind,
    job_id: `job_${kind}`,
    rigged: kind === "dialogue" ? [true, true] : [true],
    mouths_measured: 4,
    frame_qa_pass: true,
    duration_ms: 12_000,
    ...overrides,
  };
}

function allEpisodes(overrides: Partial<Record<"monologue" | "dialogue" | "einstein", Partial<AcceptanceEpisodeRecord>>> = {}): AcceptanceEpisodeRecord[] {
  return [
    episode("monologue", overrides.monologue),
    episode("dialogue", overrides.dialogue),
    episode("einstein", overrides.einstein),
  ];
}

describe("acceptance proof reporter", () => {
  it("marks passed when every test ran and passed in both projects", () => {
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests: allPassed(),
      screenshots: ["e2e/artifacts/desktop-home.png"],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes(),
    });
    assert.equal(proof.tool, "playwright");
    assert.equal(proof.passed, true);
    assert.equal(proof.both_einsteins_visible, true);
    assert.equal(proof.character_created, true);
    assert.equal(proof.episode_created, true);
    assert.equal(proof.dialogue_created, true);
    assert.deepEqual(proof.screenshots, ["e2e/artifacts/desktop-home.png"]);
    assert.equal(proof.tests.length, ACCEPTANCE_TITLES.length * ACCEPTANCE_PROJECTS.length);
    assert.equal(proof.episodes.length, 3);
    assert.deepEqual(proof.episodes[0], {
      job_id: "job_monologue",
      rigged: [true],
      mouths_measured: 4,
      frame_qa_pass: true,
      duration_ms: 12_000,
    });
  });

  it("marks passed and the matching flag false when one test failed", () => {
    const tests = allPassed().map((test) =>
      test.title === TITLE_EPISODE && test.project === "mobile"
        ? record(test.title, test.project, "failed", "video duration")
        : test,
    );
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests,
      screenshots: [],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes(),
    });
    assert.equal(proof.passed, false);
    assert.equal(proof.episode_created, false);
    assert.equal(proof.character_created, true);
    assert.equal(proof.dialogue_created, true);
    assert.equal(proof.both_einsteins_visible, true);
  });

  it("treats a skipped test as false", () => {
    const tests = allPassed().map((test) =>
      test.title === TITLE_CHARACTER && test.project === "desktop"
        ? record(test.title, test.project, "skipped", "Set ANIMINDLY_E2E_EMAIL and ANIMINDLY_E2E_PASSWORD to create a character")
        : test,
    );
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests,
      screenshots: [],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes(),
    });
    assert.equal(proof.passed, false);
    assert.equal(proof.character_created, false);
    assert.equal(proof.episode_created, true);
  });

  it("treats a missing project as false", () => {
    const tests = allPassed().filter((test) => test.project !== "mobile");
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests,
      screenshots: [],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes(),
    });
    assert.equal(proof.passed, false);
    assert.equal(proof.both_einsteins_visible, false);
    assert.equal(proof.character_created, false);
    assert.equal(proof.episode_created, false);
    assert.equal(proof.dialogue_created, false);
    assert.equal(proof.tests.every((test) => test.project === "desktop"), true);
  });

  it("treats a missing dialogue result as dialogue_created false", () => {
    const tests = allPassed().filter((test) => !(test.title === TITLE_DIALOGUE && test.project === "mobile"));
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests,
      screenshots: [],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes(),
    });
    assert.equal(proof.passed, false);
    assert.equal(proof.dialogue_created, false);
    assert.equal(proof.episode_created, true);
  });

  it("keeps episode_created false when the finished job used a placeholder rig", () => {
    const proof = buildAcceptanceProof({
      baseUrl: "https://animindly.com",
      tests: allPassed(),
      screenshots: [],
      runAt: "2026-12-30T15:00:00.000Z",
      episodes: allEpisodes({
        monologue: { rigged: [false], mouths_measured: 0, frame_qa_pass: true },
      }),
    });
    assert.equal(proof.episode_created, false);
    assert.equal(proof.dialogue_created, true);
    assert.equal(proof.passed, false);
    assert.deepEqual(proof.episodes[0]?.rigged, [false]);
    assert.equal(proof.episodes[0]?.mouths_measured, 0);
    assert.equal(proof.episodes[0]?.frame_qa_pass, true);
  });
});
