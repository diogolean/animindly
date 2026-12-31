import type {
  Character,
  CharacterPreview,
  CharacterPreviewRequest,
  CreationPlan,
  CreationPlanRequest,
  AvatarAttempt,
  CreateCharacterRequest,
  DeepStatus,
  LanguageCode,
  RenderJob,
  RenderRequest,
  ScenarioRequest,
  ScenarioResolution,
  ToneCatalog,
  VoiceCatalog,
} from "./contract";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const data = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!r.ok) throw new ApiError(r.status, data?.code || (r.status === 402 ? "budget" : r.status === 504 ? "timeout" : "request"), data?.error ?? "");
  return data as T;
}

export async function createCharacter(body: CreateCharacterRequest, signal?: AbortSignal): Promise<Character> {
  const started = await call<Character | { id: string; status: string }>("/api/characters", { method: "POST", body: JSON.stringify(body), signal });
  if (started.status !== "queued" || !started.id) return started as Character;
  const deadline = AbortSignal.timeout(15 * 60_000);
  const pollSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  for (;;) {
    if (signal?.aborted) throw new ApiError(0, "cancelled", "cancelled");
    let job: { id?: string; status?: string; result?: Character; code?: string; error?: string };
    try {
      job = await call(`/api/character-jobs/${encodeURIComponent(started.id)}`, { signal: pollSignal, cache: "no-store" });
    } catch (error) {
      if (deadline.aborted) throw new ApiError(504, "timeout", "");
      throw error;
    }
    if (job.status === "failed") throw new ApiError(502, job.code || "character_failed", job.error ?? "");
    if (job.status === "done" && job.result?.id) return job.result;
    if (job.status !== "queued" && job.status !== "running") throw new ApiError(502, "invalid_job", "");
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

export const createPreview = (body: CharacterPreviewRequest) =>
  call<CharacterPreview>("/api/preview", { method: "POST", body: JSON.stringify(body) });

export const startRender = (body: RenderRequest, signal?: AbortSignal) => call<RenderJob>("/api/render", { method: "POST", body: JSON.stringify(body), signal });

export const planCreation = (body: CreationPlanRequest) =>
  call<CreationPlan>("/api/plan", { method: "POST", body: JSON.stringify(body) });

export async function requestAvatarBatch(body: {
  prompt: string;
  language?: LanguageCode;
  addedNames?: string[];
  selectedIds?: string[];
}, signal?: AbortSignal): Promise<AvatarAttempt> {
  const response = await fetch("/api/avatars", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as Partial<AvatarAttempt> & { error?: string; code?: string };
  if (!Array.isArray(data.jobs)) throw new ApiError(response.status, data.code ?? "", data.error ?? "");
  return data as AvatarAttempt;
}

/** Reloads one attempt. A 404 is an empty poll, not a new job. */
export async function readAvatarAttempt(path: string, signal?: AbortSignal): Promise<AvatarAttempt | null> {
  const response = await fetch(path, { method: "GET", signal, cache: "no-store" });
  const data = await response.json().catch(() => null) as Partial<AvatarAttempt> | null;
  if (!response.ok || !data || !Array.isArray(data.jobs)) return null;
  return data as AvatarAttempt;
}

export const getTones = () => call<ToneCatalog>("/api/tones");

export const getVoices = (language: LanguageCode) =>
  call<VoiceCatalog>(`/api/voices?${new URLSearchParams({ lang: language })}`);

export const resolveScenario = (body: ScenarioRequest, signal?: AbortSignal) =>
  call<ScenarioResolution>("/api/scenarios", { method: "POST", body: JSON.stringify(body), signal });

export const deepStatus = (name: string) => call<DeepStatus>(`/api/personas/deep?${new URLSearchParams({ name, lang: "pt-BR" })}`);

export const startDeep = (name: string) => call<DeepStatus>("/api/personas/deep", { method: "POST", body: JSON.stringify({ name, lang: "pt-BR" }) });

export const getJob = (id: string, signal?: AbortSignal) => call<RenderJob>(`/api/jobs/${encodeURIComponent(id)}`, { signal, cache: "no-store" });

export async function waitJob(job: string | RenderJob, onProgress: (j: RenderJob) => void, signal?: AbortSignal) {
  const id = typeof job === "string" ? job : job?.id;
  if (!id) throw new ApiError(502, "invalid_job", "");
  const deadline = AbortSignal.timeout(30 * 60_000);
  const pollSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let current = typeof job === "string" ? null : job;
  for (;;) {
    if (signal?.aborted) throw new ApiError(0, "cancelled", "cancelled");
    if (!current) {
      try {
        current = await getJob(id, pollSignal);
      } catch (error) {
        if (deadline.aborted) throw new ApiError(504, "timeout", "");
        if (error instanceof ApiError && error.status === 404) throw new ApiError(404, "invalid_job", "");
        throw error;
      }
    }
    if (current?.id !== id) throw new ApiError(502, "invalid_job", "");
    if (current.status === "failed") throw new ApiError(0, current.code || "render_failed", "");
    if (current.status === "done") {
      const result = current.result;
      if (!id.startsWith("mock_") && !/^\/api\/files\/[\w./~-]+\.mp4$/i.test(result?.videoUrl ?? "")) {
        throw new ApiError(502, "video_missing", "");
      }
      if (!Array.isArray(result?.script) || !Array.isArray(result.characters)) throw new ApiError(502, "invalid_job", "");
      return { ...current, result };
    }
    if (current.status !== "queued" && current.status !== "running") throw new ApiError(502, "invalid_job", "");
    onProgress(current);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    current = null;
  }
}

/** Window event: the core’s capabilities may have changed (e.g. Gemini art fell back to mock), re-read /api/health. */
export const HEALTH_EVENT = "animind:health";
