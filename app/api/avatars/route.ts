import { after } from "next/server";
import { generationSwitch, realAvatarCall } from "@/lib/accounts/generation-policy";
import { newId } from "@/lib/accounts/paths";
import { isUser, requireUser } from "@/lib/accounts/http";
import { rememberOwned } from "@/lib/accounts/owned";
import { charactersFor } from "@/lib/accounts/store";
import { cancelAvatarAttempt, decideAvatarRequest, fileAvatarStore } from "@/lib/avatar-batch";
import { avatarGenerateBody, avatarMissBody, avatarReconnect, avatarSubmission, avatarTransport, coreAvatarIdentity, labelOfflineAttempt, presentCorePayload } from "@/lib/avatar-core";
import { coreMode, coreUserHeader, json, proxyJson } from "@/lib/core";
import { productEnv } from "@/lib/product-env";
import { providerForMode, quoteCall, readSpendLimits } from "@/lib/spend/policy";
import type { AvatarAttempt, LanguageCode } from "@/lib/contract";
import { avatarBuilds, type Build } from "./attempts";

export const maxDuration = 300;

/**
 * Confirms an avatar for the signed-in owner. A real proxy is only for admin
 * or super_admin, and only after the generation switch and a published price.
 * Core mode does not reserve a local spend row: the core ledger is the only
 * charge. Only an explicit POST can replace a failed attempt; reconnects
 * and duplicate clicks on a pending or successful build only read it.
 */

/** The core accepts dry-run only when this process and the core both say so. */
async function coreReportsDryRun(): Promise<boolean> {
  try {
    const health = await proxyJson("/health", { method: "GET" });
    if (!health.ok) return false;
    const payload = await health.json().catch(() => null) as { dryRun?: unknown } | null;
    return payload?.dryRun === true;
  } catch {
    return false;
  }
}

function strings(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").slice(0, limit);
}

function pending(build: Build) {
  return json({ requestId: build.pollId, code: "avatar_pending" }, 202);
}

/** Structured build reasons are already logged by the shared avatar/character proxy. */
async function avatarResponse(response: Response, ownerId: string, startedAt: number, method: "GET" | "POST") {
  const payload = await response.json().catch(() => null);
  const transportFailure = !response.ok && payload?.transportFailure === true;
  const result = presentCorePayload(response.status, payload, ownerId, method);
  if ("error" in result.body && result.body.code && !result.body.reason) {
    console.warn(JSON.stringify({
      coreStatus: transportFailure ? null : response.status,
      code: result.body.code,
      durationMs: Date.now() - startedAt,
    }));
  }
  return { result, transportFailure };
}

async function deliver(ownerId: string, result: ReturnType<typeof presentCorePayload>) {
  if ("requestId" in result.body) {
    if (result.body.ownerId !== ownerId) return json(avatarMissBody(), 404);
    await rememberOwned(ownerId, JSON.stringify(result.body));
  }
  return json(result.body, result.status);
}

export async function GET(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const requestId = new URL(req.url).searchParams.get("requestId")?.trim() ?? "";
  const spec = avatarReconnect(requestId);
  if (!spec) return json(avatarMissBody(), 404);
  if (avatarTransport(coreMode()) === "core") {
    const store = await avatarBuilds(actor.id);
    const build = await store.find(requestId);
    if (!build) return json(avatarMissBody(), 404);
    // An owner may have lost their generation privileges since the build.
    if (actor.role !== "admin" && actor.role !== "super_admin" && build.result && "reason" in build.result.body) {
      const { code, error } = build.result.body;
      return json({ code, error }, build.result.status);
    }
    return (await inspectBuild(actor.id, store, build)).response;
  }
  const found = fileAvatarStore().find(actor.id, requestId);
  if (!found || found.ownerId !== actor.id) return json(avatarMissBody(), 404);
  return json(labelOfflineAttempt(found));
}

/** A failed lookup is not proof that the original paid call failed. */
async function inspectBuild(ownerId: string, store: Awaited<ReturnType<typeof avatarBuilds>>, build: Build) {
  if (build.result && !build.transportFailure && build.result.body.code !== "avatar_result_unknown") {
    return { response: await deliver(ownerId, build.result), retryable: "error" in build.result.body };
  }
  const queued = build.coreId.startsWith("cjob_");
  if (!queued && Date.now() - build.startedAt < (maxDuration + 30) * 1000) {
    return { response: pending(build), retryable: false };
  }
  const startedAt = Date.now();
  const proxied = await proxyJson(`/avatars/${encodeURIComponent(build.coreId)}`, {
    method: "GET",
    headers: coreUserHeader(ownerId),
  });
  const polled = await proxied.clone().json().catch(() => null) as { status?: unknown } | null;
  if (proxied.ok && (polled?.status === "queued" || polled?.status === "running")) {
    return { response: pending(build), retryable: false };
  }
  if (proxied.status === 404 && Date.now() - build.startedAt < (maxDuration + 30) * 1000) {
    return { response: pending(build), retryable: false };
  }
  const { result } = await avatarResponse(proxied, ownerId, startedAt, "GET");
  if (result.status === 404) {
    return {
      response: json({ code: "avatar_result_unknown", error: "Não foi possível confirmar o resultado do avatar" }, 504),
      retryable: true,
    };
  }
  if ("requestId" in result.body) {
    await store.replace(build, { ...build, coreId: result.body.requestId, transportFailure: false, result });
  }
  return { response: await deliver(ownerId, result), retryable: false };
}

export async function POST(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const body = await req.json().catch(() => null) as { action?: unknown; requestId?: unknown; prompt?: unknown; language?: unknown; addedNames?: unknown; selectedIds?: unknown } | null;
  if (body?.action === "cancel") {
    const requestId = typeof body.requestId === "string" ? body.requestId : "";
    const next = cancelAvatarAttempt(fileAvatarStore(), actor.id, requestId);
    if (!next) return json(avatarMissBody(), 404);
    return json(labelOfflineAttempt(next));
  }
  if (actor.role !== "admin" && actor.role !== "super_admin") {
    return json({ error: "Esta conta ainda não pode gerar", code: "unapproved" }, 403);
  }
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  const language = typeof body?.language === "string" && body.language.length <= 16 ? body.language as LanguageCode : undefined;
  const mode = coreMode();
  const switched = generationSwitch();
  const limits = readSpendLimits();
  if (mode === "core" && switched.state === "on" && !limits.ok) {
    return json({ error: "Geração indisponível", code: "unavailable" }, 503);
  }
  const named = providerForMode(mode);
  const price = limits.ok ? quoteCall(limits.limits, "avatar", named.provider, named.model) : null;
  const gate = realAvatarCall({
    role: actor.role,
    mode,
    generationOn: switched.state === "on",
    priceMinor: price ? price.minor : null,
  });
  if (gate.allow) {
    const { input, pollId } = avatarSubmission(prompt, language);
    const store = await avatarBuilds(actor.id);
    const existing = await store.find(pollId);
    if (existing) {
      const checked = await inspectBuild(actor.id, store, existing);
      if (!checked.retryable) return checked.response;
    }
    // The spend ledger reserves steps even on failure. Rotate both headers only
    // when taking a new claim, keeping the browser handle and wire body stable.
    const attempt = existing ? (existing.attempt ?? 1) + 1 : 1;
    const dryRun = existing ? (existing.dryRun ?? existing.coreId !== pollId) : await coreReportsDryRun();
    const coreBody = JSON.stringify(avatarGenerateBody({ ...input, dryRun }));
    const identity = coreAvatarIdentity(coreBody, attempt);
    const build: Build = {
      pollId, coreId: identity["x-request-id"], dryRun, startedAt: Date.now(), attempt,
    };
    const claimed = existing ? await store.replace(existing, build) : await store.claim(build);
    if (!claimed) return pending(build);

    const generate = async () => {
      const headers: Record<string, string> = { ...coreUserHeader(actor.id), ...identity };
      const adminToken = productEnv("ADMIN_TOKEN");
      if (adminToken) headers["x-animind-admin"] = adminToken;
      const startedAt = Date.now();
      const proxied = await proxyJson("/avatars", { method: "POST", headers, body: coreBody });
      const early = await proxied.clone().json().catch(() => null) as { id?: unknown; status?: unknown } | null;
      if (proxied.ok && (early?.status === "queued" || early?.status === "running") && typeof early.id === "string") {
        await store.replace(build, { ...build, coreId: early.id, transportFailure: false });
        return null;
      }
      const { result, transportFailure } = await avatarResponse(proxied, actor.id, startedAt, "POST");
      const coreId = "requestId" in result.body ? result.body.requestId : build.coreId;
      const saved = await store.replace(build, { ...build, coreId, transportFailure, result });
      return saved && !transportFailure ? result : null;
    };
    // The browser can leave as soon as the claim commits. Keep the synchronous API for other clients.
    if (req.headers.get("prefer") === "respond-async") {
      after(async () => { await generate(); });
      return pending(build);
    }
    const result = await generate();
    return result ? deliver(actor.id, result) : pending(build);
  }
  if (gate.code !== "core_off") {
    const error = gate.code === "disabled" ? "Geração desligada" : "Preço desta chamada não está publicado";
    return json({ error, code: gate.code }, 403);
  }
  const library = (await charactersFor(actor)).map((character) => ({
    id: character.id,
    ownerId: character.ownerId,
    name: character.name,
    status: character.status,
    catalog: character.catalog,
  }));
  const decision = decideAvatarRequest({
    ownerId: actor.id,
    generationEnabled: true,
    prompt,
    language,
    addedNames: strings(body?.addedNames, 4),
    selectedIds: strings(body?.selectedIds, 4),
    library,
    store: fileAvatarStore(),
    requestId: newId("req"),
  });
  if (!("jobs" in decision.body)) return json(decision.body, decision.status);
  const saved = decision.body as AvatarAttempt;
  const labeled = labelOfflineAttempt(saved);
  // 200 means the preview was delivered. The body stays blocked, with no provider call and no ready face.
  return json(labeled, labeled.fixture ? 200 : decision.status);
}
