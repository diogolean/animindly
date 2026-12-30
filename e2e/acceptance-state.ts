import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AcceptanceEpisodeRecord } from "./acceptance-jobs";

export const CREATE_PROJECT = "desktop";
export const AVATAR_TIMEOUT_MS = 6 * 60_000;
export const EPISODE_TIMEOUT_MS = 6 * 60_000;
export const AVATAR_POLL_KEY = "animindly-avatar-poll";

const STATE_PATH = path.join(process.cwd(), "test-results", "prod-acceptance", "acceptance-run.json");

export type AcceptanceRunState = {
  characterRequestId?: string;
  characterName?: string;
  monologueVideoUrl?: string;
  dialogueVideoUrl?: string;
  einsteinVideoUrl?: string;
  episodes?: AcceptanceEpisodeRecord[];
};

export function isCreateProject(projectName: string): boolean {
  return projectName === CREATE_PROJECT;
}

export async function clearAcceptanceRunState(): Promise<void> {
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  await writeFile(STATE_PATH, "{}\n", "utf8");
}

export async function readAcceptanceRunState(): Promise<AcceptanceRunState> {
  try {
    const raw = await readFile(STATE_PATH, "utf8");
    const parsed = JSON.parse(raw) as AcceptanceRunState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function writeAcceptanceRunState(patch: AcceptanceRunState): Promise<AcceptanceRunState> {
  const current = await readAcceptanceRunState();
  const next = { ...current, ...patch };
  if (patch.episodes) {
    const merged = [...(current.episodes ?? [])];
    for (const episode of patch.episodes) {
      const index = merged.findIndex((item) => item.kind === episode.kind);
      if (index >= 0) merged[index] = episode;
      else merged.push(episode);
    }
    next.episodes = merged;
  }
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  await writeFile(STATE_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}

export async function readAcceptanceEpisodes(): Promise<AcceptanceEpisodeRecord[]> {
  return (await readAcceptanceRunState()).episodes ?? [];
}
