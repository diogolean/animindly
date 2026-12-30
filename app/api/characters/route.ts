import type { Character, CreateCharacterRequest } from "@/lib/contract";
import { guardedGeneration } from "@/lib/accounts/generation";
import { authorizeResolution, productResolutionSupport, readRequestedResolution } from "@/lib/avatar-source";
import { coreMode, coreOff, json, proxyJson } from "@/lib/core";
import { holdUnprovenCharacter } from "@/lib/eye-rig";
import { mockCreateCharacter } from "@/lib/mock";

export const maxDuration = 300;

export async function POST(req: Request) {
  const peeked = await req.clone().json().catch(() => null);
  const requested = readRequestedResolution({ requestedResolution: peeked?.requestedResolution ?? peeked?.resolution });
  const resolution = authorizeResolution(requested, productResolutionSupport());
  if (!resolution.ok) {
    const error = resolution.code === "resolution_invalid" ? "Resolução inválida" : "4K não está habilitado";
    return json({ error, code: resolution.code }, resolution.code === "resolution_invalid" ? 400 : 403);
  }
  // The core treats the presence of either resolution field as a native portrait
  // guarantee, even at 1K. An ordinary prompt makes no such request.
  return guardedGeneration(req, "character", () => perform(req, requested === "absent" ? undefined : resolution.requested));
}

const MAX_UPLOAD = 6 * 1024 * 1024;

async function gateEyes(response: Response): Promise<Response> {
  const text = await response.text();
  const headers = { "content-type": "application/json" };
  if (!response.ok) return new Response(text, { status: response.status, headers });
  try {
    const character = JSON.parse(text) as Character;
    if (!character || typeof character !== "object" || !character.views) return new Response(text, { status: response.status, headers });
    return json(holdUnprovenCharacter(character), response.status);
  } catch {
    return new Response(text, { status: response.status, headers });
  }
}

async function perform(req: Request, requestedResolution?: "1k" | "4k") {
  let body: CreateCharacterRequest;
  try {
    body = (await req.json()) as CreateCharacterRequest;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const s = body?.source;
  if (!s || !["prompt", "catalog", "upload"].includes(s.kind)) return json({ error: "source inválido" }, 400);
  if (s.kind === "prompt" && !s.prompt?.trim()) return json({ error: "Descreva o personagem" }, 400);
  if (s.kind === "prompt" && !body.name?.trim()) return json({ error: "Dê um nome ao personagem" }, 400);
  if (s.kind === "prompt" && (s.prompt.length > 600 || body.name!.length > 60)) return json({ error: "Nome ou descrição longa demais" }, 400);
  if (body.characterType && !["stick", "illustrated"].includes(body.characterType))
    return json({ error: "Tipo de personagem inválido" }, 400);
  if (s.kind === "upload") {
    if (s.rightsConfirmed !== true) return json({ error: "Confirme que você tem direito de usar esta imagem" }, 422);
    if (!/^data:image\/(png|jpe?g|webp);base64,/.test(s.imageDataUrl ?? "")) return json({ error: "Imagem inválida" }, 400);
    if (s.imageDataUrl.length > MAX_UPLOAD * 1.37) return json({ error: "Imagem grande demais (máx. 6 MB)" }, 413);
  }
  const mode = coreMode();
  if (mode === "off") return coreOff();
  // Prompt characters are cut by the core. Catalog/upload are photo rigs the app builds itself.
  // The core's field is `type`: stick (procedural or avatar) or rig (Aiwake factory).
  if (mode === "core" && s.kind === "prompt") {
    const type = body.characterType === "stick" ? "stick" : "rig";
    const coreBody = {
      name: body.name,
      source: s,
      artStyle: body.artStyle,
      type,
      requestedResolution,
      ...(body.gender ? { gender: body.gender } : {}),
      ...(body.voiceId ? { voiceId: body.voiceId } : {}),
    };
    const response = await proxyJson("/characters", { method: "POST", body: JSON.stringify(coreBody) });
    const queued = await response.clone().json().catch(() => null) as { id?: unknown; status?: unknown } | null;
    if (response.ok && queued?.status === "queued" && typeof queued.id === "string") return json(queued, 202);
    return gateEyes(response);
  }
  try {
    return json(holdUnprovenCharacter(mockCreateCharacter(body)), 201);
  } catch (e) {
    return json({ error: (e as Error).message }, 404);
  }
}
