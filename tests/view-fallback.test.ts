import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { puppetToRig } from "../lib/accounts/rig";
import type { LibraryCharacter } from "../lib/accounts/types";
import { catalogVisible, mirrorAssetUrl, withRightFallback } from "../lib/view-fallback";
import { decodePngRgba, encodePngRgba, flipRasterX } from "../lib/png-rgba";

function character(views: LibraryCharacter["views"]): LibraryCharacter {
  return {
    id: "chr_views",
    ownerId: "usr_test",
    name: "Profile only",
    personaSheetRef: null,
    views,
    puppetUrl: "/api/library/assets/characters/chr_views/puppet.json",
    layers: [],
    emotionSheetUrl: null,
    status: "ready",
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

describe("right view fallback", () => {
  it("hides a profile-only character and mirrors the left view when that view exists", () => {
    const profileOnly = character({ profile: "/api/library/assets/characters/chr_views/views/profile.png" });
    assert.equal(catalogVisible(withRightFallback(profileOnly)), false);

    const left = "/api/library/assets/characters/chr_views/views/three-quarter.png";
    const withLeft = withRightFallback(character({ profile: profileOnly.views.profile, three_quarter_left: left }));
    assert.equal(withLeft.views.three_quarter_right, mirrorAssetUrl(left));
    assert.equal(catalogVisible(withLeft), true);
  });

  it("builds the right rig as the mirror of the left rig", () => {
    const leftUrl = "/api/library/assets/characters/chr_views/layers/three-quarter/head.png";
    const rig = puppetToRig(character({}), {
      views: {
        front: { canvas: { w: 100, h: 100 }, layers: [{ name: "head", url: leftUrl, x: 10, y: 10, w: 20, h: 20, z: 1 }], visemes: {} },
        "three-quarter": { canvas: { w: 100, h: 100 }, layers: [{ name: "head", url: leftUrl, x: 10, y: 10, w: 20, h: 20, z: 1 }], visemes: {} },
      },
    });
    assert.equal(rig.views.right.layers[0]?.x, 70);
    assert.equal(rig.views.right.layers[0]?.url, mirrorAssetUrl(leftUrl));
  });

  it("flips PNG pixels across the vertical axis", () => {
    const png = encodePngRgba({
      width: 2,
      height: 1,
      data: Uint8ClampedArray.from([255, 0, 0, 255, 0, 0, 255, 255]),
    });
    const flipped = flipRasterX(decodePngRgba(png)!);
    assert.deepEqual([...flipped.data], [0, 0, 255, 255, 255, 0, 0, 255]);
  });
});
