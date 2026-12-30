import { expect, type Page } from "@playwright/test";

export type AcceptanceEpisodeKind = "monologue" | "dialogue" | "einstein";

export type AcceptanceEpisodeProof = {
  job_id: string;
  rigged: boolean[];
  mouths_measured: number;
  frame_qa_pass: boolean;
  duration_ms: number;
};

export type AcceptanceEpisodeRecord = AcceptanceEpisodeProof & {
  kind: AcceptanceEpisodeKind;
};

type JobPayload = {
  id?: unknown;
  status?: unknown;
  result?: {
    rigged?: unknown;
    durationMs?: unknown;
    frameQa?: {
      mouthsMeasured?: unknown;
      pass?: unknown;
    };
  };
};

export function watchBrowserJobs(page: Page) {
  const finished: JobPayload[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    pending.push((async () => {
      try {
        if (response.request().method() !== "GET") return;
        const pathname = new URL(response.url()).pathname;
        if (!/^\/api\/jobs\/[^/]+$/.test(pathname)) return;
        if (!response.ok()) return;
        const body = (await response.json()) as JobPayload;
        if (body?.status === "done") finished.push(body);
      } catch {
        // The studio may abort an in-flight poll; the next done payload still counts.
      }
    })());
  });
  return {
    async lastDone(): Promise<JobPayload | null> {
      await Promise.all(pending);
      return finished.at(-1) ?? null;
    },
  };
}

export async function readJobFromBrowser(page: Page, jobId: string): Promise<JobPayload> {
  return page.evaluate(async (id) => {
    const response = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
    return response.json();
  }, jobId);
}

export function episodeFromJob(job: JobPayload, kind: AcceptanceEpisodeKind): AcceptanceEpisodeRecord {
  const jobId = typeof job.id === "string" ? job.id : "";
  const rigged = Array.isArray(job.result?.rigged) ? job.result.rigged.map((value) => value === true) : [];
  const mouths = job.result?.frameQa?.mouthsMeasured;
  const pass = job.result?.frameQa?.pass;
  const duration = job.result?.durationMs;
  return {
    kind,
    job_id: jobId,
    rigged,
    mouths_measured: typeof mouths === "number" ? mouths : Number.NaN,
    frame_qa_pass: pass === true,
    duration_ms: typeof duration === "number" ? duration : Number.NaN,
  };
}

export function episodeQaHolds(episode: AcceptanceEpisodeProof | undefined): boolean {
  if (!episode) return false;
  if (!episode.job_id) return false;
  if (!Array.isArray(episode.rigged) || episode.rigged.length === 0) return false;
  if (!episode.rigged.every((value) => value === true)) return false;
  if (!(episode.mouths_measured > 0)) return false;
  if (episode.frame_qa_pass !== true) return false;
  return Number.isFinite(episode.duration_ms);
}

export function assertFinishedEpisodeJob(job: JobPayload | null, kind: AcceptanceEpisodeKind): AcceptanceEpisodeRecord {
  expect(job, `${kind} finished job from GET /api/jobs/<id>`).toBeTruthy();
  const payload = job ?? {};
  expect(payload.status, `${kind} job status`).toBe("done");
  const record = episodeFromJob(payload, kind);
  expect(record.job_id, `${kind} job id`).toBeTruthy();
  expect(Array.isArray(payload.result?.rigged), `${kind} result.rigged`).toBeTruthy();
  expect(record.rigged.length, `${kind} result.rigged length`).toBeGreaterThan(0);
  expect(record.rigged.every((value) => value === true), `${kind} result.rigged ${JSON.stringify(payload.result?.rigged)}`).toBeTruthy();
  expect(record.mouths_measured, `${kind} result.frameQa.mouthsMeasured`).toBeGreaterThan(0);
  expect(payload.result?.frameQa?.pass, `${kind} result.frameQa.pass`).toBe(true);
  expect(record.duration_ms, `${kind} result.durationMs`).toBeGreaterThan(0);
  return record;
}

export function proofEpisode(record: AcceptanceEpisodeRecord): AcceptanceEpisodeProof {
  return {
    job_id: record.job_id,
    rigged: record.rigged,
    mouths_measured: record.mouths_measured,
    frame_qa_pass: record.frame_qa_pass,
    duration_ms: record.duration_ms,
  };
}
