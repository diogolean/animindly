import { json } from "@/lib/core";
import { StoreConfigError } from "@/lib/accounts/config";
import { importCharacterPackage, ImportError } from "@/lib/accounts/import-character";
import { isUser, requireUser } from "@/lib/accounts/http";
import { deleteObject, isSafeObjectKey, putObject, readObject } from "@/lib/accounts/object-store";
import { normalizeRel } from "@/lib/accounts/paths";
import { resolveOwner } from "@/lib/accounts/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOAD = /^ast_[A-Za-z0-9_-]{8,40}$/;
const MAX_FILE = 4 * 1024 * 1024;

function textField(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function stageKey(uploadId: string, rel: string): string | null {
  const key = `assets/${uploadId}/${rel}`;
  return isSafeObjectKey(key) ? key : null;
}

export async function POST(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Envie um arquivo da pasta", code: "import_rejected" }, 400);
  }
  const uploadId = textField(form.get("uploadId"));
  if (!UPLOAD.test(uploadId)) return json({ error: "Envio inválido", code: "import_rejected" }, 400);
  const rel = normalizeRel(textField(form.get("path")));
  const file = form.get("file");
  if (!rel || !(file instanceof File)) return json({ error: "Arquivo inválido", code: "import_rejected" }, 400);
  if (file.size > MAX_FILE) return json({ error: "Arquivo grande demais", code: "import_rejected" }, 413);
  const key = stageKey(uploadId, rel);
  if (!key) return json({ error: "Caminho inválido", code: "import_rejected" }, 400);
  try {
    await putObject(key, Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
  return json({ ok: true, path: rel });
}

export async function PUT(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  let body: { uploadId?: string; paths?: string[]; name?: string; personaSheetRef?: string; status?: string; ownerEmail?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: "JSON inválido", code: "invalid_json" }, 400);
  }
  const uploadId = typeof body.uploadId === "string" ? body.uploadId : "";
  if (!UPLOAD.test(uploadId) || !Array.isArray(body.paths) || body.paths.length === 0) {
    return json({ error: "Envio inválido", code: "import_rejected" }, 400);
  }
  const owner = await resolveOwner(actor, typeof body.ownerEmail === "string" ? body.ownerEmail : undefined);
  if (!owner.ok) return json({ error: owner.error, code: "import_rejected" }, owner.status);
  const files: { path: string; bytes: Buffer }[] = [];
  const keys: string[] = [];
  try {
    for (const raw of body.paths) {
      const rel = typeof raw === "string" ? normalizeRel(raw) : null;
      const key = rel ? stageKey(uploadId, rel) : null;
      if (!rel || !key) return json({ error: "Caminho inválido", code: "import_rejected" }, 400);
      const bytes = await readObject(key);
      if (!bytes) return json({ error: "Arquivo não encontrado", code: "import_rejected" }, 404);
      files.push({ path: rel, bytes });
      keys.push(key);
    }
    const character = await importCharacterPackage({
      ownerId: owner.value.id,
      name: body.name,
      personaSheetRef: body.personaSheetRef,
      status: body.status,
      files,
    });
    await Promise.all(keys.map((key) => deleteObject(key)));
    return json({ character }, 201);
  } catch (error) {
    if (error instanceof ImportError) return json({ error: error.message, code: "import_rejected" }, error.status);
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
}
