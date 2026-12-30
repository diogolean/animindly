import type { ScenarioRequest, ScenarioResolution } from "@/lib/contract";
import { guardedGeneration } from "@/lib/accounts/generation";
import { coreMode, json, proxyJson } from "@/lib/core";
import { placeForPersona, placeForPrompt } from "@/lib/eras";

export async function POST(req: Request) {
  return guardedGeneration(req, "scenario", () => perform(req));
}


const fallback = (body: ScenarioRequest): ScenarioResolution => {
  const era = body.characterNames.map(placeForPersona).find(Boolean);
  if (body.mode === "auto" && era) return { scenario: era, source: "era" };
  const scenario = body.mode === "prompt" ? placeForPrompt(body.prompt) : era ?? "studio";
  return {
    scenario,
    source: body.mode === "auto" ? "era" : "fallback",
    ...(body.mode === "prompt" ? { prompt: body.prompt } : {}),
    note:
      body.mode === "prompt"
        ? "O núcleo ainda não gera cenário por prompt; usamos o cenário existente mais próximo."
        : undefined,
  };
};

async function perform(req: Request) {
  let body: ScenarioRequest;
  try {
    body = (await req.json()) as ScenarioRequest;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  if (!body || !["auto", "prompt"].includes(body.mode) || !Array.isArray(body.characterNames))
    return json({ error: "Pedido de cenário inválido" }, 400);
  if (body.mode === "prompt" && !body.prompt?.trim()) return json({ error: "Descreva o cenário" }, 400);

  if (coreMode() === "core") {
    const response = await proxyJson("/scenarios", { method: "POST", body: JSON.stringify(body) });
    if (![404, 405, 501].includes(response.status)) return response;
  }
  return json(fallback(body));
}
