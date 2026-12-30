import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { databaseUrl, usesBlob } from "../lib/accounts/config";
import { loadLocalEnv } from "../lib/accounts/env-file";
import { productEnv } from "../lib/product-env";
import { charactersFor, upsertPilotSuperAdmin } from "../lib/accounts/store";
import { characterPackagePath, importOwnedCharacter } from "./import-character";

const PRIVATE_PACKS = [
  { dir: "private/characters/einstein-realista", name: "Einstein realista" },
  { dir: "private/characters/einstein-charge", name: "Einstein charge" },
  { dir: "private/characters/isaac-newton", name: "Isaac Newton" },
];

/**
 * Creates the pilot super admin (Diogo).
 * Credentials come only from the environment:
 *   SEED_SUPERADMIN_EMAIL
 *   SEED_SUPERADMIN_PASSWORD
 * With DATABASE_URL (or POSTGRES_URL) the account is written to Neon.
 * With BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN, later imports use Vercel Blob.
 * Locally, `.env.local` is loaded when those variables are not already set.
 * When a character zip is present, the same run imports it for that account.
 * A later seed keeps an existing private pack and its stored status.
 * isaac-newton is the approved brown-hair pack. A missing folder is skipped.
 *   ANIMINDLY_CHARACTER_ZIP (or ANIMIND_CHARACTER_ZIP), or uploads/albert_einstein.zip, or .data/inbox/albert_einstein.zip
 */
async function main() {
  await loadLocalEnv();
  const email = process.env.SEED_SUPERADMIN_EMAIL?.trim() ?? "";
  const password = process.env.SEED_SUPERADMIN_PASSWORD ?? "";
  if (!email || !password) {
    console.error("Defina SEED_SUPERADMIN_EMAIL e SEED_SUPERADMIN_PASSWORD.");
    process.exit(1);
  }
  try {
    const user = await upsertPilotSuperAdmin(email, password);
    const store = databaseUrl() ? "postgres" : "file";
    const assets = usesBlob() ? "blob" : "file";
    console.log(`${user.name} <${user.email}> role=${user.role} store=${store} assets=${assets}`);
    const zip = characterPackagePath();
    if (zip) {
      const character = await importOwnedCharacter({ email: user.email, zip });
      console.log(`character ${character.name} id=${character.id}`);
    }
    if (productEnv("SKIP_CHARACTER_IMPORT") !== "1") {
      const mine = (await charactersFor(user)).filter((character) => character.ownerId === user.id);
      const names = new Set(mine.map((character) => character.name.trim().toLowerCase()));
      for (const pack of PRIVATE_PACKS) {
        const dir = path.join(process.cwd(), pack.dir);
        if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
        if (names.has(pack.name.toLowerCase())) {
          const kept = mine.find((character) => character.name.trim().toLowerCase() === pack.name.toLowerCase());
          if (kept) console.log(`character ${kept.name} id=${kept.id} owner=${user.id} kept`);
          continue;
        }
        const character = await importOwnedCharacter({ email: user.email, dir, name: pack.name });
        console.log(`character ${character.name} id=${character.id} owner=${user.id}`);
      }
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}

void main();
