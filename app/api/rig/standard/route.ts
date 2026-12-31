import { json } from "@/lib/core";
import { isUser, requireUser } from "@/lib/accounts/http";
import { rigPreviewEnabled } from "@/lib/rig-preview";
import { listStandardRigs } from "@/lib/standard-rig";
import { libraryStandardRigs, withLibraryArt } from "@/lib/standard-rig-library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!rigPreviewEnabled()) return json({ error: "Not found", code: "character_missing" }, 404);
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const rigs = [];
  const seen = new Set<string>();
  for (const rig of listStandardRigs()) {
    rigs.push(await withLibraryArt(rig, actor));
    seen.add(rig.id);
  }
  for (const rig of await libraryStandardRigs(actor)) {
    if (seen.has(rig.id)) continue;
    rigs.push(rig);
    seen.add(rig.id);
  }
  return json({ rigs });
}
