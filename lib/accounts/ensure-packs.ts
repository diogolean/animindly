import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { productEnv } from "../product-env";
import { importOwnedCharacter } from "./import-owned";
import { charactersFor } from "./store";
import type { PublicUser } from "./types";

const CHARGE_DIR = path.join(process.cwd(), "private/characters/einstein-charge");
const REALISTA_DIR = path.join(process.cwd(), "private/characters/einstein-realista");
const NEWTON_DIR = path.join(process.cwd(), "private/characters/isaac-newton");

const pending = new Map<string, Promise<void>>();

/**
 * The production library showed one realistic card and no caricature.
 * Restore only missing private packs, without overwriting an existing rig or its videos.
 * Anonymous callers never reach this. A missing pack is skipped, not invented.
 */
export function ensurePrivatePacks(actor: PublicUser): Promise<void> {
  if (actor.role !== "super_admin") return Promise.resolve();
  if (productEnv("SKIP_CHARACTER_IMPORT") === "1") return Promise.resolve();
  const existing = pending.get(actor.id);
  if (existing) return existing;
  const task = run(actor)
    .catch((error: unknown) => console.error("private pack import failed", error instanceof Error ? error.name : "error"))
    .finally(() => pending.delete(actor.id));
  pending.set(actor.id, task);
  return task;
}

async function run(actor: PublicUser): Promise<void> {
  const mine = (await charactersFor(actor)).filter((character) => character.ownerId === actor.id);
  const names = mine.map(({ name }) => name.trim().toLowerCase());
  if (!names.some((name) => name === "albert einstein" || name === "einstein realista") && existsSync(REALISTA_DIR)) {
    await importOwnedCharacter({ email: actor.email, dir: REALISTA_DIR, name: "Einstein realista", status: "ready" });
  }
  if (!names.some((name) => name.includes("einstein") && /charge|caricatura/.test(name)) && existsSync(CHARGE_DIR)) {
    await importOwnedCharacter({ email: actor.email, dir: CHARGE_DIR, name: "Einstein charge", status: "draft" });
  }
  if (!names.some((name) => name === "isaac newton") && existsSync(NEWTON_DIR)) {
    await importOwnedCharacter({ email: actor.email, dir: NEWTON_DIR, name: "Isaac Newton", status: "ready" });
  }
}
