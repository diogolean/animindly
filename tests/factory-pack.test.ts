import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeImportFiles } from "../lib/accounts/factory-pack";
import { puppetToRig } from "../lib/accounts/rig";
import type { LibraryCharacter } from "../lib/accounts/types";
import { VISEMES } from "../lib/contract";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function viewJson(mouthX: number) {
  const visemes = Object.fromEntries(VISEMES.map((name) => [name, { name: `mouth_${name}`, url: `mouths/${name}.png`, x: mouthX, y: 10, w: 8, h: 8, z: 10 }]));
  return Buffer.from(
    JSON.stringify({
      canvas: { w: 100, h: 200 },
      layers: [
        { name: "torso", url: "torso.png", x: 0, y: 80, w: 100, h: 120, z: 0 },
        { name: "head", url: "head.png", x: 20, y: 10, w: 60, h: 70, z: 2 },
        { name: "iris", url: "iris.png", x: 30, y: 30, w: 20, h: 8, z: 4 },
        { name: "eyes_closed", url: "eyes_closed.png", x: 30, y: 30, w: 20, h: 8, z: 5 },
      ],
      visemes,
      expressions: { neutral: { name: "expression_neutral", url: "expressions/neutral.png", x: mouthX, y: 10, w: 8, h: 8, z: 10 }, smug_smile: { name: "expression_smug_smile", url: "expressions/smug_smile.png", x: mouthX, y: 10, w: 8, h: 8, z: 10 } },
      eyeRig: { maxShift: [2, 1], irises: [[35, 34, 3], [55, 34, 3]] },
    }),
  );
}

function factoryFiles(prefix: string, mouthX: number) {
  const root = prefix ? `${prefix}/` : "";
  const files = [
    { path: `${root}puppet.json`, bytes: Buffer.from(JSON.stringify({ character_id: prefix || "isaac_newton_front", layers: { body: "body.png" } })) },
    { path: `${root}character.png`, bytes: PNG },
    { path: `${root}emotion_sheet.png`, bytes: PNG },
  ];
  for (const view of ["front", "left", "right"]) {
    files.push({ path: `${root}views/${view}/view.json`, bytes: viewJson(mouthX) });
    files.push({ path: `${root}views/${view}/torso.png`, bytes: PNG });
    files.push({ path: `${root}views/${view}/head.png`, bytes: PNG });
    files.push({ path: `${root}views/${view}/iris.png`, bytes: PNG });
    files.push({ path: `${root}views/${view}/eyes_closed.png`, bytes: PNG });
    files.push({ path: `${root}views/${view}/expressions/neutral.png`, bytes: PNG });
    files.push({ path: `${root}views/${view}/expressions/smug_smile.png`, bytes: PNG });
    for (const viseme of VISEMES) files.push({ path: `${root}views/${view}/mouths/${viseme}.png`, bytes: PNG });
  }
  return files;
}

describe("factory pack import", () => {
  it("turns the three Newton factory folders into one app pack with the Einstein layout", () => {
    const files = [
      ...factoryFiles("isaac_newton_front", 40),
      ...factoryFiles("isaac_newton", 30),
      ...factoryFiles("isaac_newton_profile", 12).filter((file) => file.path.includes("/views/front/") || file.path.endsWith("character.png") || file.path.endsWith("puppet.json")),
    ];
    const converted = normalizeImportFiles(files);
    const puppet = JSON.parse(converted.find((file) => file.path === "puppet.json")!.bytes.toString("utf8")) as {
      name: string;
      views: Record<string, { layers: { name: string }[]; visemes: Record<string, unknown>; base: string }>;
    };
    assert.equal(puppet.name, "Isaac Newton");
    assert.deepEqual(Object.keys(puppet.views).sort(), ["front", "profile", "three-quarter", "three-quarter-right"]);
    assert.equal(puppet.views.front.base, "layers/front/");
    assert.equal(converted.some((file) => file.path === "layers/front/mouths/X.png"), true);
    assert.equal(converted.some((file) => file.path === "layers/three-quarter/mouths/A.png"), true);
    assert.equal(converted.some((file) => file.path === "views/front.png"), true);
    assert.equal(converted.some((file) => file.path === "emotion-sheet.png"), true);
    const character: LibraryCharacter = {
      id: "chr_newton",
      ownerId: "usr_test",
      name: "Isaac Newton",
      personaSheetRef: null,
      views: {},
      puppetUrl: "puppet.json",
      layers: [],
      emotionSheetUrl: null,
      status: "ready",
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    };
    const rig = puppetToRig(character, puppet);
    assert.equal(rig.views.front.layers.some((layer) => layer.name === "head"), true);
    assert.equal(Boolean(rig.views.front.visemes.X && rig.views.left.visemes.X && rig.views.right.visemes.X), true);
    assert.equal(rig.views.right.layers.length > 0, true);
  });

  it("does not turn a profile-only folder into a character with a right view", () => {
    const files = factoryFiles("isaac_newton_profile", 12).filter((file) => file.path.includes("/views/front/") || file.path.endsWith("character.png") || file.path.endsWith("puppet.json") || file.path.endsWith("emotion_sheet.png"));
    const converted = normalizeImportFiles(files);
    const puppet = JSON.parse(converted.find((file) => file.path === "puppet.json")!.bytes.toString("utf8")) as { views: Record<string, unknown> };
    assert.deepEqual(Object.keys(puppet.views), ["profile"]);
    assert.equal(converted.some((file) => file.path === "views/three-quarter-right.png"), false);
  });

  it("keeps a matrix record and the character id when a CORE pack is imported", () => {
    const files = factoryFiles("", 40).filter((file) => file.path !== "puppet.json");
    files.push({ path: "character.json", bytes: Buffer.from(JSON.stringify({ id: "deepseek_cyborg_v3", name: "deepseek_cyborg_v3" })) });
    files.push({
      path: "matrix.json",
      bytes: Buffer.from(JSON.stringify({ schema: "animind.matrix.v1", version: 1, name: "deepseek_cyborg_v3", eyesTrack: false, ready: true, failedGates: [], views: { front: { eyeLine: 10, chin: 20, face: 10, mouth: [5, 15], eyes: [] } } })),
    });
    const converted = normalizeImportFiles(files);
    const puppet = JSON.parse(converted.find((file) => file.path === "puppet.json")!.bytes.toString("utf8")) as {
      id: string;
      name: string;
      matrix: { schema: string; ready: boolean };
    };
    assert.equal(puppet.id, "deepseek_cyborg_v3");
    assert.equal(puppet.name, "deepseek_cyborg_v3");
    assert.equal(puppet.matrix.schema, "animind.matrix.v1");
    assert.equal(puppet.matrix.ready, true);
    assert.equal(converted.some((file) => file.path === "matrix.json"), true);
  });

  it("leaves an app puppet pack unchanged", () => {
    const files = [{ path: "puppet.json", bytes: Buffer.from(JSON.stringify({ name: "Einstein realista", views: { front: { layers: [{ name: "head" }] } } })) }];
    assert.equal(normalizeImportFiles(files), files);
  });
});
