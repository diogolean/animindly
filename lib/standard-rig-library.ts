import "server-only";
import { keyFromAssetUrl, readObject } from "@/lib/accounts/object-store";
import { puppetCharacterViews } from "@/lib/accounts/rig";
import { charactersFor } from "@/lib/accounts/store";
import type { LibraryCharacter, PublicUser } from "@/lib/accounts/types";
import type { CharacterView } from "@/lib/contract";
import { RIG_VIEWS, type RigLayer, type RigView, type RigViewId, type StandardRigPayload } from "@/lib/matrix-v1";

const LIBRARY_ALIAS: Record<string, string[]> = {
  albert_einstein: ["albert_einstein", "einstein_realista", "albert_einstein_realista"],
  isaac_newton: ["isaac_newton"],
  einstein_charge: ["einstein_charge"],
};

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function matches(character: LibraryCharacter, id: string, puppetId: string | null): boolean {
  if (puppetId === id) return true;
  const name = slug(character.name);
  if (name === id) return true;
  if ((LIBRARY_ALIAS[id] ?? []).includes(name)) return true;
  return id === "einstein_charge" && name.includes("einstein") && /charge|caricatura/.test(name);
}

function asRigLayer(layer: CharacterView["layers"][number]): RigLayer {
  return { name: layer.name, url: layer.url, x: layer.x, y: layer.y, w: layer.w, h: layer.h, z: layer.z };
}

function asRigView(view: CharacterView | null): RigView | null {
  if (!view?.layers.some((layer) => layer.name === "head")) return null;
  const visemes: RigView["visemes"] = {};
  for (const [key, layer] of Object.entries(view.visemes)) {
    if (layer) visemes[key] = asRigLayer(layer);
  }
  const expressions: RigView["expressions"] = {};
  for (const [key, layer] of Object.entries(view.expressions ?? {})) {
    if (layer) expressions[key] = asRigLayer(layer);
  }
  return {
    canvas: view.canvas,
    layers: view.layers.map(asRigLayer),
    visemes,
    expressions,
    eyeRig: view.eyeRig ? { maxShift: view.eyeRig.maxShift } : null,
  };
}

async function puppetOf(character: LibraryCharacter): Promise<unknown> {
  const key = keyFromAssetUrl(character.puppetUrl);
  if (!key) return null;
  const bytes = await readObject(key);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

/** Fill a matrix record from the signed-in library when the pack folder is not on this host. */
export async function withLibraryArt(rig: StandardRigPayload, actor: PublicUser): Promise<StandardRigPayload> {
  if (rig.art === "pack") return rig;
  const characters = await charactersFor(actor);
  for (const character of characters) {
    const puppet = await puppetOf(character);
    const puppetId = puppet && typeof puppet === "object" && typeof (puppet as { id?: unknown }).id === "string" ? (puppet as { id: string }).id : null;
    if (!matches(character, rig.id, puppetId)) continue;
    const found = puppetCharacterViews(puppet);
    const views = { ...rig.views };
    const mapped: Record<RigViewId, CharacterView | null> = {
      front: found.front,
      three_quarter_left: found.left,
      three_quarter_right: found.right,
      profile: found.profile,
    };
    let any = false;
    for (const view of RIG_VIEWS) {
      const loaded = asRigView(mapped[view]);
      if (loaded) {
        views[view] = loaded;
        any = true;
      }
    }
    if (!any) continue;
    return { ...rig, name: rig.matrix.name || character.name, source: "library", art: "pack", views };
  }
  return rig;
}
