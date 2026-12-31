import type { CharacterPreviewRequest } from "@/lib/contract";
import { guardedGeneration } from "@/lib/accounts/generation";
import { coreMode, coreOff, json, proxyJson } from "@/lib/core";
import { mockCreatePreview } from "@/lib/mock";

export async function POST(req: Request) {
  return guardedGeneration(req, "preview", () => perform(req));
}

const TYPES = ["stick", "illustrated"];

async function perform(req: Request) {
  let body: CharacterPreviewRequest;
  try {
    body = (await req.json()) as CharacterPreviewRequest;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  if (!body?.character?.name?.trim() || !body.character.prompt?.trim())
    return json({ error: "Personagem inválido" }, 400);
  if (!TYPES.includes(body.characterType) || !Number.isInteger(body.index) || body.index < 0)
    return json({ error: "Configuração de preview inválida" }, 400);

  const mode = coreMode();
  if (mode === "off") return coreOff();
  if (mode === "core") {
    return proxyJson("/preview", { method: "POST", body: JSON.stringify(body) });
  }
  return json(mockCreatePreview(body), 201);
}
