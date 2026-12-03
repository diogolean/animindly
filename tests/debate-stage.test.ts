import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { puppetToRig } from "../lib/accounts/rig";
import type { LibraryCharacter } from "../lib/accounts/types";
import {
  blinkLids,
  inwardView,
  opponentGaze,
  personaName,
  speakingViseme,
  STAGE_ASPECT,
  STAGE_EYE_LINE,
  stageSide,
  viewHasArt,
} from "../lib/debate-cast";
import type { CharacterView } from "../lib/contract";
import { closeFrame } from "../lib/stage-frame";
import { fixtureScene, presentStageScene, stageSceneryGate } from "../lib/stage-scene";

const character = {
  id: "einstein",
  ownerId: "usr",
  name: "Einstein realista",
  personaSheetRef: "Albert Einstein",
  views: {},
  puppetUrl: "/puppet.json",
  layers: [],
  emotionSheetUrl: null,
  status: "ready",
  createdAt: "",
  updatedAt: "",
} as LibraryCharacter;

describe("debate stage", () => {
  const rig = puppetToRig(character, JSON.parse(readFileSync("private/characters/einstein-realista/puppet.json", "utf8")));

  it("faces the two sides toward each other on the 3/4 views and shares the eye line", () => {
    const left = inwardView(rig, "left");
    const right = inwardView(rig, "right");
    assert.equal(left.facing, "three-quarter");
    assert.equal(right.facing, "three-quarter");
    assert.equal(left.view, "right");
    assert.equal(right.view, "left");
    assert.equal(opponentGaze("left"), "right");
    assert.equal(opponentGaze("right"), "left");
    assert.deepEqual([0, 1, 2, 3].map((index) => stageSide(index, 4)), ["left", "left", "right", "right"]);
    const ratios = [rig.views[left.view], rig.views[right.view]].map(eyeRatio);
    for (const ratio of ratios) assert.ok(Math.abs(ratio - STAGE_EYE_LINE) < 0.04, String(ratio));
    const aspects = [rig.views[left.view], rig.views[right.view]].map((view) => {
      const frame = closeFrame(view);
      return frame.w / frame.h;
    });
    for (const aspect of aspects) assert.ok(Math.abs(aspect - STAGE_ASPECT) < 0.03, String(aspect));
  });

  it("keeps a missing 3/4 on the front view and does not invent art", () => {
    const frontOnly = puppetToRig(character, { views: { front: rig.views.front } });
    assert.equal(inwardView(frontOnly, "left").facing, "front");
    assert.equal(inwardView(frontOnly, "right").view, "front");
    const empty = puppetToRig({ ...character, name: "Einstein charge" }, { views: { front: { canvas: { w: 10, h: 10 }, layers: [] } } });
    assert.equal(inwardView(empty, "right").facing, "missing");
    assert.equal(viewHasArt(empty.views.front), false);
  });

  it("blinks on the clock and swaps only mouths the view already has", () => {
    assert.equal(blinkLids(0), "open");
    assert.equal(blinkLids(3.5), "closed");
    assert.equal(blinkLids(3.6), "open");
    const view = rig.views.front;
    assert.equal(speakingViseme(view, 0), "A");
    assert.notEqual(speakingViseme(view, 1), speakingViseme(view, 0));
    const quiet: CharacterView = { canvas: { w: 8, h: 8 }, layers: [], visemes: {} };
    assert.equal(speakingViseme(quiet, 3), "X");
  });

  it("uses a plain persona name and the wikiquote title", () => {
    assert.equal(personaName(character), "Albert Einstein");
    assert.equal(personaName({ name: "Einstein charge", personaSheetRef: "https://en.wikiquote.org/wiki/Albert_Einstein" }), "Albert Einstein");
    assert.equal(personaName({ name: "Einstein charge", personaSheetRef: "https://example.com/secret" }), "Einstein charge");
  });

  it("keeps scenery on the fixture unless every paid gate is open", () => {
    const plate = fixtureScene(["Albert Einstein", "Einstein charge"], "o tempo");
    assert.equal(plate.preview, true);
    assert.equal(plate.source, "fixture");
    assert.equal(plate.imageUrl, null);
    assert.equal(plate.scenario, "studio");
    assert.equal(fixtureScene(["Sócrates"], "").scenario, "agora");
    const closed = { role: "super_admin" as const, generationOn: false, mode: "off" as const, ledgerReady: false, pricePublished: false };
    assert.equal(stageSceneryGate(closed), "fixture");
    assert.equal(stageSceneryGate({ ...closed, role: "user", generationOn: true, mode: "core", ledgerReady: true, pricePublished: true }), "fixture");
    assert.equal(stageSceneryGate({ role: "admin", generationOn: true, mode: "core", ledgerReady: true, pricePublished: true }), "core");
    const generated = presentStageScene({
      scenario: "arena",
      source: "core",
      preview: false,
      live: false,
      imageUrl: "/api/files/stage/shared_backgrounds/stage_abc.png",
    }, plate);
    assert.equal(generated.preview, false);
    assert.equal(generated.imageUrl, "/api/files/stage/shared_backgrounds/stage_abc.png");
    const leaked = presentStageScene({
      scenario: "arena",
      source: "core",
      preview: false,
      live: true,
      imageUrl: "https://generativelanguage.googleapis.com/secret.png",
    }, plate);
    assert.equal(leaked.preview, true);
    assert.equal(leaked.imageUrl, null);
    const route = readFileSync("app/api/stage/scenery/route.ts", "utf8");
    const screen = readFileSync("components/debate-stage.tsx", "utf8");
    assert.match(route, /guardedGeneration/);
    assert.match(route, /stageSceneryGate/);
    assert.equal(route.includes("GEMINI"), false);
    assert.equal(route.includes("googleapis"), false);
    assert.match(screen, /data-testid="stage-preview"/);
    assert.match(screen, /data-testid="stage-scenery"/);
    assert.match(screen, /opponentGaze|gaze=\{gaze\}/);
    assert.match(screen, /speakingViseme/);
    assert.match(screen, /scenery=\{false\}/);
    assert.equal(screen.includes("startRender"), false);
  });
});

function eyeRatio(view: CharacterView): number {
  const frame = closeFrame(view);
  const eyes = view.layers.find((layer) => layer.name === "eye_white" || layer.name === "eyes");
  assert.ok(eyes);
  return (eyes.y + eyes.h / 2 - frame.y) / frame.h;
}
