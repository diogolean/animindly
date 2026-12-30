import { readFileSync } from "node:fs";
import { json } from "@/lib/core";
import { isUser, requireUser } from "@/lib/accounts/http";
import { isMatrixId } from "@/lib/matrix-v1";
import { rigPreviewEnabled } from "@/lib/rig-preview";
import { standardRigFile } from "@/lib/standard-rig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; view: string; file: string[] }> }) {
  if (!rigPreviewEnabled()) return new Response(null, { status: 404 });
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const { id, view, file } = await params;
  if (!isMatrixId(id)) return json({ error: "Arquivo não encontrado" }, 404);
  const disk = standardRigFile(id, view, file.join("/"));
  if (!disk) return json({ error: "Arquivo não encontrado" }, 404);
  const bytes = readFileSync(disk);
  const type = disk.endsWith(".png") ? "image/png" : disk.endsWith(".json") ? "application/json" : "application/octet-stream";
  return new Response(bytes, {
    headers: {
      "content-type": type,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
