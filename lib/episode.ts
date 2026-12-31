import { ApiError, createCharacter, resolveScenario, startRender, waitJob } from "./api";
import type { Character, CreationPlan, RenderJob, ScenarioResolution, VideoFormat, VoiceCatalog } from "./contract";

type EpisodeOptions = {
  plan: CreationPlan;
  format: VideoFormat;
  automatic: boolean;
  catalog: VoiceCatalog;
  libraryRig?: Character | null;
  signal?: AbortSignal;
  onCharacter: (index: number, character?: Character) => void;
  onScene: (scene?: ScenarioResolution) => void;
  onJob: (job: RenderJob) => void;
};

/** Keep explicit choices; prefer distinct voices even in locales with only one of a gender. */
function castVoices(drafts: CreationPlan["characters"], { voices }: VoiceCatalog) {
  const used = new Set(drafts.map((draft) => draft.voiceId).filter(Boolean));
  return drafts.map(({ gender, voiceId }) => {
    const explicit = voices.find((voice) => voice.id === voiceId);
    const matching = voices.filter((voice) => voice.gender === (gender ?? "male"));
    const picked = explicit ?? matching.find((voice) => !used.has(voice.id))
      ?? voices.find((voice) => !used.has(voice.id)) ?? matching[0] ?? voices[0];
    if (!picked) return null;
    used.add(picked.id);
    return { voice: picked.id, label: picked.label, auto: !explicit };
  });
}

const foldName = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Validated packs. A debate with these names must not start a paid image call. */
export function packIdForName(name: string): string | null {
  const words = new Set(foldName(name).split(/[^a-z0-9]+/).filter(Boolean));
  if (words.has("charge") || words.has("caricature") || words.has("caricatura")) return null;
  if (words.has("newton")) return "isaac_newton";
  if (words.has("einstein")) return "albert_einstein";
  return null;
}

function sameCastName(left: string, right: string) {
  const pack = packIdForName(left);
  return foldName(left) === foldName(right) || (pack !== null && pack === packIdForName(right));
}

async function libraryCharacter(name: string, signal?: AbortSignal): Promise<Character | null> {
  try {
    const listed = await fetch("/api/library", { signal, cache: "no-store" });
    if (!listed.ok) return null;
    const body = (await listed.json()) as { characters?: { id?: string; name?: string }[] };
    const hit = (body.characters ?? []).find((item) => item.id && item.name && sameCastName(item.name, name));
    if (!hit?.id) return null;
    const detail = await fetch(`/api/library/${encodeURIComponent(hit.id)}`, { signal, cache: "no-store" });
    if (!detail.ok) return null;
    const payload = (await detail.json()) as { rig?: Character | null };
    if (!payload.rig?.views) return null;
    return { ...payload.rig, id: packIdForName(name) ?? payload.rig.id ?? hit.id, name, status: "ready" };
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

/** One click, one render. Each paid POST gets its own server reservation, in order. */
export async function generateEpisode(options: EpisodeOptions) {
  const { plan, automatic, format, libraryRig, signal } = options;
  const solo = plan.mode === "monologue";
  const drafts = solo ? plan.characters.slice(0, 1) : plan.characters;
  if (drafts.length < (solo ? 1 : 2)) throw new ApiError(400, "cast_incomplete", "");
  const characters: Character[] = [];
  for (const [index, draft] of drafts.entries()) {
    options.onCharacter(index);
    const name = draft.name.trim();
    const reused = index === 0 && libraryRig ? { ...libraryRig, name } : await libraryCharacter(name, signal);
    const character = reused ?? (packIdForName(name)
      ? null
      : await createCharacter({
        name,
        source: { kind: "prompt", prompt: draft.prompt.trim() },
        characterType: plan.characterType,
        artStyle: plan.artStyle,
        gender: draft.gender,
        voiceId: draft.voiceId,
      }, signal));
    if (!character?.id || !character.name || character.generator === "mock") throw new ApiError(502, "character_unavailable", "");
    characters.push(character);
    options.onCharacter(index, character);
  }

  options.onScene();
  const scenarioRequest = { ...plan.scenarioRequest, characterNames: characters.map(({ name }) => name) };
  const scene = await resolveScenario(scenarioRequest, signal);
  options.onScene(scene);
  const job = await startRender({
    characters,
    template: solo ? (plan.objective === "ensinar" ? "lesson" : "solo") : "debate",
    scenario: scene.scenario,
    scenarioRequest,
    topic: plan.topic,
    scriptPrompt: plan.prompt,
    tone: plan.tone,
    objective: plan.objective,
    narrative: plan.mode === "debate" ? "debate" : plan.mode === "dialogue" ? "historia" : plan.objective === "ensinar" ? "aula" : "direto",
    targetDurationSec: plan.duration,
    configurationSource: automatic ? "automatic" : "manual",
    language: plan.language,
    voices: castVoices(drafts, options.catalog),
    format,
    personaMode: "quick",
    style: plan.artStyle,
  }, signal);
  return waitJob(job, options.onJob, signal);
}

/** animind_core/render.py publishes fractions: writing, TTS + visemes, then frame rendering. */
export function episodeStage(job: RenderJob) {
  if (job.status === "queued") return "statusQueued";
  if (job.progress < 0.1) return "statusScript";
  if (job.progress < 0.55) return "statusVoices";
  return "statusRendering";
}
