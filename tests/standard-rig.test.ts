import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { browStatus, eyeStatus, isMatrixId, matrixProblems, mouthStatus, readMatrixRecord, type RigView } from "../lib/matrix-v1";
import { placeRig, projectRig, RIG_STAGE } from "../lib/rig-frame";

const require = createRequire(import.meta.url);
const serverOnly = require.resolve("server-only");
require.cache[serverOnly] = { exports: {}, loaded: true, filename: serverOnly } as NodeModule;

function matrix(name: string) {
  return readMatrixRecord(JSON.parse(readFileSync(new URL(`../private/matrix/${name}.json`, import.meta.url), "utf8")));
}

describe("animind.matrix.v1 panel", () => {
  it("reads the three contract records and keeps a missing view missing", () => {
    for (const name of ["albert_einstein", "isaac_newton", "einstein_charge"]) {
      const raw = JSON.parse(readFileSync(new URL(`../private/matrix/${name}.json`, import.meta.url), "utf8"));
      assert.deepEqual(matrixProblems(raw), []);
      const record = readMatrixRecord(raw);
      assert.equal(record?.schema, "animind.matrix.v1");
      assert.equal(record?.version, 1);
      assert.equal(typeof record?.eyesTrack, "boolean");
      assert.ok(record?.views.front?.eyeLine);
      assert.ok(record?.views.front?.face);
    }
    assert.equal(matrix("albert_einstein")?.views.profile, undefined);
    assert.equal(matrix("einstein_charge")?.views.profile, undefined);
    assert.ok(matrix("isaac_newton")?.views.profile?.eyeLine);
    const three = readMatrixRecord({
      schema: "animind.matrix.v1",
      version: 1,
      name: "jesus",
      eyesTrack: true,
      views: {
        front: { eyeLine: 10, chin: 20, face: 10, mouth: [5, 15], eyes: [[1, 8, 3, 12]] },
        left: { eyeLine: 10, chin: 20, face: 10, mouth: [5, 15], eyes: [[1, 8, 3, 12]] },
        right: { eyeLine: 10, chin: 20, face: 10, mouth: [5, 15], eyes: [[1, 8, 3, 12]] },
      },
    });
    assert.equal(three?.views.three_quarter_left?.packView, "left");
    assert.equal(three?.views.three_quarter_right?.eyeLine, 10);
    assert.equal(three?.views.profile, undefined);
    assert.equal(isMatrixId("jesus"), true);
    assert.equal(isMatrixId("devil"), true);
    assert.equal(isMatrixId("../newton"), false);
  });

  it("places every measured view on the same eye line, face height, and center", () => {
    const places = ["albert_einstein", "isaac_newton", "einstein_charge"].flatMap((name) => {
      const record = matrix(name);
      return Object.values(record?.views ?? {}).map((view) => placeRig(view));
    });
    assert.ok(places.length >= 9);
    for (const place of places) {
      assert.ok(place);
      const eye = projectRig(place, place.centerX, place.eyeLine);
      assert.ok(Math.abs(eye.x - RIG_STAGE.width / 2) < 0.01);
      assert.ok(Math.abs(eye.y - RIG_STAGE.height * RIG_STAGE.eyeLine) < 0.01);
      assert.ok(Math.abs(place.face * place.scale - RIG_STAGE.height * RIG_STAGE.faceFill) < 0.01);
    }
    assert.equal(placeRig({ packView: "front", eyeLine: null, chin: 1, face: 1, mouth: null, eyes: [], mouthScale: 1, mouthOffset: [0, 0] }), null);
  });

  it("marks smile missing and contract brow poses present only when the pack has the parts", async () => {
    const { listMatrixIds, loadStandardRig } = await import("../lib/standard-rig");
    assert.deepEqual(listMatrixIds(), ["albert_einstein", "einstein_charge", "isaac_newton"]);
    assert.equal(loadStandardRig("jesus"), null);
    const empty: RigView = { canvas: { w: 10, h: 10 }, layers: [], visemes: {}, expressions: {}, eyeRig: null };
    assert.equal(mouthStatus(empty, "X"), "missing");
    assert.equal(browStatus(empty, "frown"), "missing");

    const newton = loadStandardRig("isaac_newton");
    assert.ok(newton);
    if (newton.art !== "pack") {
      assert.equal(newton.views.front, null);
      return;
    }
    const front = newton.views.front;
    assert.equal(mouthStatus(front, "A"), "present");
    assert.equal(mouthStatus(front, "smile"), "missing");
    assert.equal(mouthStatus(front, "happy"), "present");
    assert.equal(eyeStatus(front, true, "closed"), "present");
    assert.equal(eyeStatus(front, true, "gaze"), "present");
    assert.equal(browStatus(front, "raised_max"), "present");
    assert.equal(browStatus(front, "frown"), "present");
    assert.equal(newton.views.profile ? mouthStatus(newton.views.profile, "smug_smile") : "missing", "missing");

    const charge = loadStandardRig("einstein_charge");
    assert.ok(charge);
    if (charge.views.front) assert.equal(browStatus(charge.views.front, "neutral"), "missing");
    assert.equal(charge.views.profile, null);
  });
});
