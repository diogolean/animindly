import { json } from "@/lib/core";
import { StoreConfigError } from "@/lib/accounts/config";
import { isUser, requireUser } from "@/lib/accounts/http";
import { acceptApprovedChargeUpload, canUploadApprovedChargeHeads, chargeHeadPng, CHARGE_HEAD_MAX_BYTES } from "@/lib/charge-serve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const { file } = await params;
  const head = await chargeHeadPng(file);
  if (!head) return new Response(null, { status: 404 });
  return new Response(Buffer.from(head.png), {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": "private, max-age=3600" },
  });
}

export async function PUT(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  if (!canUploadApprovedChargeHeads(actor.role)) return json({ error: "Sem permissão", code: "forbidden" }, 403);
  const { file } = await params;
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > CHARGE_HEAD_MAX_BYTES) {
    return json({ error: "PNG inválido", code: "invalid_png" }, 413);
  }
  const bytes = Buffer.from(await req.arrayBuffer());
  try {
    const saved = await acceptApprovedChargeUpload(actor, file, bytes);
    if (!saved.ok) return json({ error: saved.error, code: saved.code }, saved.status);
    return json({ ok: true, file: saved.file });
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
}
