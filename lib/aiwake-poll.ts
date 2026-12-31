import type { AiwakeJob } from "./aiwake";

/** First poll waits 1s. Each later wait grows by 1s, up to 5s. */
export const AIWAKE_POLL_MIN_MS = 1000;
export const AIWAKE_POLL_STEP_MS = 1000;
export const AIWAKE_POLL_MAX_MS = 5000;
export const AIWAKE_POLL_LIMIT_MS = 6 * 60 * 1000;

const TERMINAL = new Set(["done", "failed", "partial"]);

export function nextAiwakePollDelay(attempt: number): number {
  const step = Math.max(0, Math.floor(attempt));
  return Math.min(AIWAKE_POLL_MAX_MS, AIWAKE_POLL_MIN_MS + step * AIWAKE_POLL_STEP_MS);
}

export type AiwakePollResult =
  | { ok: true; job: AiwakeJob }
  | { ok: false; code: string; job?: AiwakeJob };

export async function pollAiwakeJob(
  id: string,
  options: {
    fetchJob?: (id: string) => Promise<Response>;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    onUpdate?: (job: AiwakeJob) => void;
    limitMs?: number;
  } = {},
): Promise<AiwakePollResult> {
  const fetchJob = options.fetchJob ?? ((jobId: string) => fetch(`/api/aiwake-jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" }));
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const limitMs = options.limitMs ?? AIWAKE_POLL_LIMIT_MS;
  const started = now();
  let attempt = 0;
  let last: AiwakeJob | undefined;

  while (now() - started < limitMs) {
    let response: Response;
    try {
      response = await fetchJob(id);
    } catch {
      if (now() - started >= limitMs) break;
      await sleep(nextAiwakePollDelay(attempt));
      attempt += 1;
      continue;
    }
    const body = (await response.json().catch(() => null)) as AiwakeJob | { code?: string } | null;
    if (!response.ok || !body || !("status" in body)) {
      const code = body && "code" in body && typeof body.code === "string" ? body.code : "request_failed";
      return { ok: false, code, job: last };
    }
    last = body;
    options.onUpdate?.(body);
    if (TERMINAL.has(body.status)) return { ok: true, job: body };
    if (now() - started >= limitMs) break;
    await sleep(nextAiwakePollDelay(attempt));
    attempt += 1;
  }
  return { ok: false, code: last ? "timeout" : "network", job: last };
}
