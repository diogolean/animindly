import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { puppetToRig } from "../lib/accounts/rig";
import type { LibraryCharacter } from "../lib/accounts/types";
import { chargeCharacterRig, type ApprovedHeads } from "../lib/charge-parity";
import {
  CHARACTER_MATRIX_VERSION,
  MATRIX_BROWS,
  MATRIX_EYES,
  MATRIX_MOUTHS,
  buildCharacterMatrix,
  matrixColumns,
} from "../lib/character-matrix";
import { VISEMES } from "../lib/contract";
import { EXPRESSION_ORDER } from "../lib/emotion-map";

function character(name: string): LibraryCharacter {
  return {
    id: "chr_matrix",
    ownerId: "usr_test",
    name,
    personaSheetRef: null,
    views: {},
    puppetUrl: "puppet.json",
    layers: [],
    emotionSheetUrl: null,
    status: "ready",
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

const heads: ApprovedHeads = {
  front: { file: "head_front.png", url: "/api/packs/charge-approved/head_front.png", canvas: { w: 760, h: 786 } },
  left: { file: "head_3q_left.png", url: "/api/packs/charge-approved/head_3q_left.png", canvas: { w: 740, h: 780 } },
  right: { file: "head_3q_right.png", url: "/api/packs/charge-approved/head_3q_right.png", canvas: { w: 750, h: 784 } },
};

describe("character matrix", () => {
  it("keeps one fixed column list for every character", () => {
    const columns = matrixColumns();
    assert.deepEqual(
      columns.filter((column) => column.group === "mouth").map((column) => column.label),
      [...MATRIX_MOUTHS],
    );
    assert.deepEqual(
      columns.filter((column) => column.group === "eyes").map((column) => column.label),
      [...MATRIX_EYES],
    );
    assert.deepEqual(
      columns.filter((column) => column.group === "brows").map((column) => column.label),
      [...MATRIX_BROWS],
    );
    assert.deepEqual(
      columns.filter((column) => column.group === "expression").map((column) => column.label),
      [...EXPRESSION_ORDER],
    );
  });

  it("marks Einstein realista mouths, eyes, and expressions present and raised brows missing", () => {
    const puppet = JSON.parse(readFileSync(new URL("../private/characters/einstein-realista/puppet.json", import.meta.url), "utf8"));
    const rig = puppetToRig(character("Einstein realista"), puppet);
    const matrix = buildCharacterMatrix({ characterId: "chr_einstein", name: "Einstein realista", rig, puppet });
    assert.equal(matrix.version, CHARACTER_MATRIX_VERSION);
    assert.deepEqual(
      matrix.rows.map((row) => row.id),
      ["front", "three_quarter_left", "three_quarter_right"],
    );
    assert.equal(matrix.columns.length, matrixColumns().length);
    const front = matrix.rows[0]!;
    assert.equal(front.cells.find((cell) => cell.column === "mouth:A")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "mouth:smile")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "eyes:closed")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "eyes:gaze_left")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "brows:neutral")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "brows:raised_max")?.status, "missing");
    assert.equal(front.cells.find((cell) => cell.column === "brows:frown")?.status, "missing");
    assert.equal(front.cells.find((cell) => cell.column === "expression:happy")?.status, "present");
    assert.ok(matrix.summary.present > 0);
    assert.ok(matrix.summary.missing > 0);
    assert.equal(matrix.summary.total, matrix.rows.length * matrix.columns.length);
    assert.equal(matrix.summary.gates.some((gate) => gate.name === "mouthQA.mouthless" && gate.value === "true"), true);
  });

  it("adds the profile row only when that view exists and keeps the same columns", () => {
    const layer = (name: string) => ({ name, url: `${name}.png`, x: 0, y: 0, w: 8, h: 8, z: 1 });
    const visemes = Object.fromEntries(VISEMES.map((name) => [name, { ...layer(`mouth_${name}`), z: 10 }]));
    const face = {
      canvas: { w: 100, h: 120 },
      layers: [layer("head"), layer("brows"), layer("eyes"), layer("eye_white"), layer("iris"), layer("eye_socket"), layer("eyes_half"), layer("eyes_closed")],
      visemes,
      expressions: {
        neutral: layer("neutral"),
        happy: layer("happy"),
        ironic: layer("ironic"),
        angry: layer("angry"),
        sad: layer("sad"),
        surprised: layer("surprised"),
        thoughtful: layer("thoughtful"),
      },
    };
    const puppet = {
      name: "Isaac Newton",
      qa: { score: 100, failed: [] },
      views: {
        front: face,
        "three-quarter": face,
        "three-quarter-right": face,
        profile: { ...face, expressions: { ...face.expressions } },
      },
    };
    const rig = puppetToRig(character("Isaac Newton"), puppet);
    const matrix = buildCharacterMatrix({ characterId: "chr_newton", name: "Isaac Newton", rig, puppet });
    assert.deepEqual(
      matrix.rows.map((row) => row.id),
      ["front", "three_quarter_left", "three_quarter_right", "profile"],
    );
    assert.equal(matrix.rows[3]?.cells.find((cell) => cell.column === "mouth:X")?.status, "present");
    assert.equal(matrix.rows[3]?.cells.find((cell) => cell.column === "expression:smug_smile")?.status, "missing");
    assert.equal(matrix.rows[3]?.cells.find((cell) => cell.column === "expression:stressed_grimace")?.status, "missing");
    assert.equal(matrix.columns.length, matrixColumns().length);
    assert.equal(matrix.summary.gates.some((gate) => gate.name === "qa.score" && gate.value === "100"), true);
  });

  it("shows the charge heads as missing mouths, eyes, brows, and expressions", () => {
    const rig = chargeCharacterRig(character("Einstein charge"), heads, null);
    const matrix = buildCharacterMatrix({ characterId: "chr_charge", name: "Einstein charge", rig, puppet: { views: {} } });
    assert.equal(matrix.rows.length, 3);
    assert.equal(matrix.rows.every((row) => row.present), true);
    assert.equal(matrix.rows.every((row) => row.cells.every((cell) => cell.status === "missing")), true);
    assert.equal(matrix.rows[0]?.cells.find((cell) => cell.column === "mouth:X")?.status, "missing");
    assert.equal(matrix.rows[0]?.cells.find((cell) => cell.column === "eyes:open")?.status, "missing");
    assert.ok(matrix.summary.missing > matrix.summary.present);
  });
});
