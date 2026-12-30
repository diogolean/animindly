import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { LibraryCharacter } from "../lib/accounts/types";
import {
  acceptApprovedChargeUpload,
  CHARGE_HEAD_MAX_BYTES,
  chargeBlobKey,
  chargeBlobStore,
  chargeHeadPng,
  clearChargeHeadCache,
  discoverApprovedHeads,
} from "../lib/charge-heads";
import { chargeCharacterRig, facePreview, presentPairMember } from "../lib/charge-parity";
import { decodePngRgba, encodePngRgba } from "../lib/png-rgba";
import { closeFrame, FACE_TEMPLATE } from "../lib/stage-frame";
import { recoverPaintedEyes } from "../lib/eye-rig";

const root = process.cwd();
const approvedDir = path.join(root, "private/characters/einstein-charge-approved");
const fallbackFront = path.join(root, "private/characters/einstein-charge/views/front.png");

const originalRead = chargeBlobStore.read;
const originalWrite = chargeBlobStore.write;

function tinyPng(pixel: [number, number, number, number] = [12, 34, 56, 255]): Buffer {
  return Buffer.from(encodePngRgba({
    width: 2,
    height: 2,
    data: Uint8ClampedArray.from([
      ...pixel, ...pixel,
      ...pixel, ...pixel,
    ]),
  }));
}

function chargeCharacter(): LibraryCharacter {
  return {
    id: "chr_charge",
    ownerId: "usr_test",
    name: "Einstein charge",
    personaSheetRef: null,
    views: { front: "/api/library/assets/characters/chr_charge/views/front.png" },
    puppetUrl: "puppet.json",
    layers: [{ name: "body", url: "/files/layers/front/body.png" }],
    emotionSheetUrl: "/api/library/assets/characters/chr_charge/emotion-sheet.png",
    status: "ready",
    createdAt: "2026-11-08T00:00:00.000Z",
    updatedAt: "2026-11-08T00:00:00.000Z",
  };
}

beforeEach(() => {
  clearChargeHeadCache();
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.VERCEL;
  chargeBlobStore.read = originalRead;
  chargeBlobStore.write = originalWrite;
});

afterEach(() => {
  clearChargeHeadCache();
  chargeBlobStore.read = originalRead;
  chargeBlobStore.write = originalWrite;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
});

describe("charge head fallback", () => {
  it("serves the committed front.png when the approved folder and Blob are absent", async () => {
    assert.equal(existsSync(approvedDir), false);
    assert.equal(existsSync(fallbackFront), true);
    const head = await chargeHeadPng("head_front.png");
    assert.ok(head);
    const decoded = decodePngRgba(head.png);
    assert.ok(decoded);
    const discovered = await discoverApprovedHeads();
    assert.ok(discovered);
    assert.equal(discovered.front.url, "/api/packs/charge-approved/head_front.png");
    assert.equal(discovered.left, null);
    assert.equal(discovered.right, null);
    const shown = presentPairMember(chargeCharacter(), discovered, null);
    const rig = chargeCharacterRig(shown, discovered, null);
    const preview = facePreview(shown, rig.views.front);
    assert.notEqual(preview.kind, "pending");
    assert.equal(preview.kind, "stage");
    const frame = closeFrame(rig.views.front);
    assert.ok(Math.abs(frame.w / frame.h - FACE_TEMPLATE.aspect) < 0.03);
    const layer = rig.views.front.layers.find((item) => item.name === "head");
    assert.ok(layer);
    const eyeY = layer.y + layer.h * ((632 + 11 - 334) / 558);
    assert.ok(Math.abs((eyeY - frame.y) / frame.h - FACE_TEMPLATE.eyeLine) < 0.04);
    const measured = recoverPaintedEyes(decoded);
    assert.ok(measured);
    const sockets = measured.sockets.map((box) => ({ ...box, x: layer.x + box.x, y: layer.y + box.y }));
    const aligned = closeFrame(rig.views.front, sockets);
    const actualY = (Math.min(...sockets.map((box) => box.y)) + Math.max(...sockets.map((box) => box.y + box.h))) / 2;
    assert.ok(Math.abs((actualY - aligned.y) / aligned.h - FACE_TEMPLATE.eyeLine) < 0.002);
    assert.ok(aligned.y <= layer.y && aligned.y + aligned.h >= layer.y + layer.h);
    assert.equal(await chargeHeadPng("head_3q_left.png"), null);
    const route = readFileSync(path.join(root, "app/api/packs/charge-approved/[file]/route.ts"), "utf8");
    assert.match(route, /export async function PUT/);
    assert.match(route, /requireUser/);
    assert.match(route, /acceptApprovedChargeUpload/);
  });
});

describe("charge head admin upload", () => {
  it("rejects a non-admin and an invalid filename", async () => {
    const png = tinyPng();
    const denied = await acceptApprovedChargeUpload({ role: "user" }, "head_front.png", png);
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.status, 403);
      assert.equal(denied.code, "forbidden");
    }
    const invalid = await acceptApprovedChargeUpload({ role: "admin" }, "views/front.png", png);
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.status, 400);
      assert.equal(invalid.code, "invalid_file");
    }
    const traversal = await acceptApprovedChargeUpload({ role: "super_admin" }, "../head_front.png", png);
    assert.equal(traversal.ok, false);
    if (!traversal.ok) assert.equal(traversal.code, "invalid_file");
    const notPng = await acceptApprovedChargeUpload({ role: "admin" }, "head_front.png", Buffer.from("not-a-png"));
    assert.equal(notPng.ok, false);
    if (!notPng.ok) assert.equal(notPng.code, "invalid_png");
    const tooBig = Buffer.alloc(CHARGE_HEAD_MAX_BYTES + 1, 0x89);
    tooBig[1] = 0x50;
    tooBig[2] = 0x4e;
    tooBig[3] = 0x47;
    const oversized = await acceptApprovedChargeUpload({ role: "admin" }, "head_front.png", tooBig);
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.status, 413);
  });
});

describe("charge head Blob read", () => {
  it("reads packs/charge-approved/head_front.png from Blob before disk or fallback", async () => {
    const blobPng = tinyPng([9, 8, 7, 255]);
    const reads: string[] = [];
    process.env.BLOB_READ_WRITE_TOKEN = "test-token";
    chargeBlobStore.read = async (key) => {
      reads.push(key);
      return key === chargeBlobKey("head_front.png") ? blobPng : null;
    };
    const head = await chargeHeadPng("head_front.png");
    assert.ok(head);
    assert.deepEqual(reads, ["packs/charge-approved/head_front.png"]);
    const decoded = decodePngRgba(head.png);
    assert.ok(decoded);
    assert.equal(decoded.data[0], 9);
    assert.equal(decoded.data[1], 8);
    assert.equal(decoded.data[2], 7);
    const discovered = await discoverApprovedHeads();
    assert.ok(discovered);
    const shown = presentPairMember(chargeCharacter(), discovered, null);
    assert.equal(facePreview(shown, chargeCharacterRig(shown, discovered, null).views.front).kind, "stage");
  });

  it("writes an admin upload to Blob and drops the cached fallback", async () => {
    const writes: { key: string; bytes: Buffer }[] = [];
    process.env.BLOB_READ_WRITE_TOKEN = "test-token";
    chargeBlobStore.read = async () => null;
    chargeBlobStore.write = async (key, bytes) => {
      writes.push({ key, bytes });
    };
    const fallback = await chargeHeadPng("head_front.png");
    assert.ok(fallback);
    const uploaded = tinyPng([1, 2, 3, 255]);
    const saved = await acceptApprovedChargeUpload({ role: "super_admin" }, "head_front.png", uploaded);
    assert.equal(saved.ok, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.key, "packs/charge-approved/head_front.png");
    assert.equal(writes[0]?.bytes.equals(uploaded), true);
    chargeBlobStore.read = async (key) => (key === "packs/charge-approved/head_front.png" ? uploaded : null);
    const next = await chargeHeadPng("head_front.png");
    assert.ok(next);
    const decoded = decodePngRgba(next.png);
    assert.equal(decoded?.data[0], 1);
  });
});
