import { generationSwitch } from "@/lib/accounts/generation-policy";
import { guardedGeneration } from "@/lib/accounts/generation";
import { isUser, requireUser } from "@/lib/accounts/http";
import { coreMode, coreUserHeader, json, proxyJson } from "@/lib/core";
import { productEnv } from "@/lib/product-env";
import { fixtureScene, presentStageScene, stageSceneryGate } from "@/lib/stage-scene";
import { providerForMode, quoteCall, readSpendLimits } from "@/lib/spend/policy";

/**
 * Debate scenery. The fixture plate is the answer unless an admin, the
 * generation switch, the ledger, a published price, and the core are all
 * open. The core then paints only with its own flag, key, and ledger.
 * This route never calls an image provider itself.
 */

const LEAK = /@|\\|users\/|api[_-]?key|secret/i;

function namesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!name || name.length > 80 || LEAK.test(name)) continue;
    names.push(name);
  }
  return names.slice(0, 6);
}

export async function POST(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const raw = await req.text();
  let parsed: { characterNames?: unknown; theme?: unknown; prompt?: unknown } | null = null;
  try {
    parsed = raw ? JSON.parse(raw) as { characterNames?: unknown; theme?: unknown; prompt?: unknown } : null;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const names = namesOf(parsed?.characterNames);
  const theme = typeof parsed?.theme === "string" ? parsed.theme.trim().slice(0, 200) : "";
  const prompt = typeof parsed?.prompt === "string" ? parsed.prompt.trim().slice(0, 200) : theme;
  if (LEAK.test(theme) || LEAK.test(prompt)) return json({ error: "Pedido não encontrado" }, 400);
  const fallback = fixtureScene(names, prompt);
  const limits = readSpendLimits();
  const named = providerForMode(coreMode());
  const price = limits.ok ? quoteCall(limits.limits, "scenario", named.provider, named.model) : null;
  const gate = stageSceneryGate({
    role: actor.role,
    generationOn: generationSwitch().state === "on",
    mode: coreMode(),
    ledgerReady: limits.ok,
    pricePublished: Boolean(price),
  });
  if (gate === "fixture") return json(fallback);
  const headers: Record<string, string> = { ...coreUserHeader(actor.id) };
  const adminToken = productEnv("ADMIN_TOKEN");
  if (adminToken) headers["x-animind-admin"] = adminToken;
  const paid = new Request(req.url, {
    method: "POST",
    headers: req.headers,
    body: JSON.stringify({ characterNames: names, theme: prompt, prompt, mode: prompt ? "prompt" : "auto" }),
  });
  const response = await guardedGeneration(paid, "scenario", () => proxyJson("/stage/scenery", {
    method: "POST",
    headers,
    body: JSON.stringify({ characterNames: names, theme: prompt, prompt, mode: prompt ? "prompt" : "auto" }),
  }));
  if (!response.ok) return json(fallback);
  const payload = await response.json().catch(() => null);
  return json(presentStageScene(payload, fallback));
}
