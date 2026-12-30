import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { assetUrl, keyFromAssetUrl } from "./accounts/object-store";
import { normalizeRel } from "./accounts/paths";
import { productEnv } from "./product-env";

const ORIGIN = "https://animindly.com";
const TTL_SECONDS = 15 * 60;

// Same key and precedence as the server's core bridge.
function coreKey() {
  const key = productEnv("CORE_KEY") || process.env.CORE_API_KEY;
  return key?.trim() ? key : null;
}

function signature(secret: string, key: string, exp: string) {
  return createHmac("sha256", secret).update(`animind-asset\n${key}\n${exp}`).digest();
}

export function validAssetSignature(key: string, query: URLSearchParams): boolean {
  const secret = coreKey();
  const exp = query.get("exp");
  const sig = query.get("sig");
  if (!secret || !key.startsWith("characters/") || !exp || !sig) return false;
  if (query.getAll("exp").length !== 1 || query.getAll("sig").length !== 1) return false;
  if (!/^[1-9]\d{0,14}$/.test(exp) || Number(exp) <= Math.floor(Date.now() / 1000)) return false;
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  return timingSafeEqual(signature(secret, key, exp), Buffer.from(sig, "hex"));
}

/** For freshly loaded, authorized puppet views only. Never use the request's host or layer paths. */
export function assetSigner() {
  const secret = coreKey();
  if (!secret) return null;
  const exp = String(Math.floor(Date.now() / 1000) + TTL_SECONDS);
  return (characterId: string, url: string) => {
    const path = url.startsWith(`${ORIGIN}/`) ? url.slice(ORIGIN.length) : url;
    if (!path.startsWith("/api/library/assets/")) return url;
    const key = keyFromAssetUrl(path);
    // An imported puppet can contain arbitrary references, including another user's folder.
    if (!key?.startsWith(`characters/${characterId}/`) || normalizeRel(key) !== key) return null;
    const sig = signature(secret, key, exp).toString("hex");
    return `${ORIGIN}${assetUrl(key)}?exp=${exp}&sig=${sig}`;
  };
}
