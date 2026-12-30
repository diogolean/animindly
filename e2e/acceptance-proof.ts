export const ACCEPTANCE_PROJECTS = ["desktop", "mobile"] as const;

export const ACCEPTANCE_TITLES = [
  "health reports a usable mode",
  "login when credentials are set",
  "Einstein cards show a face, not Pending",
  "creates a character from a prompt",
  "monologue episode yields a playable video",
  "two-character dialogue episode yields a playable video",
  "library Einstein episode yields a playable video",
] as const;

export const TITLE_BOTH_EINSTEINS = "Einstein cards show a face, not Pending";
export const TITLE_CHARACTER = "creates a character from a prompt";
export const TITLE_EPISODE = "monologue episode yields a playable video";
export const TITLE_DIALOGUE = "two-character dialogue episode yields a playable video";
export const TITLE_EINSTEIN_EPISODE = "library Einstein episode yields a playable video";

export type AcceptanceTestRecord = {
  title: string;
  project: string;
  status: string;
  error: string | null;
};

export type AcceptanceEpisodeProof = {
  job_id: string;
  rigged: boolean[];
  mouths_measured: number;
  frame_qa_pass: boolean;
  duration_ms: number;
};

export type AcceptanceEpisodeRecord = AcceptanceEpisodeProof & {
  kind?: string;
};

export type AcceptanceProof = {
  base_url: string;
  tool: "playwright";
  passed: boolean;
  both_einsteins_visible: boolean;
  character_created: boolean;
  episode_created: boolean;
  dialogue_created: boolean;
  screenshots: string[];
  run_at: string;
  tests: AcceptanceTestRecord[];
  episodes: AcceptanceEpisodeProof[];
};

export function episodeQaHolds(episode: AcceptanceEpisodeProof | undefined): boolean {
  if (!episode) return false;
  if (!episode.job_id) return false;
  if (!Array.isArray(episode.rigged) || episode.rigged.length === 0) return false;
  if (!episode.rigged.every((value) => value === true)) return false;
  if (!(episode.mouths_measured > 0)) return false;
  if (episode.frame_qa_pass !== true) return false;
  return Number.isFinite(episode.duration_ms);
}

function episodeOfKind(episodes: AcceptanceEpisodeRecord[], kind: string): AcceptanceEpisodeRecord | undefined {
  return episodes.find((episode) => episode.kind === kind);
}

function proofEpisodes(episodes: AcceptanceEpisodeRecord[]): AcceptanceEpisodeProof[] {
  return episodes.map((episode) => ({
    job_id: episode.job_id,
    rigged: episode.rigged,
    mouths_measured: episode.mouths_measured,
    frame_qa_pass: episode.frame_qa_pass,
    duration_ms: episode.duration_ms,
  }));
}

export function titlePassedInBothProjects(tests: AcceptanceTestRecord[], title: string): boolean {
  return ACCEPTANCE_PROJECTS.every((project) =>
    tests.some((test) => test.title === title && test.project === project && test.status === "passed"),
  );
}

export function allTestsRanAndPassed(tests: AcceptanceTestRecord[]): boolean {
  for (const project of ACCEPTANCE_PROJECTS) {
    for (const title of ACCEPTANCE_TITLES) {
      const matches = tests.filter((test) => test.title === title && test.project === project);
      if (matches.length === 0) return false;
      if (matches.some((test) => test.status !== "passed")) return false;
    }
  }
  return tests.every((test) => test.status === "passed");
}

export function buildAcceptanceProof(input: {
  baseUrl: string;
  tests: AcceptanceTestRecord[];
  screenshots: string[];
  runAt: string;
  episodes?: AcceptanceEpisodeRecord[];
}): AcceptanceProof {
  const tests = input.tests.map((test) => ({
    title: test.title,
    project: test.project,
    status: test.status,
    error: test.error,
  }));
  const episodes = input.episodes ?? [];
  const monologueOk = episodeQaHolds(episodeOfKind(episodes, "monologue"));
  const dialogueOk = episodeQaHolds(episodeOfKind(episodes, "dialogue"));
  const einsteinOk = episodeQaHolds(episodeOfKind(episodes, "einstein"));
  return {
    base_url: input.baseUrl,
    tool: "playwright",
    passed: allTestsRanAndPassed(tests) && monologueOk && dialogueOk && einsteinOk,
    both_einsteins_visible: titlePassedInBothProjects(tests, TITLE_BOTH_EINSTEINS),
    character_created: titlePassedInBothProjects(tests, TITLE_CHARACTER),
    episode_created: titlePassedInBothProjects(tests, TITLE_EPISODE) && monologueOk,
    dialogue_created: titlePassedInBothProjects(tests, TITLE_DIALOGUE) && dialogueOk,
    screenshots: [...input.screenshots],
    run_at: input.runAt,
    tests,
    episodes: proofEpisodes(episodes),
  };
}

export function redactSecrets(text: string, secrets: Array<string | undefined>): string {
  let next = text;
  for (const secret of secrets) {
    const value = secret?.trim();
    if (!value) continue;
    next = next.split(value).join("[redacted]");
  }
  return next.replace(/\u001b\[[0-9;]*m/g, "");
}
