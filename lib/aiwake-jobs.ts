import "server-only";
import { loadMockJob, newMockJobId, saveMockJob } from "./mock-jobs";
import { mockAiwakeScript, type AiwakeJob, type AiwakeRequest } from "./aiwake";

const RUN_MS = 2400;

interface StoredAiwake {
  kind: "aiwake";
  request: AiwakeRequest;
}

function stored(value: unknown): value is StoredAiwake {
  return Boolean(value && typeof value === "object" && (value as StoredAiwake).kind === "aiwake");
}

export async function mockCreateAiwakeJob(request: AiwakeRequest, userId: string): Promise<AiwakeJob> {
  const id = newMockJobId();
  await saveMockJob({ id, userId, createdAt: Date.now(), request: { kind: "aiwake", request } });
  return { id, status: "queued", progress: 0, stage: "script", core: "mock" };
}

export async function mockGetAiwakeJob(id: string, userId: string): Promise<AiwakeJob | null> {
  const record = await loadMockJob(id);
  if (!record || record.userId !== userId || !stored(record.request)) return null;
  const elapsed = Date.now() - record.createdAt;
  const progress = Math.min(1, elapsed / RUN_MS);
  if (progress < 1) {
    const stage = progress < 0.34 ? "script" : progress < 0.67 ? "voices" : "episode";
    return {
      id,
      status: progress < 0.12 ? "queued" : "running",
      progress: Math.round(progress * 100) / 100,
      stage,
      core: "mock",
    };
  }
  const request = record.request.request;
  return {
    id,
    status: "done",
    progress: 1,
    stage: "episode",
    core: "mock",
    result: {
      format: request.format,
      theme: request.theme,
      language: request.language,
      characters: request.characters,
      script: mockAiwakeScript(request),
      videoUrl: null,
      writer: "mock",
      live: false,
      episode: "script",
    },
  };
}
