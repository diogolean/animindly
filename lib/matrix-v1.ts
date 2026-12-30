/**
 * Reader for animind.matrix.v1 records written by the core.
 * This file does not score a pack and does not invent a missing measurement.
 */

export const MATRIX_V1 = "animind.matrix.v1" as const;
export const MATRIX_V1_VERSION = 1;

export const RIG_VIEWS = ["front", "three_quarter_left", "three_quarter_right", "profile"] as const;
export type RigViewId = (typeof RIG_VIEWS)[number];

export const RIG_VISEMES = ["X", "A", "B", "C", "D", "E", "F", "G", "H"] as const;
export type RigViseme = (typeof RIG_VISEMES)[number];

export const RIG_EXPRESSIONS = [
  "neutral",
  "happy",
  "smug_smile",
  "ironic",
  "angry",
  "stressed_grimace",
  "sad",
  "surprised",
  "thoughtful",
] as const;
export type RigExpression = (typeof RIG_EXPRESSIONS)[number];

export const RIG_BROWS = ["neutral", "raised_max", "frown"] as const;
export type RigBrow = (typeof RIG_BROWS)[number];

export const RIG_GAZE = ["center", "left", "right", "up", "down"] as const;
export type RigGaze = (typeof RIG_GAZE)[number];

export const RIG_LIDS = ["open", "half", "closed"] as const;
export type RigLids = (typeof RIG_LIDS)[number];

/** Contract brow poses. raise is a share of F; inner_drop is degrees. */
export const BROW_POSES: Record<RigBrow, { raise: number; innerDrop: number }> = {
  neutral: { raise: 0, innerDrop: 0 },
  raised_max: { raise: 0.08, innerDrop: -1 },
  frown: { raise: -0.02, innerDrop: 13 },
};

export const EXPRESSION_RECIPES: Record<
  RigExpression,
  { mouth: string; lid: number; gaze: [number, number]; left: { raise: number; innerDrop: number }; right: { raise: number; innerDrop: number } }
> = {
  neutral: { mouth: "neutral", lid: 0, gaze: [0, 0], left: { raise: 0, innerDrop: 0 }, right: { raise: 0, innerDrop: 0 } },
  happy: { mouth: "happy", lid: 0, gaze: [0, -0.4], left: { raise: 0.035, innerDrop: -3 }, right: { raise: 0.035, innerDrop: -3 } },
  smug_smile: { mouth: "smug_smile", lid: 0, gaze: [0, 0], left: { raise: 0.015, innerDrop: -2 }, right: { raise: 0.015, innerDrop: -2 } },
  ironic: { mouth: "ironic", lid: 0.32, gaze: [0.45, -0.2], left: { raise: 0.05, innerDrop: -4 }, right: { raise: -0.01, innerDrop: 5 } },
  angry: { mouth: "angry", lid: 0.4, gaze: [0.25, 0.45], left: { raise: -0.02, innerDrop: 13 }, right: { raise: -0.02, innerDrop: 13 } },
  stressed_grimace: { mouth: "stressed_grimace", lid: 0, gaze: [0, 0], left: { raise: 0.01, innerDrop: -7 }, right: { raise: 0.01, innerDrop: -7 } },
  sad: { mouth: "sad", lid: 0.22, gaze: [0, 0.8], left: { raise: 0.005, innerDrop: -12 }, right: { raise: 0.005, innerDrop: -12 } },
  surprised: { mouth: "surprised", lid: 0, gaze: [0, -0.4], left: { raise: 0.07, innerDrop: -1 }, right: { raise: 0.07, innerDrop: -1 } },
  thoughtful: { mouth: "thoughtful", lid: 0.18, gaze: [-0.25, -0.35], left: { raise: 0.04, innerDrop: -4 }, right: { raise: 0.005, innerDrop: 3 } },
};

export const SPEAK_SEQUENCE: readonly RigViseme[] = ["X", "A", "B", "C", "D", "E", "F", "G", "H", "A", "E", "X"];

export interface MatrixViewRecord {
  packView: string;
  eyeLine: number | null;
  chin: number | null;
  face: number | null;
  mouth: [number, number] | null;
  eyes: [number, number, number, number][];
  mouthScale: number;
  mouthOffset: [number, number];
}

export interface MatrixRecord {
  schema: typeof MATRIX_V1;
  version: typeof MATRIX_V1_VERSION;
  name: string;
  eyesTrack: boolean;
  ready: boolean;
  failedGates: string[];
  views: Partial<Record<RigViewId, MatrixViewRecord>>;
}

export interface RigLayer {
  name: string;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export interface RigView {
  canvas: { w: number; h: number };
  layers: RigLayer[];
  visemes: Partial<Record<string, RigLayer>>;
  expressions: Partial<Record<string, RigLayer>>;
  eyeRig: { maxShift: [number, number] } | null;
}

export type CellStatus = "present" | "missing";

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const x = finite(value[0]);
  const y = finite(value[1]);
  return x === null || y === null ? null : [x, y];
}

function eyeBox(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const nums = value.slice(0, 4).map(finite);
  if (nums.some((item) => item === null)) return null;
  return nums as [number, number, number, number];
}

/** Why a document is not animind.matrix.v1. Empty when the required fields are present. */
export function matrixProblems(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["not an object"];
  const record = value as Record<string, unknown>;
  const found: string[] = [];
  if (record.schema !== MATRIX_V1 || record.version !== MATRIX_V1_VERSION) found.push("schema is not animind.matrix.v1 version 1");
  if (typeof record.eyesTrack !== "boolean") found.push("eyesTrack is not a boolean");
  if (!record.views || typeof record.views !== "object" || Array.isArray(record.views)) return [...found, "views is not an object"];
  return found;
}

const VIEW_ALIAS: Record<string, RigViewId> = {
  front: "front",
  left: "three_quarter_left",
  three_quarter_left: "three_quarter_left",
  right: "three_quarter_right",
  three_quarter_right: "three_quarter_right",
  profile: "profile",
};

/** Contract id: lowercase letters, digits, and underscore. Any such id can name a matrix record. */
export function isMatrixId(id: string): boolean {
  return /^[a-z][a-z0-9_]{0,62}$/.test(id);
}

export function readMatrixRecord(value: unknown): MatrixRecord | null {
  if (matrixProblems(value).length) return null;
  const record = value as Record<string, unknown>;
  const views: MatrixRecord["views"] = {};
  for (const [name, raw] of Object.entries(record.views as Record<string, unknown>)) {
    const viewId = VIEW_ALIAS[name];
    if (!viewId || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const view = raw as Record<string, unknown>;
    const eyes = Array.isArray(view.eyes) ? view.eyes.map(eyeBox).filter((box): box is [number, number, number, number] => box !== null) : [];
    views[viewId] = {
      packView: typeof view.packView === "string" ? view.packView : name,
      eyeLine: finite(view.eyeLine),
      chin: finite(view.chin),
      face: finite(view.face),
      mouth: pair(view.mouth),
      eyes,
      mouthScale: finite(view.mouthScale) ?? 1,
      mouthOffset: pair(view.mouthOffset) ?? [0, 0],
    };
  }
  return {
    schema: MATRIX_V1,
    version: MATRIX_V1_VERSION,
    name: typeof record.name === "string" ? record.name : "",
    eyesTrack: record.eyesTrack === true,
    ready: record.ready === true,
    failedGates: Array.isArray(record.failedGates) ? record.failedGates.filter((item): item is string => typeof item === "string") : [],
    views,
  };
}

export function layerNamed(view: RigView | null, name: string): RigLayer | undefined {
  return view?.layers.find((layer) => layer.name === name);
}

export function mouthStatus(view: RigView | null, id: string): CellStatus {
  if (!view) return "missing";
  if (id === "smile") return view.visemes.smile || layerNamed(view, "smile") || layerNamed(view, "mouth_smile") ? "present" : "missing";
  if ((RIG_VISEMES as readonly string[]).includes(id)) return view.visemes[id] ? "present" : "missing";
  return view.expressions[id] ? "present" : "missing";
}

export function eyeStatus(view: RigView | null, eyesTrack: boolean, id: "open" | "half" | "closed" | "gaze"): CellStatus {
  if (!view) return "missing";
  if (id === "half") return layerNamed(view, "eyes_half") ? "present" : "missing";
  if (id === "closed") return layerNamed(view, "eyes_closed") ? "present" : "missing";
  if (id === "gaze") {
    if (!eyesTrack) return "missing";
    const separable = Boolean(layerNamed(view, "iris") && layerNamed(view, "eye_socket") && (layerNamed(view, "eye_white") || layerNamed(view, "eyes")));
    return separable ? "present" : "missing";
  }
  if (layerNamed(view, "eyes")) return "present";
  return layerNamed(view, "eye_white") && layerNamed(view, "iris") ? "present" : "missing";
}

/** Raised and frown are contract poses. They need separate brow sprites, not a painted brow. */
export function browStatus(view: RigView | null, id: RigBrow): CellStatus {
  if (!view) return "missing";
  const posed = Boolean(layerNamed(view, "brow_left") && layerNamed(view, "brow_right"));
  if (id === "neutral") return posed || layerNamed(view, "brows") ? "present" : "missing";
  return posed ? "present" : "missing";
}

export interface StandardRigPayload {
  id: string;
  name: string;
  source: string;
  art: "pack" | "missing";
  matrix: MatrixRecord;
  views: Record<RigViewId, RigView | null>;
}

export function lidsForOpening(opening: number): RigLids {
  if (opening <= 0.15) return "closed";
  if (opening < 0.7) return "half";
  return "open";
}
