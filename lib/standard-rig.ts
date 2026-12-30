import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isMatrixId, readMatrixRecord, RIG_VIEWS, type MatrixRecord, type RigLayer, type RigView, type RigViewId, type StandardRigPayload } from "./matrix-v1";

export type StandardRig = StandardRigPayload;

interface DiskView {
  dir: string;
  view: RigView;
}

const FILE = /^[A-Za-z0-9._/-]+$/;

/** Folder names already used by the approved packs. Any other id is looked up by the id itself. */
const FOLDER_ALIAS: Record<string, string[]> = {
  albert_einstein: ["albert_einstein", "einstein-realista"],
  isaac_newton: ["isaac_newton", "isaac-newton"],
  einstein_charge: ["einstein_charge", "einstein-charge"],
};

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function asLayer(value: unknown, urlFor: (file: string) => string | null): RigLayer | null {
  if (!value || typeof value !== "object") return null;
  const layer = value as Record<string, unknown>;
  if (typeof layer.name !== "string" || typeof layer.url !== "string") return null;
  const num = (key: string) => (typeof layer[key] === "number" && Number.isFinite(layer[key]) ? (layer[key] as number) : null);
  const x = num("x");
  const y = num("y");
  const w = num("w");
  const h = num("h");
  const z = num("z");
  if (x === null || y === null || w === null || h === null || z === null) return null;
  const url = urlFor(layer.url);
  if (!url) return null;
  return { name: layer.name, url, x, y, w, h, z };
}

function layerMap(value: unknown, urlFor: (file: string) => string | null): Record<string, RigLayer> {
  const found: Record<string, RigLayer> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return found;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const layer = asLayer(raw, urlFor);
    if (layer) found[key] = layer;
  }
  return found;
}

function eyeRigOf(value: unknown): RigView["eyeRig"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const shift = (value as { maxShift?: unknown }).maxShift;
  if (!Array.isArray(shift) || shift.length < 2) return null;
  const x = typeof shift[0] === "number" ? shift[0] : null;
  const y = typeof shift[1] === "number" ? shift[1] : null;
  return x === null || y === null ? null : { maxShift: [x, y] };
}

function present(dir: string | undefined): dir is string {
  return Boolean(dir && existsSync(/* turbopackIgnore: true */ dir));
}

function puppetsRoots(): string[] {
  const roots = [
    process.env.ANIMIND_PUPPETS_DIR,
    process.env.HANDOFF_DIR,
    "/tmp/newton-pack/assets/puppets",
    "/tmp/einstein-p26/assets/puppets",
    "/tmp/matrix-out",
    path.join(/* turbopackIgnore: true */ process.cwd(), "public/rig-preview"),
    path.join(/* turbopackIgnore: true */ process.cwd(), "private/characters"),
  ];
  return roots.filter(present);
}

function foldersFor(id: string): string[] {
  return FOLDER_ALIAS[id] ?? [id, id.replaceAll("_", "-")];
}

function coreView(dir: string, packId: string, view: RigViewId): DiskView | null {
  const file = path.join(dir, "view.json");
  const doc = readJson(file);
  if (!doc || typeof doc !== "object") return null;
  const record = doc as Record<string, unknown>;
  const canvas = record.canvas && typeof record.canvas === "object" ? (record.canvas as { w?: unknown; h?: unknown }) : {};
  const urlFor = (name: string) => {
    if (!FILE.test(name) || name.includes("..")) return null;
    const disk = path.join(dir, name);
    if (!existsSync(disk)) return null;
    return `/api/rig/standard/${packId}/file/${view}/${name}`;
  };
  const layers = Array.isArray(record.layers) ? record.layers.map((layer) => asLayer(layer, urlFor)).filter((layer): layer is RigLayer => layer !== null) : [];
  if (!layers.some((layer) => layer.name === "head")) return null;
  return {
    dir,
    view: {
      canvas: { w: typeof canvas.w === "number" ? canvas.w : 1080, h: typeof canvas.h === "number" ? canvas.h : 1920 },
      layers,
      visemes: layerMap(record.visemes, urlFor),
      expressions: layerMap(record.expressions, urlFor),
      eyeRig: eyeRigOf(record.eyeRig),
    },
  };
}

function appView(packDir: string, packId: string, view: RigViewId, spec: unknown, folder: string): DiskView | null {
  if (!spec || typeof spec !== "object") return null;
  const record = spec as Record<string, unknown>;
  const base = typeof record.base === "string" && record.base ? record.base : `layers/${folder}/`;
  const dir = path.join(packDir, base);
  const canvas = record.canvas && typeof record.canvas === "object" ? (record.canvas as { w?: unknown; h?: unknown }) : {};
  const urlFor = (name: string) => {
    if (!FILE.test(name) || name.includes("..")) return null;
    const disk = path.join(dir, name);
    if (!existsSync(disk)) return null;
    return `/api/rig/standard/${packId}/file/${view}/${name}`;
  };
  const layers = Array.isArray(record.layers) ? record.layers.map((layer) => asLayer(layer, urlFor)).filter((layer): layer is RigLayer => layer !== null) : [];
  if (!layers.some((layer) => layer.name === "head")) return null;
  return {
    dir,
    view: {
      canvas: { w: typeof canvas.w === "number" ? canvas.w : 1080, h: typeof canvas.h === "number" ? canvas.h : 1920 },
      layers,
      visemes: layerMap(record.visemes, urlFor),
      expressions: layerMap(record.expressions, urlFor),
      eyeRig: eyeRigOf(record.eyeRig),
    },
  };
}

const APP_VIEW: Record<RigViewId, string[]> = {
  front: ["front"],
  three_quarter_left: ["three-quarter", "three-quarter-left", "left"],
  three_quarter_right: ["three-quarter-right", "right"],
  profile: ["profile"],
};

function loadCoreFamily(root: string, id: string): { source: string; views: Partial<Record<RigViewId, DiskView>> } | null {
  const folder = path.join(root, id);
  if (!existsSync(path.join(folder, "views"))) return null;
  const views: Partial<Record<RigViewId, DiskView>> = {};
  const own: Record<RigViewId, string> = { front: "front", three_quarter_left: "left", three_quarter_right: "right", profile: "profile" };
  for (const view of RIG_VIEWS) {
    const loaded = coreView(path.join(folder, "views", own[view]), id, view);
    if (loaded) views[view] = loaded;
  }
  const front = coreView(path.join(root, `${id}_front`, "views", "front"), id, "front");
  if (front) views.front = front;
  const profile = coreView(path.join(root, `${id}_profile`, "views", "left"), id, "profile")
    ?? coreView(path.join(root, `${id}_profile`, "views", "profile"), id, "profile");
  if (profile) views.profile = profile;
  return Object.keys(views).length ? { source: folder, views } : null;
}

function loadAppPack(dir: string, id: string): { source: string; views: Partial<Record<RigViewId, DiskView>> } | null {
  const doc = readJson(path.join(dir, "puppet.json"));
  if (!doc || typeof doc !== "object") return null;
  const viewsDoc = (doc as { views?: unknown }).views;
  if (!viewsDoc || typeof viewsDoc !== "object") return null;
  const views: Partial<Record<RigViewId, DiskView>> = {};
  for (const view of RIG_VIEWS) {
    for (const key of APP_VIEW[view]) {
      const loaded = appView(dir, id, view, (viewsDoc as Record<string, unknown>)[key], key);
      if (loaded) {
        views[view] = loaded;
        break;
      }
    }
  }
  return Object.keys(views).length ? { source: dir, views } : null;
}

function locate(id: string): { source: string; views: Partial<Record<RigViewId, DiskView>> } | null {
  for (const root of puppetsRoots()) {
    for (const name of foldersFor(id)) {
      const core = loadCoreFamily(root, name);
      if (core) return core;
    }
  }
  if (id === "einstein_charge" && existsSync("/tmp/matrix-out/einstein_charge/views/front/view.json")) {
    const rebuilt = loadCoreFamily("/tmp/matrix-out", "einstein_charge");
    if (rebuilt) return rebuilt;
  }
  for (const root of puppetsRoots()) {
    for (const name of foldersFor(id)) {
      const loaded = loadAppPack(path.join(root, name), id);
      if (loaded) return loaded;
    }
  }
  return null;
}

const diskViews = new Map<string, string>();

function remember(id: string, views: Partial<Record<RigViewId, DiskView>>) {
  for (const view of RIG_VIEWS) {
    const found = views[view];
    if (found) diskViews.set(`${id}:${view}`, found.dir);
  }
}

function matrixDirs(): string[] {
  return [path.join(process.cwd(), "private/matrix"), ...puppetsRoots()];
}

export function readStandardMatrix(id: string): MatrixRecord | null {
  if (!isMatrixId(id)) return null;
  const direct = readMatrixRecord(readJson(path.join(process.cwd(), "private/matrix", `${id}.json`)));
  if (direct) return direct;
  for (const root of puppetsRoots()) {
    for (const name of foldersFor(id)) {
      const nested = readMatrixRecord(readJson(path.join(root, name, "matrix.json")));
      if (nested) return nested;
    }
  }
  return null;
}

export function listMatrixIds(): string[] {
  const ids = new Set<string>();
  const matrixDir = path.join(/* turbopackIgnore: true */ process.cwd(), "private/matrix");
  if (existsSync(/* turbopackIgnore: true */ matrixDir)) {
    for (const name of readdirSync(matrixDir)) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -5);
      if (isMatrixId(id) && readStandardMatrix(id)) ids.add(id);
    }
  }
  for (const root of matrixDirs()) {
    if (!existsSync(/* turbopackIgnore: true */ root)) continue;
    for (const name of readdirSync(root)) {
      const id = name.replaceAll("-", "_");
      if (!isMatrixId(id) || ids.has(id)) continue;
      if (readMatrixRecord(readJson(path.join(root, name, "matrix.json")))) ids.add(id);
    }
  }
  return [...ids].sort();
}

export function loadStandardRig(id: string): StandardRig | null {
  const matrix = readStandardMatrix(id);
  if (!matrix) return null;
  const located = locate(id);
  const views = { front: null, three_quarter_left: null, three_quarter_right: null, profile: null } as Record<RigViewId, RigView | null>;
  if (located) {
    remember(id, located.views);
    for (const view of RIG_VIEWS) views[view] = located.views[view]?.view ?? null;
  }
  return {
    id,
    name: matrix.name || id,
    source: located?.source ?? "matrix-only",
    art: located ? "pack" : "missing",
    matrix,
    views,
  };
}

export function standardRigFile(id: string, view: string, file: string): string | null {
  if (!isMatrixId(id) || !RIG_VIEWS.includes(view as RigViewId) || !FILE.test(file) || file.includes("..")) return null;
  if (!diskViews.has(`${id}:${view}`)) loadStandardRig(id);
  const dir = diskViews.get(`${id}:${view}`);
  if (!dir) return null;
  const disk = path.resolve(dir, file);
  if (!disk.startsWith(path.resolve(dir) + path.sep)) return null;
  return existsSync(disk) ? disk : null;
}

export function listStandardRigs(): StandardRig[] {
  return listMatrixIds().map((id) => loadStandardRig(id)).filter((rig): rig is StandardRig => rig !== null);
}
