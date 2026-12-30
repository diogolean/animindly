import type { CharacterView, Layer } from "./contract";
import type { LibraryCharacter } from "./accounts/types";

const ASSET_PREFIX = "/api/library/assets/";
const MIRROR_PREFIX = "/api/library/mirror/";

/** Mirror URL for a stored library asset. Other URLs cannot be flipped here. */
export function mirrorAssetUrl(url: string): string | null {
  const path = url.split("?")[0] ?? "";
  if (!path.startsWith(ASSET_PREFIX)) return null;
  const key = path.slice(ASSET_PREFIX.length);
  return key ? `${MIRROR_PREFIX}${key}` : null;
}

export function leftViewUrl(views: LibraryCharacter["views"]): string | undefined {
  return views.three_quarter_left ?? views.three_quarter;
}

/**
 * A profile view without a right view is incomplete.
 * The right view may be the mirror of the left. With neither, the character stays out of the catalog.
 */
export function withRightFallback(character: LibraryCharacter): LibraryCharacter {
  if (character.views.three_quarter_right) return character;
  const left = leftViewUrl(character.views);
  const mirrored = left ? mirrorAssetUrl(left) : null;
  if (!mirrored) return character;
  return { ...character, views: { ...character.views, three_quarter_right: mirrored } };
}

export function catalogVisible(character: LibraryCharacter): boolean {
  if (!character.views.profile) return true;
  return Boolean(character.views.three_quarter_right);
}

function mirrorLayer(layer: Layer, canvasW: number): Layer | null {
  const url = mirrorAssetUrl(layer.url);
  if (!url) return null;
  return { ...layer, url, x: canvasW - layer.x - layer.w };
}

/** Right rig built from the left view. Null when a layer URL cannot be mirrored. */
export function mirrorView(view: CharacterView): CharacterView | null {
  const canvasW = view.canvas.w;
  const layers: Layer[] = [];
  for (const layer of view.layers) {
    const mirrored = mirrorLayer(layer, canvasW);
    if (!mirrored) return null;
    layers.push(mirrored);
  }
  if (!layers.length) return null;
  const visemes: CharacterView["visemes"] = {};
  for (const [name, layer] of Object.entries(view.visemes)) {
    if (!layer) continue;
    const mirrored = mirrorLayer(layer, canvasW);
    if (!mirrored) return null;
    visemes[name as keyof CharacterView["visemes"]] = mirrored;
  }
  const expressions: Record<string, Layer> = {};
  for (const [name, layer] of Object.entries(view.expressions ?? {})) {
    const mirrored = mirrorLayer(layer, canvasW);
    if (!mirrored) return null;
    expressions[name] = mirrored;
  }
  const eyeRig = view.eyeRig
    ? {
        maxShift: view.eyeRig.maxShift,
        irises: view.eyeRig.irises.map(([x, y, radius]) => [canvasW - x, y, radius] as [number, number, number]),
      }
    : undefined;
  return {
    canvas: view.canvas,
    layers,
    visemes,
    ...(view.mouthVariations ? { mouthVariations: view.mouthVariations } : {}),
    ...(Object.keys(expressions).length ? { expressions } : {}),
    ...(eyeRig ? { eyeRig } : {}),
  };
}
