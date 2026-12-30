import { ART_STYLES, type CreationPlan, type CreationPlanRequest } from "@/lib/contract";
import { guardedGeneration } from "@/lib/accounts/generation";
import { coreMode, json, proxyJson } from "@/lib/core";
import { inferCreationPlan } from "@/lib/planner";

export async function POST(req: Request) {
  let body: CreationPlanRequest;
  try {
    body = (await req.clone().json()) as CreationPlanRequest;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return json({ error: "Descreva sua criação" }, 400);
  if (prompt.length > 1200) return json({ error: "Descrição longa demais" }, 400);
  const local = inferCreationPlan(prompt, body.language ?? body.lang);
  if (coreMode() !== "core") return json(local);

  const response = await guardedGeneration(req, "plan", async () => {
    const language = local.language;
    const planned = await proxyJson("/plan", { method: "POST", body: JSON.stringify({ prompt, language, lang: language }) });
    if (!planned.ok) return planned;
    const candidate = await planned.json() as Partial<CreationPlan>;
    // The core's deterministic planner splits capitalized words (including
    // "Debate" and multi-word names) and can return non-product tone IDs.
    // Keep the prompt's cast, its scene names and the controls in sync.
    const plan = { ...local };
    if (candidate?.duration && [30, 60, 90].includes(candidate.duration)) plan.duration = candidate.duration;
    if (candidate?.artStyle && ART_STYLES.some(({ id }) => id === candidate.artStyle)) plan.artStyle = candidate.artStyle;
    if (candidate?.tone && ["humor", "terror", "educacional", "sabio", "serio"].includes(candidate.tone)) plan.tone = candidate.tone;
    return json({ ...plan, source: "core" });
  });
  // Planning is optional; character and render requests still fail closed.
  return response.ok ? response : json(local);
}
