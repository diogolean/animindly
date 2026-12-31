import type { Character, RenderRequest } from "@/lib/contract";
import { guardedGeneration } from "@/lib/accounts/generation";
import { isUser, requireUser } from "@/lib/accounts/http";
import { keyFromAssetUrl, readObject } from "@/lib/accounts/object-store";
import { puppetToRig } from "@/lib/accounts/rig";
import { characterFor } from "@/lib/accounts/store";
import { assetSigner } from "@/lib/asset-signature";
import { isChargeName } from "@/lib/charge-parity";
import { presentLibraryRig } from "@/lib/charge-serve";
import { noteNestedProviderRead } from "@/lib/spend/nested-read";
import { coreFetch, coreMode, coreOff, json, proxyJson } from "@/lib/core";
import { opaqueUserId } from "@/lib/accounts/opaque-user";
import { mockCreateJob } from "@/lib/mock";
import { spendFrame } from "@/lib/spend/context";
import { coreToneId, normalizeToneCatalog } from "@/lib/tones";

export async function POST(req: Request) {
  return guardedGeneration(req, "render", () => perform(req));
}

const TEMPLATES = ["debate", "lesson", "solo"];
const SCENARIOS = ["studio", "classroom", "arena", "space", "agora"];
const TONES = ["humor", "terror", "educacional", "sabio", "serio"];
const OBJECTIVES = ["ensinar", "debater", "entreter", "convencer"];

// Only mutate the freshly parsed server copy. Future eye/mouth layers may be nested in arrays or maps.
function signLayers(value: unknown, sign: (url: string) => string | null): boolean {
  if (!value || typeof value !== "object") return true;
  for (const [field, child] of Object.entries(value)) {
    if (field === "url" && typeof child === "string") {
      const url = sign(child);
      if (!url) return false;
      (value as Record<string, unknown>)[field] = url;
    } else if (!signLayers(child, sign)) return false;
  }
  return true;
}

async function coreCharacters(cast: Character[]) {
  const sign = assetSigner();
  if (!sign) return cast;
  const denied = () => json({ error: "Personagem indisponível", code: "character_unavailable" }, 403);
  const unavailable = () => json({ error: "Personagem indisponível", code: "character_unavailable" }, 422);
  const characters = [];
  let actor;
  for (const character of cast) {
    if (typeof character?.id !== "string" || !character.id.startsWith("chr_")) {
      if (JSON.stringify(character?.views ?? {}).includes("/api/library/assets/")) return denied();
      characters.push(character);
      continue;
    }
    actor ??= await requireUser();
    if (!isUser(actor)) return actor;
    const stored = await characterFor(actor, character.id);
    if (!stored) return denied();
    const key = keyFromAssetUrl(stored.puppetUrl);
    if (!key?.startsWith(`characters/${stored.id}/`)) return denied();
    const bytes = await readObject(key);
    if (!bytes) return unavailable();
    try {
      const puppet = JSON.parse(bytes.toString("utf8"));
      const rig = puppetToRig(stored, puppet);
      // Keep the rig adapter's canonical side views and the puppet's additional nested layer sets.
      const views = isChargeName(stored.name)
        ? (await presentLibraryRig(stored, rig))?.views
        : { ...rig.views, ...puppet.views };
      if (!views) return unavailable();
      if (!signLayers(views, (url) => sign(stored.id, url))) return denied();
      characters.push({ ...character, views });
    } catch {
      return unavailable();
    }
  }
  return characters;
}

async function perform(req: Request) {
  let body: RenderRequest;
  try {
    body = (await req.json()) as RenderRequest;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  if (!Array.isArray(body?.characters) || body.characters.length < 1 || body.characters.length > 6)
    return json({ error: "Envie de 1 a 6 personagens" }, 400);
  if (!TEMPLATES.includes(body.template) || !SCENARIOS.includes(body.scenario))
    return json({ error: "Modelo de cena ou cenário inválido" }, 400);
  if (body.tone && !TONES.includes(body.tone)) return json({ error: "Tom inválido" }, 400);
  if (body.objective && !OBJECTIVES.includes(body.objective)) return json({ error: "Objetivo inválido" }, 400);
  const language = body.language ?? body.lang ?? "en-US";
  const adaptedBody = { ...body, language, lang: language };
  const mode = coreMode();
  if (mode === "off") return coreOff();
  if (mode === "core") {
    const characters = await coreCharacters(body.characters);
    if (characters instanceof Response) return characters;
    let catalog = normalizeToneCatalog();
    try {
      const response = await coreFetch("/tones");
      await noteNestedProviderRead("tone");
      if (response.ok) catalog = normalizeToneCatalog(await response.json(), "core");
    } catch {
      await noteNestedProviderRead("tone");
    }
    const coreBody = {
      ...adaptedBody,
      characters,
      // The core reads `duration` in seconds. `targetDurationSec` stays for the app contract.
      duration: body.targetDurationSec,
      requestedTone: body.tone,
      tone: coreToneId(body.tone, catalog),
    };
    const response = await proxyJson("/render", { method: "POST", body: JSON.stringify(coreBody) });
    if (characters === body.characters || !response.ok) return response;
    // A core that echoes the request must not return download credentials to the browser or ledger.
    const text = (await response.text()).replace(/\?exp=\d+&sig=[0-9a-f]{64}/g, "");
    return new Response(text, { status: response.status, headers: response.headers });
  }
  const userId = opaqueUserId(spendFrame()?.userId);
  if (!userId) return json({ error: "Entre para continuar" }, 401);
  return json(await mockCreateJob(adaptedBody, userId), 202);
}
