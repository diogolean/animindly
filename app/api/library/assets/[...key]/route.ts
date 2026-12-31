import { json } from "@/lib/core";
import { validAssetSignature } from "@/lib/asset-signature";
import { StoreConfigError } from "@/lib/accounts/config";
import { isUser, requireUser } from "@/lib/accounts/http";
import { contentTypeFor, isSafeObjectKey, readObject } from "@/lib/accounts/object-store";
import { assetFor, characterFor } from "@/lib/accounts/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: parts } = await params;
  // Next already decoded each catch-all segment. Check and read the exact same key.
  const key = parts.join("/");
  const signed = validAssetSignature(key, new URL(req.url).searchParams);
  const actor = signed ? null : await requireUser();
  if (actor && !isUser(actor)) return actor;
  if (parts.some((part) => part === ".." || part.includes("\\") || part.includes("/"))) return json({ error: "Caminho inválido" }, 400);
  if (!isSafeObjectKey(key)) return json({ error: "Arquivo não encontrado" }, 404);
  if (actor) {
    const id = parts[1] ?? "";
    const allowed = parts[0] === "assets" ? await assetFor(actor, id) : await characterFor(actor, id);
    if (!allowed) return json({ error: "Arquivo não encontrado" }, 404);
  }
  let bytes: Buffer | null;
  try {
    bytes = await readObject(key);
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
  if (!bytes) return json({ error: "Arquivo não encontrado" }, 404);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": contentTypeFor(key),
      "content-length": String(bytes.length),
      "cache-control": signed ? "private, no-store" : "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
