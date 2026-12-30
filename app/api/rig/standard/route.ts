import { json } from "@/lib/core";
import { isUser, requireUser } from "@/lib/accounts/http";
import { rigPreviewEnabled } from "@/lib/rig-preview";
import { listStandardRigs } from "@/lib/standard-rig";
import { withLibraryArt } from "@/lib/standard-rig-library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!rigPreviewEnabled()) return json({ error: "Not found", code: "character_missing" }, 404);
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const rigs = [];
  for (const rig of listStandardRigs()) rigs.push(await withLibraryArt(rig, actor));
  return json({ rigs });
}
