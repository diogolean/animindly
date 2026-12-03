import type { Character, CharacterView, ViewName, Viseme } from "./contract";
import { VISEMES } from "./contract";
import type { GazeDirection } from "./eye-rig";
import { FACE_TEMPLATE } from "./stage-frame";

export type StageSide = "left" | "right";

/** Shared face box. Both puppets are drawn at this aspect so the eye line matches. */
export const STAGE_ASPECT = FACE_TEMPLATE.aspect;

export const STAGE_EYE_LINE = FACE_TEMPLATE.eyeLine;

export function stageSide(index: number, count: number): StageSide {
  if (count <= 1) return "left";
  const leftCount = Math.ceil(count / 2);
  return index < leftCount ? "left" : "right";
}

/** Pupils look across the stage, at the other side. */
export function opponentGaze(side: StageSide): GazeDirection {
  return side === "left" ? "right" : "left";
}

export function viewHasArt(view: CharacterView | undefined): boolean {
  if (!view) return false;
  return view.layers.some((layer) => layer.name !== "scenery" && layer.w > 0 && layer.h > 0 && layer.url.trim().length > 0);
}

/**
 * Left side uses the 3/4 that faces right. Right side uses the 3/4 that faces left.
 * A missing 3/4 stays on the front view. An empty view is not invented.
 */
export function inwardView(rig: Character, side: StageSide): { view: ViewName; facing: "three-quarter" | "front" | "missing" } {
  const preferred: ViewName = side === "left" ? "right" : "left";
  if (viewHasArt(rig.views[preferred])) return { view: preferred, facing: "three-quarter" };
  if (viewHasArt(rig.views.front)) return { view: "front", facing: "front" };
  return { view: preferred, facing: "missing" };
}

/** Open mouth shapes this view already has, in sheet order. Rest is not a speech shape. */
export function speakingViseme(view: CharacterView, step: number): Viseme {
  const open = VISEMES.filter((name) => name !== "X" && view.visemes[name]);
  if (open.length === 0) return "X";
  const index = ((Math.floor(step) % open.length) + open.length) % open.length;
  return open[index] ?? "X";
}

/** A short blink on a shared clock. Gaze stays with the caller. */
export function blinkLids(seconds: number): "open" | "closed" {
  const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return time % 3.6 > 3.42 ? "closed" : "open";
}

/** Wikiquote page title, so a URL ref still names the sheet (`personas/<nome>.yaml`). */
function wikiPersona(ref: string): string | null {
  let url: URL;
  try {
    url = new URL(ref);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!/(^|\.)wikiquote\.org$/i.test(url.hostname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const wiki = parts.indexOf("wiki");
  const raw = wiki >= 0 ? parts[wiki + 1] : "";
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const name = decoded.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!name || name.length > 80 || /[@\\]/.test(name)) return null;
  return name;
}

export function personaName(character: { name: string; personaSheetRef: string | null }): string {
  const ref = character.personaSheetRef?.trim() ?? "";
  const fromWiki = ref ? wikiPersona(ref) : null;
  if (fromWiki) return fromWiki;
  if (ref && !/^https?:/i.test(ref) && ref.length <= 80 && !/[@\\]/.test(ref)) return ref;
  return character.name.trim().slice(0, 80);
}
