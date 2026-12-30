/**
 * Presentation adapter for the character matrix.
 * The canonical contract is `animind.matrix.v1`, owned by the core.
 * This module draws stored parts for the page. It is not the standard
 * and it does not check conformance. Parity waits for a published fixture.
 */
import { puppetCharacterViews } from "./accounts/rig";
import type { LibraryStatus } from "./accounts/types";
import type { Character, CharacterView, Layer, Viseme } from "./contract";
import { EXPRESSION_ORDER } from "./emotion-map";
import type { GazeDirection } from "./eye-rig";
import { separableGaze } from "./eye-rig";

export const MATRIX_CONTRACT = "animind.matrix.v1" as const;
export const MATRIX_PARITY = "waiting-for-fixture" as const;

export const MATRIX_VIEWS = ["front", "three_quarter_left", "three_quarter_right", "profile"] as const;
export type MatrixViewId = (typeof MATRIX_VIEWS)[number];

export const MATRIX_MOUTHS = ["X", "A", "B", "C", "D", "E", "F", "G", "H", "smile"] as const;
export type MatrixMouthId = (typeof MATRIX_MOUTHS)[number];

export const MATRIX_EYES = ["open", "half", "closed", "gaze_left", "gaze_right", "gaze_camera"] as const;
export type MatrixEyeId = (typeof MATRIX_EYES)[number];

export const MATRIX_BROWS = ["neutral", "raised_max", "frown"] as const;
export type MatrixBrowId = (typeof MATRIX_BROWS)[number];

export type MatrixGroup = "mouth" | "eyes" | "brows" | "expression";
export type MatrixCellStatus = "present" | "missing";

export interface MatrixPose {
  emotion: string;
  lids: "open" | "half" | "closed";
  gaze: GazeDirection;
  viseme: Viseme | "smile" | null;
  brow: MatrixBrowId;
}

export interface MatrixColumn {
  id: string;
  group: MatrixGroup;
  label: string;
}

export interface MatrixCell {
  view: MatrixViewId;
  column: string;
  group: MatrixGroup;
  status: MatrixCellStatus;
  pose: MatrixPose | null;
}

export interface MatrixViewRow {
  id: MatrixViewId;
  present: boolean;
  view: CharacterView | null;
  cells: MatrixCell[];
}

export interface MatrixCount {
  present: number;
  missing: number;
  total: number;
}

export interface MatrixGate {
  view: string;
  name: string;
  value: string;
}

export interface CharacterMatrix {
  contract: typeof MATRIX_CONTRACT;
  parity: typeof MATRIX_PARITY;
  characterId: string;
  name: string;
  signOff: LibraryStatus | null;
  columns: MatrixColumn[];
  rows: MatrixViewRow[];
  summary: {
    present: number;
    missing: number;
    total: number;
    byGroup: Record<MatrixGroup, MatrixCount>;
    byView: Record<string, MatrixCount>;
    gates: MatrixGate[];
  };
}

const RAISED_BROW = /brow.*(raised|raise|up|max)|^(raised|brow_raised|brows_raised)$/i;
const FROWN_BROW = /brow.*(frown|angry|down)|^(frown|brow_frown|brows_frown)$/i;

export function matrixColumns(): MatrixColumn[] {
  return [
    ...MATRIX_MOUTHS.map((id) => ({ id: `mouth:${id}`, group: "mouth" as const, label: id })),
    ...MATRIX_EYES.map((id) => ({ id: `eyes:${id}`, group: "eyes" as const, label: id })),
    ...MATRIX_BROWS.map((id) => ({ id: `brows:${id}`, group: "brows" as const, label: id })),
    ...EXPRESSION_ORDER.map((id) => ({ id: `expression:${id}`, group: "expression" as const, label: id })),
  ];
}

function emptyCount(): MatrixCount {
  return { present: 0, missing: 0, total: 0 };
}

function addCount(count: MatrixCount, status: MatrixCellStatus): void {
  count.total += 1;
  if (status === "present") count.present += 1;
  else count.missing += 1;
}

function hasLayer(view: CharacterView, name: string): boolean {
  return view.layers.some((layer) => layer.name === name);
}

/** A torso or body plate is not a head. */
function hasHead(view: CharacterView | null): boolean {
  return Boolean(view?.layers.some((layer) => layer.name === "head"));
}

function viewExists(view: CharacterView | null): boolean {
  return Boolean(view && (view.layers.length > 0 || Object.keys(view.visemes).length > 0 || view.expressions));
}

function layerNamed(view: CharacterView, pattern: RegExp): Layer | undefined {
  return view.layers.find((layer) => pattern.test(layer.name));
}

function restBrows(view: CharacterView): boolean {
  return view.layers.some((layer) => layer.name === "brows" || layer.name === "brow_left" || layer.name === "brow_right");
}

/** An iris alone, or an eye white alone, is not a complete open eye. */
function openEyes(view: CharacterView): boolean {
  if (hasLayer(view, "eyes")) return true;
  return hasLayer(view, "eye_white") && hasLayer(view, "iris");
}

function smileLayer(view: CharacterView): Layer | undefined {
  const visemes = view.visemes as CharacterView["visemes"] & { smile?: Layer };
  return visemes.smile ?? view.layers.find((layer) => layer.name === "smile" || layer.name === "mouth_smile");
}

function restPose(overrides: Partial<MatrixPose> = {}): MatrixPose {
  return { emotion: "rest", lids: "open", gaze: "center", viseme: "X", brow: "neutral", ...overrides };
}

function mouthPresent(view: CharacterView, id: MatrixMouthId): boolean {
  if (id === "smile") return Boolean(smileLayer(view));
  return Boolean(view.visemes[id]);
}

function eyePresent(view: CharacterView, id: MatrixEyeId): boolean {
  if (id === "open") return openEyes(view);
  if (id === "half") return hasLayer(view, "eyes_half");
  if (id === "closed") return hasLayer(view, "eyes_closed");
  return separableGaze(view.layers);
}

function browPresent(view: CharacterView, id: MatrixBrowId): boolean {
  if (id === "neutral") return restBrows(view);
  if (id === "raised_max") return Boolean(layerNamed(view, RAISED_BROW));
  return Boolean(layerNamed(view, FROWN_BROW));
}

function expressionPresent(view: CharacterView, id: string): boolean {
  return Boolean(view.expressions?.[id]);
}

function cellFor(viewId: MatrixViewId, view: CharacterView | null, column: MatrixColumn): MatrixCell {
  const ready = hasHead(view);
  let present = false;
  let pose: MatrixPose | null = null;
  if (ready && view) {
    if (column.group === "mouth") {
      const mouth = column.label as MatrixMouthId;
      present = mouthPresent(view, mouth);
      if (present) {
        pose = mouth === "smile" ? restPose({ viseme: "smile" }) : restPose({ viseme: mouth });
      }
    } else if (column.group === "eyes") {
      const eye = column.label as MatrixEyeId;
      present = eyePresent(view, eye);
      if (present) {
        if (eye === "half") pose = restPose({ lids: "half" });
        else if (eye === "closed") pose = restPose({ lids: "closed" });
        else if (eye === "gaze_left") pose = restPose({ gaze: "left" });
        else if (eye === "gaze_right") pose = restPose({ gaze: "right" });
        else pose = restPose({ gaze: "center" });
      }
    } else if (column.group === "brows") {
      const brow = column.label as MatrixBrowId;
      present = browPresent(view, brow);
      if (present) pose = restPose({ brow });
    } else {
      present = expressionPresent(view, column.label);
      if (present) pose = restPose({ emotion: column.label === "neutral" ? "neutral" : column.label, viseme: null });
    }
  }
  return {
    view: viewId,
    column: column.id,
    group: column.group,
    status: present ? "present" : "missing",
    pose,
  };
}

function gateValue(value: unknown): string | null {
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string" && value.trim()) return value;
  if (Array.isArray(value)) return value.length ? JSON.stringify(value) : null;
  return null;
}

/** QA fields already stored on puppet.json. These are not a conformance result. */
export function storedPuppetGates(puppet: unknown): MatrixGate[] {
  const gates: MatrixGate[] = [];
  if (!puppet || typeof puppet !== "object" || Array.isArray(puppet)) return gates;
  const record = puppet as Record<string, unknown>;
  const qa = record.qa && typeof record.qa === "object" && !Array.isArray(record.qa) ? (record.qa as Record<string, unknown>) : null;
  if (qa) {
    for (const key of ["score", "failed", "costUsd"]) {
      const value = gateValue(qa[key]);
      if (value) gates.push({ view: "pack", name: `qa.${key}`, value });
    }
  }
  const views = record.views && typeof record.views === "object" && !Array.isArray(record.views) ? (record.views as Record<string, unknown>) : {};
  for (const [view, raw] of Object.entries(views)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const mouth = item.mouthQA && typeof item.mouthQA === "object" && !Array.isArray(item.mouthQA) ? (item.mouthQA as Record<string, unknown>) : null;
    if (mouth) {
      for (const key of ["head", "mouths", "mouthless"]) {
        const value = gateValue(mouth[key]);
        if (value) gates.push({ view, name: `mouthQA.${key}`, value });
      }
    }
    if (item.humanEyes) gates.push({ view, name: "humanEyes", value: "present" });
    if (item.eyeRig) gates.push({ view, name: "eyeRig", value: "present" });
    if (item.headPivot) gates.push({ view, name: "headPivot", value: "present" });
  }
  return gates;
}

function profileFromPuppet(puppet: unknown): CharacterView | null {
  return puppetCharacterViews(puppet).profile;
}

/**
 * Draws the same presentation grid for every character from the stored rig.
 * Profile is included when that view exists, whatever the character is named.
 * Human sign-off is the stored library status. Eye QA does not set it.
 */
export function buildCharacterMatrix(input: {
  characterId: string;
  name: string;
  rig: Character | null;
  puppet?: unknown;
  profile?: CharacterView | null;
  status?: LibraryStatus | null;
}): CharacterMatrix {
  const columns = matrixColumns();
  const puppetViews = input.puppet ? puppetCharacterViews(input.puppet) : null;
  const profile = input.profile ?? profileFromPuppet(input.puppet) ?? null;
  const sources: { id: MatrixViewId; view: CharacterView | null }[] = [
    { id: "front", view: input.rig?.views.front ?? puppetViews?.front ?? null },
    { id: "three_quarter_left", view: input.rig?.views.left ?? puppetViews?.left ?? null },
    { id: "three_quarter_right", view: input.rig?.views.right ?? puppetViews?.right ?? null },
  ];
  if (viewExists(profile)) sources.push({ id: "profile", view: profile });

  const rows: MatrixViewRow[] = sources.map((source) => ({
    id: source.id,
    present: hasHead(source.view),
    view: source.view,
    cells: columns.map((column) => cellFor(source.id, source.view, column)),
  }));

  const byGroup = {
    mouth: emptyCount(),
    eyes: emptyCount(),
    brows: emptyCount(),
    expression: emptyCount(),
  };
  const byView: Record<string, MatrixCount> = {};
  let present = 0;
  let missing = 0;
  for (const row of rows) {
    const viewCount = emptyCount();
    for (const cell of row.cells) {
      addCount(byGroup[cell.group], cell.status);
      addCount(viewCount, cell.status);
      if (cell.status === "present") present += 1;
      else missing += 1;
    }
    byView[row.id] = viewCount;
  }

  return {
    contract: MATRIX_CONTRACT,
    parity: MATRIX_PARITY,
    characterId: input.characterId,
    name: input.name,
    signOff: input.status ?? null,
    columns,
    rows,
    summary: {
      present,
      missing,
      total: present + missing,
      byGroup,
      byView,
      gates: storedPuppetGates(input.puppet),
    },
  };
}

export function smileMouth(view: CharacterView): Layer | undefined {
  return smileLayer(view);
}

export function raisedBrowLayer(view: CharacterView): Layer | undefined {
  return layerNamed(view, RAISED_BROW);
}

export function frownBrowLayer(view: CharacterView): Layer | undefined {
  return layerNamed(view, FROWN_BROW);
}
