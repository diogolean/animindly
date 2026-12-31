import "server-only";
import { opaqueUserId } from "./accounts/opaque-user";
import { avatarBuildReason, avatarFailureCode } from "./avatar-core";
import { productEnv } from "./product-env";
import { spendFrame } from "./spend/context";
import { CORE_CHARACTER_TIMEOUT_MS } from "./spend/policy";

/**
 * Server-side bridge to the Omni-Engine core (products/animind_core). Keys never leave the server.
 *
 *   ANIMINDLY_CORE_URL   core base URL, e.g. http://127.0.0.1:8787 (older names: ANIMIND_CORE_URL, CORE_URL)
 *   ANIMINDLY_CORE_KEY   bearer token, same value as the core's CORE_API_KEY (older names: ANIMIND_CORE_KEY, CORE_API_KEY)
 *   ANIMINDLY_CORE_MOCK  "1" -> force the built-in mock even with a URL (older name: ANIMIND_CORE_MOCK)
 *
 * With neither a URL nor the explicit mock flag the API answers 503, so a
 * deploy can never silently ship the mock.
 */
const coreUrl = () => (productEnv("CORE_URL") || process.env.CORE_URL)?.trim().replace(/\/+$/, "") || null;
export const coreConfigured = () => Boolean(coreUrl());
const coreKey = () => productEnv("CORE_KEY") || process.env.CORE_API_KEY || "";

export type CoreMode = "core" | "mock" | "off";
export const coreMode = (): CoreMode => (productEnv("CORE_MOCK") === "1" ? "mock" : coreUrl() ? "core" : "off");

/** Paths whose result belongs to one account. Health and shared catalogs are not in this list. */
const OWNER_SCOPED = /^\/(render|plan|characters|character-jobs|preview|scenarios|jobs\/|files\/|personas\/|avatars|debates|aiwake)/;

export function coreUserHeader(userId: string | null | undefined): { "x-animind-user"?: string } {
  const id = opaqueUserId(userId);
  return id ? { "x-animind-user": id } : {};
}

function withOwner(path: string, headers: Headers): void {
  const pathOnly = path.split("?")[0] ?? path;
  if (!OWNER_SCOPED.test(pathOnly)) {
    headers.delete("x-animind-user");
    return;
  }
  const explicit = headers.get("x-animind-user");
  const id = opaqueUserId(explicit ?? spendFrame()?.userId);
  if (id) headers.set("x-animind-user", id);
  else headers.delete("x-animind-user");
}

function isCharacterBuild(path: string, init?: RequestInit) {
  return path === "/characters" && init?.method === "POST";
}

function isTimeout(error: unknown) {
  const name = (error as Error)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

export async function coreFetch(path: string, init?: RequestInit, forceCore = false): Promise<Response> {
  const base = coreUrl();
  if (!base || (!forceCore && coreMode() !== "core")) throw new Error("Core is not enabled");
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("content-type", "application/json");
  const key = coreKey();
  if (key) headers.set("authorization", `Bearer ${key}`);
  withOwner(path, headers);
  const frame = spendFrame();
  // A transport retry belongs to the same reservation, not a second paid job.
  if (frame?.requestId && init?.method === "POST") {
    headers.set("x-request-id", frame.requestId);
    headers.set("idempotency-key", frame.requestId);
  }
  const attempts = (frame?.maxRetries ?? 0) + 1;
  // Share one deadline across character transport attempts, not 285s per attempt.
  const buildDeadline = frame && isCharacterBuild(path, init) ? AbortSignal.timeout(CORE_CHARACTER_TIMEOUT_MS) : null;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    buildDeadline?.throwIfAborted();
    try {
      return await fetch(`${base}/v1${path}`, {
        ...init,
        headers,
        cache: "no-store",
        redirect: "error",
        signal: buildDeadline ?? (frame ? AbortSignal.timeout(frame.timeoutMs) : init?.signal),
      });
    } catch (error) {
      // A timed-out build may already have spent its key. Never reserve a retry for it.
      buildDeadline?.throwIfAborted();
      if (buildDeadline && isTimeout(error)) throw error;
      lastError = error;
      if (!frame || attempt === attempts - 1) throw error;
      const allowed = frame.allowRetry ? await frame.allowRetry() : false;
      if (!allowed) throw error;
      frame.noteRetry(attempt + 1);
    }
  }
  throw lastError;
}

/** Rewrite individual JSON strings, not fragments of prompts or script lines. */
function fileUrl(value: string) {
  const file = value.match(/^(?:https?:\/\/[^\s?#]+?)?\/v1\/files\/([^\s?#]+)(?:[?#].*)?$/);
  return file ? `/api/files/${file[1]}` : value;
}

const spendCodes = new Set([
  "disabled", "approval", "credential", "budget", "request_budget", "rate", "busy",
  "over_cap", "price_unavailable", "unavailable", "ledger", "timeout", "spend_cap",
]);

/** FastAPI sends `detail: "spend:..."`; a background job can fail with the same block. */
const coreRejectionCodes: Record<string, true> = {
  admin: true,
  login: true,
  user: true,
  "not found": true,
  "job not found": true,
  dry_run_disabled: true,
  unavailable: true,
  disabled: true,
};

function failureCode(body: Record<string, unknown>, fallback: string) {
  const detail = body.detail;
  const nested = typeof detail === "object" && detail !== null && "code" in detail && typeof detail.code === "string"
    ? detail.code
    : null;
  for (const value of [body.code, nested, detail, body.error]) {
    if (typeof value !== "string") continue;
    const code = value.replace(/^spend:/, "");
    if (spendCodes.has(code)) return code;
    if (coreRejectionCodes[code]) return code;
    if (code === "preview missing") return "video_missing";
  }
  return fallback;
}

/** Proxy one JSON call to the core, rewriting file URLs. Network errors become 502. */
export async function proxyJson(path: string, init?: RequestInit, forceCore = false): Promise<Response> {
  const avatar = path === "/avatars" || (path.startsWith("/avatars/") && path !== "/avatars/plan");
  const startedAt = Date.now();
  try {
    const r = await coreFetch(path, init, forceCore);
    const secrets = [coreKey(), productEnv("ADMIN_TOKEN")];
    if (!r.ok) {
      const error = await r.json().catch(() => null);
      if (path === "/avatars" || path === "/characters") {
        const reason = avatarBuildReason(error?.detail);
        if (reason && !secrets.some((secret) => secret && reason.includes(secret))) {
          const code = "avatar_build_failed";
          console.warn(JSON.stringify({ coreStatus: r.status, code, durationMs: Date.now() - startedAt, reason }));
          return json({ code, reason }, r.status);
        }
      }
      if (avatar) return json({ code: avatarFailureCode(error) }, r.status);
      if (isCharacterBuild(path, init) && r.status === 504) {
        return json({ error: "Tempo esgotado", code: "core_timed_out" }, 504);
      }
      const fallback = r.status === 402 ? "budget" : r.status === 401 ? "credential" : "core_error";
      return json({ error: `Erro do núcleo ${r.status}`, code: failureCode(error ?? {}, fallback) }, r.status);
    }
    // Provider exception messages and diagnostics can contain private request data.
    const data = JSON.parse(await r.text(), (field, value) => {
      if (/^(authorization|api_?key|token|generatorNote|x-animind-admin)$/i.test(field)) return undefined;
      if (typeof value !== "string") return value;
      let safe = fileUrl(value);
      for (const secret of secrets) {
        if (secret && safe.includes(secret)) safe = safe.replaceAll(secret, "[redacted]");
      }
      return safe;
    }) as Record<string, unknown>;
    if ((path === "/render" || path.startsWith("/jobs/")) && data.status === "failed") {
      data.code = failureCode(data, "render_failed");
      delete data.error;
      delete data.detail;
    }
    return json(data, r.status);
  } catch (e) {
    if (avatar && e instanceof SyntaxError) return json(null, 200);
    const timeout = isTimeout(e);
    if (avatar) return json({ code: timeout ? "core_timed_out" : "core_unavailable", transportFailure: true }, timeout ? 504 : 502);
    if (timeout) return json({ error: "Tempo esgotado", code: "core_timed_out" }, 504);
    return json({ error: "Núcleo indisponível", code: "core_unavailable" }, 502);
  }
}

export const json = (data: unknown, status = 200) => Response.json(data, { status });

export const coreOff = () =>
  json({ error: "Núcleo não configurado: defina ANIMINDLY_CORE_URL (ou ANIMINDLY_CORE_MOCK=1 em dev)", code: "core_unconfigured" }, 503);
