import { json } from "@/lib/core";
import { isUser, requireUser } from "@/lib/accounts/http";
import { isMatrixId } from "@/lib/matrix-v1";
import { rigPreviewEnabled } from "@/lib/rig-preview";
import { loadStandardRig } from "@/lib/standard-rig";
import { libraryStandardRig, withLibraryArt } from "@/lib/standard-rig-library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!rigPreviewEnabled()) return json({ error: "Not found", code: "character_missing" }, 404);
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const { id } = await params;
  if (!isMatrixId(id)) return json({ error: "Personagem não encontrado", code: "character_missing" }, 404);
  const rig = loadStandardRig(id);
  if (!rig) {
    const fromLibrary = await libraryStandardRig(id, actor);
    if (!fromLibrary) return json({ error: "Personagem não encontrado", code: "character_missing" }, 404);
    return json({ rig: fromLibrary });
  }
  return json({ rig: await withLibraryArt(rig, actor) });
}
