import type { Role } from "./accounts/types";
import type { Scenario } from "./contract";
import { placeForPersona, placeForPrompt } from "./eras";

const SCENES = new Set<Scenario>(["studio", "classroom", "arena", "space", "agora"]);

export interface StageScene {
  scenario: Scenario;
  source: "fixture" | "core";
  /** A fixture plate. The stage says so. A generated plate is the only false value. */
  preview: boolean;
  imageUrl: string | null;
}

export function fixtureScene(names: readonly string[], theme: string): StageScene {
  const era = names.map((name) => placeForPersona(name)).find((place): place is Scenario => Boolean(place));
  const asked = theme.trim() ? placeForPrompt(theme) : null;
  const scenario = (asked && asked !== "studio" ? asked : null) ?? era ?? asked ?? "studio";
  return { scenario, source: "fixture", preview: true, imageUrl: null };
}

/**
 * Gemini scenery is a core call. Everyone else, and every closed gate, stays on the fixture.
 * The browser never receives a key and never chooses the provider.
 */
export function stageSceneryGate(input: {
  role: Role | "anonymous";
  generationOn: boolean;
  mode: "core" | "mock" | "off";
  ledgerReady: boolean;
  pricePublished: boolean;
}): "fixture" | "core" {
  if (input.role !== "admin" && input.role !== "super_admin") return "fixture";
  if (!input.generationOn || input.mode !== "core" || !input.ledgerReady || !input.pricePublished) return "fixture";
  return "core";
}

const FILE_URL = /^\/api\/files\/[A-Za-z0-9_./-]+\.png$/;

/** Keep a generated plate only when the core marked it as one and the file is same-origin. */
export function presentStageScene(value: unknown, fallback: StageScene): StageScene {
  if (!value || typeof value !== "object") return fallback;
  const body = value as { scenario?: unknown; source?: unknown; preview?: unknown; imageUrl?: unknown; live?: unknown };
  if (typeof body.scenario !== "string" || !SCENES.has(body.scenario as Scenario)) return fallback;
  const scenario = body.scenario as Scenario;
  if (body.preview !== false || body.source !== "core" || body.live === true) {
    return { scenario, source: "fixture", preview: true, imageUrl: null };
  }
  const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl : "";
  if (!FILE_URL.test(imageUrl)) return { scenario, source: "fixture", preview: true, imageUrl: null };
  return { scenario, source: "core", preview: false, imageUrl };
}
