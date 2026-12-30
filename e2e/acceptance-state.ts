import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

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
  const next = { ...(await readAcceptanceRunState()), ...patch };
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  await writeFile(STATE_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}
