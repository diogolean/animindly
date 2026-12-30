import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { puppetToRig } from "../lib/accounts/rig";
import type { LibraryCharacter } from "../lib/accounts/types";
import { chargeCharacterRig, type ApprovedHeads } from "../lib/charge-parity";
import {
  MATRIX_BROWS,
  MATRIX_CONTRACT,
  MATRIX_EYES,
  MATRIX_MOUTHS,
  MATRIX_PARITY,
  buildCharacterMatrix,
  matrixColumns,
} from "../lib/character-matrix";
import { VISEMES } from "../lib/contract";
import { EXPRESSION_ORDER } from "../lib/emotion-map";

function character(name: string, status: LibraryCharacter["status"] = "ready"): LibraryCharacter {
  return {
    id: "chr_matrix",
    ownerId: "usr_test",
    name,
    personaSheetRef: null,
    views: {},
    puppetUrl: "puppet.json",
    layers: [],
    emotionSheetUrl: null,
    status,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

const heads: ApprovedHeads = {
  front: { file: "head_front.png", url: "/api/packs/charge-approved/head_front.png", canvas: { w: 760, h: 786 } },
  left: { file: "head_3q_left.png", url: "/api/packs/charge-approved/head_3q_left.png", canvas: { w: 740, h: 780 } },
  right: { file: "head_3q_right.png", url: "/api/packs/charge-approved/head_3q_right.png", canvas: { w: 750, h: 784 } },
};

function layer(name: string) {
  return { name, url: `${name}.png`, x: 0, y: 0, w: 8, h: 8, z: 1 };
}

function face(layers: ReturnType<typeof layer>[], visemes: Record<string, ReturnType<typeof layer>> = {}) {
  return {
    canvas: { w: 100, h: 120 },
    layers,
    visemes,
    expressions: {},
  };
}

describe("character matrix presentation", () => {
  it("adapts every character to the same grid and waits for the core fixture", () => {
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
    const matrix = buildCharacterMatrix({ characterId: "chr_empty", name: "Empty", rig: null, status: "draft" });
    assert.equal(matrix.contract, MATRIX_CONTRACT);
    assert.equal(matrix.parity, MATRIX_PARITY);
    assert.equal(matrix.signOff, "draft");
    assert.equal("version" in matrix, false);
  });

  it("marks Einstein realista visemes present and smile, raised brows, and frown missing", () => {
    const puppet = JSON.parse(readFileSync(new URL("../private/characters/einstein-realista/puppet.json", import.meta.url), "utf8"));
    const rig = puppetToRig(character("Einstein realista"), puppet);
    const matrix = buildCharacterMatrix({ characterId: "chr_einstein", name: "Einstein realista", rig, puppet, status: "ready" });
    assert.equal(matrix.contract, MATRIX_CONTRACT);
    assert.equal(matrix.parity, "waiting-for-fixture");
    assert.deepEqual(
      matrix.rows.map((row) => row.id),
      ["front", "three_quarter_left", "three_quarter_right"],
    );
    assert.equal(matrix.columns.length, matrixColumns().length);
    const front = matrix.rows[0]!;
    assert.equal(front.cells.find((cell) => cell.column === "mouth:A")?.status, "present");
    assert.equal(front.cells.find((cell) => cell.column === "mouth:smile")?.status, "missing");
    assert.equal(front.cells.find((cell) => cell.column === "eyes:open")?.status, "present");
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
    assert.equal(matrix.signOff, "ready");
  });

  it("keeps a real profile even when the character name contains charge", () => {
    const visemes = Object.fromEntries(VISEMES.map((name) => [name, { ...layer(`mouth_${name}`), z: 10 }]));
    const complete = face(
      [layer("head"), layer("brows"), layer("eyes"), layer("eye_white"), layer("iris"), layer("eye_socket"), layer("eyes_half"), layer("eyes_closed")],
      visemes,
    );
    const puppet = {
      name: "Einstein charge",
      views: {
        front: complete,
        "three-quarter": complete,
        "three-quarter-right": complete,
        profile: complete,
      },
    };
    const rig = puppetToRig(character("Einstein charge", "draft"), puppet);
    const matrix = buildCharacterMatrix({ characterId: "chr_charge_profile", name: "Einstein charge", rig, puppet, status: "draft" });
    assert.deepEqual(
      matrix.rows.map((row) => row.id),
      ["front", "three_quarter_left", "three_quarter_right", "profile"],
    );
    assert.equal(matrix.rows[3]?.present, true);
    assert.equal(matrix.rows[3]?.cells.find((cell) => cell.column === "mouth:X")?.status, "present");
    assert.equal(matrix.signOff, "draft");
  });

  it("shows no head on a torso-only view", () => {
    const puppet = {
      name: "Torso only",
      views: {
        front: face([layer("torso"), layer("body")]),
      },
    };
    const rig = puppetToRig(character("Torso only", "draft"), puppet);
    const matrix = buildCharacterMatrix({ characterId: "chr_torso", name: "Torso only", rig, puppet, status: "draft" });
    const front = matrix.rows[0]!;
    assert.equal(front.present, false);
    assert.equal(front.cells.every((cell) => cell.status === "missing"), true);
  });

  it("does not treat an iris or an eye white alone as open eyes", () => {
    const irisOnly = {
      name: "Iris only",
      views: { front: face([layer("head"), layer("iris")]) },
    };
    const whiteOnly = {
      name: "White only",
      views: { front: face([layer("head"), layer("eye_white")]) },
    };
    const irisMatrix = buildCharacterMatrix({
      characterId: "chr_iris",
      name: "Iris only",
      rig: puppetToRig(character("Iris only", "draft"), irisOnly),
      puppet: irisOnly,
      status: "draft",
    });
    const whiteMatrix = buildCharacterMatrix({
      characterId: "chr_white",
      name: "White only",
      rig: puppetToRig(character("White only", "draft"), whiteOnly),
      puppet: whiteOnly,
      status: "draft",
    });
    assert.equal(irisMatrix.rows[0]?.cells.find((cell) => cell.column === "eyes:open")?.status, "missing");
    assert.equal(whiteMatrix.rows[0]?.cells.find((cell) => cell.column === "eyes:open")?.status, "missing");
  });

  it("keeps human sign-off independent of stored eye QA fields", () => {
    const puppet = {
      name: "Draft eyes",
      views: {
        front: {
          ...face([layer("head"), layer("eyes"), layer("eye_white"), layer("iris"), layer("eye_socket")]),
          humanEyes: true,
          eyeRig: { ok: true },
        },
      },
    };
    const matrix = buildCharacterMatrix({
      characterId: "chr_draft",
      name: "Draft eyes",
      rig: puppetToRig(character("Draft eyes", "draft"), puppet),
      puppet,
      status: "draft",
    });
    assert.equal(matrix.signOff, "draft");
    assert.equal(matrix.rows[0]?.cells.find((cell) => cell.column === "eyes:open")?.status, "present");
    assert.equal(matrix.summary.gates.some((gate) => gate.name === "humanEyes"), true);
  });

  it("shows the charge heads as missing mouths, eyes, brows, and expressions", () => {
    const rig = chargeCharacterRig(character("Einstein charge", "draft"), heads, null);
    const matrix = buildCharacterMatrix({ characterId: "chr_charge", name: "Einstein charge", rig, puppet: { views: {} }, status: "draft" });
    assert.equal(matrix.rows.length, 3);
    assert.equal(matrix.rows.every((row) => row.present), true);
    assert.equal(matrix.rows.every((row) => row.cells.every((cell) => cell.status === "missing")), true);
    assert.equal(matrix.rows[0]?.cells.find((cell) => cell.column === "mouth:X")?.status, "missing");
    assert.equal(matrix.rows[0]?.cells.find((cell) => cell.column === "eyes:open")?.status, "missing");
    assert.ok(matrix.summary.missing > matrix.summary.present);
    assert.equal(matrix.signOff, "draft");
  });
});
