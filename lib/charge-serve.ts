import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { LibraryCharacter } from "./accounts/types";
import {
  chargeCharacterRig,
  presentPairMember,
  withSharedScenery,
} from "./charge-parity";
import { discoverApprovedHeads } from "./charge-heads";
import type { Character } from "./contract";
import { withRightFallback } from "./view-fallback";

const SCENERY_FILE = path.join(process.cwd(), "private/characters/shared-scenery/studio.png");

export {
  acceptApprovedChargeUpload,
  canUploadApprovedChargeHeads,
  CHARGE_HEAD_MAX_BYTES,
  chargeHeadPng,
  clearChargeHeadCache,
  discoverApprovedHeads,
  isApprovedChargeFile,
} from "./charge-heads";

export function sharedSceneryUrl(): string | null {
  return existsSync(SCENERY_FILE) ? "/api/packs/shared-scenery" : null;
}

export function sharedSceneryPng(): Uint8Array | null {
  if (!existsSync(SCENERY_FILE)) return null;
  return readFileSync(SCENERY_FILE);
}

export async function presentLibraryCharacter(character: LibraryCharacter): Promise<LibraryCharacter> {
  return withRightFallback(presentPairMember(character, await discoverApprovedHeads(), sharedSceneryUrl()));
}

export async function presentLibraryRig(character: LibraryCharacter, rig: Character | null): Promise<Character | null> {
  const scenery = sharedSceneryUrl();
  if (character.name.toLowerCase().includes("charge") || character.name.toLowerCase().includes("caricatura")) {
    return chargeCharacterRig(character, await discoverApprovedHeads(), scenery);
  }
  if (!rig) return null;
  return withSharedScenery(rig, scenery);
}
