/** Shared Aiwake request rules. Safe for the browser and the server. */

export const AIWAKE_FORMATS = ["debate", "battle", "rap_battle"] as const;
export type AiwakeFormat = (typeof AIWAKE_FORMATS)[number];

/** Formats the Aiwake engine can run today. Rap battle is not one of them. */
export const AIWAKE_LIVE_FORMATS = ["debate", "battle"] as const;
export type AiwakeLiveFormat = (typeof AIWAKE_LIVE_FORMATS)[number];

export const AIWAKE_CORE_CONTRACT = {
  create: "POST /v1/aiwake/jobs",
  poll: "GET /v1/aiwake/jobs/{id}",
  run: "POST /v1/internal/aiwake-jobs/{id}/run",
} as const;

export interface AiwakeCastMember {
  id: string;
  name: string;
  kind: "library" | "catalog";
}

export interface AiwakeLine {
  speaker: 0 | 1;
  name: string;
  text: string;
  beat: string;
}

export interface AiwakeJobResult {
  format: AiwakeLiveFormat;
  theme: string;
  language: "pt-BR" | "en-US";
  characters: AiwakeCastMember[];
  script: AiwakeLine[];
  videoUrl: string | null;
  writer: "mock" | "deepseek" | "unconfigured";
  live: boolean;
  episode: "script" | "video";
  model?: string;
}

export interface AiwakeJobCost {
  costCents: number | null;
  currency: string | null;
  source?: "reported" | "estimated" | null;
}

export interface AiwakeJob {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "partial";
  progress: number;
  stage?: "script" | "voices" | "episode";
  result?: AiwakeJobResult;
  code?: string;
  reason?: string;
  error?: string;
  heartbeatAt?: number;
  cost?: AiwakeJobCost;
  core?: "mock" | "pending" | "core";
}

export interface AiwakeRequest {
  characters: AiwakeCastMember[];
  theme: string;
  format: AiwakeLiveFormat;
  language: "pt-BR" | "en-US";
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,'’:-]{0,79}$/u;
const LEAK = /@|\\|users\/|api[_-]?key|secret/i;

export function isAiwakeFormat(value: unknown): value is AiwakeFormat {
  return typeof value === "string" && (AIWAKE_FORMATS as readonly string[]).includes(value);
}

export function isLiveAiwakeFormat(value: unknown): value is AiwakeLiveFormat {
  return value === "debate" || value === "battle";
}

export function readAiwakeRequest(body: unknown): { request: AiwakeRequest } | { error: string; code: string } {
  if (!body || typeof body !== "object") return { error: "JSON inválido", code: "invalid_json" };
  const raw = body as Record<string, unknown>;
  if (raw.format === "rap_battle") return { error: "Rap battle ainda não existe no Aiwake", code: "format_unsupported" };
  if (!isLiveAiwakeFormat(raw.format)) return { error: "Formato inválido", code: "invalid_format" };
  const theme = typeof raw.theme === "string" ? raw.theme.trim() : "";
  if (!theme || theme.length > 200 || LEAK.test(theme)) return { error: "Tema inválido", code: "invalid_theme" };
  const language = raw.language === "en-US" || raw.language === "pt-BR" ? raw.language : null;
  if (!language) return { error: "Idioma inválido", code: "invalid_language" };
  if (!Array.isArray(raw.characters) || raw.characters.length !== 2) {
    return { error: "Escolha dois personagens", code: "cast_incomplete" };
  }
  const characters: AiwakeCastMember[] = [];
  for (const item of raw.characters) {
    if (!item || typeof item !== "object") return { error: "Personagem inválido", code: "invalid_cast" };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const kind = row.kind === "library" || row.kind === "catalog" ? row.kind : null;
    if (!ID.test(id) || !NAME.test(name) || !kind || LEAK.test(name)) {
      return { error: "Personagem inválido", code: "invalid_cast" };
    }
    characters.push({ id, name, kind });
  }
  if (characters[0]!.id === characters[1]!.id) return { error: "Escolha dois personagens diferentes", code: "cast_incomplete" };
  return { request: { characters, theme, format: raw.format, language } };
}

export function mockAiwakeScript(request: AiwakeRequest): AiwakeLine[] {
  const [left, right] = request.characters;
  const a = left!.name;
  const b = right!.name;
  const theme = request.theme;
  const battle = request.format === "battle";
  const pt = request.language === "pt-BR";
  const lines: Array<[0 | 1, string, string]> = pt
    ? battle
      ? [
          [0, "abertura", `${b}, ${theme}: você ataca ou só posa?`],
          [1, "confronto", `${a}, pose é o que sobra quando falta argumento.`],
          [0, "confronto", `Argumento? Então defenda ${theme} sem fugir.`],
          [1, "virada", `Fugir é repetir ${theme} como slogan.`],
          [0, "fechamento", `Slogan ou não, o público viu quem respondeu.`],
          [1, "fechamento", `Viu. E eu ainda estou de pé.`],
        ]
      : [
          [0, "abertura", `${b}, ${theme}: por onde você começa?`],
          [1, "tese", `Começo pelo que ${theme} exige de nós dois.`],
          [0, "réplica", `Exige o quê, exatamente?`],
          [1, "réplica", `Exige uma definição, ${a}, não um palpite.`],
          [0, "virada", `Definição sem teste vira opinião.`],
          [1, "fechamento", `Então teste. Eu espero a sua.`],
        ]
    : battle
      ? [
          [0, "abertura", `${b}, ${theme}: are you attacking, or only posing?`],
          [1, "confronto", `${a}, a pose is what is left when the argument is gone.`],
          [0, "confronto", `Then defend ${theme} without walking away.`],
          [1, "virada", `Walking away is repeating ${theme} as a slogan.`],
          [0, "fechamento", `Slogan or not, the room saw who answered.`],
          [1, "fechamento", `It did. And I am still standing.`],
        ]
      : [
          [0, "abertura", `${b}, ${theme}: where do you start?`],
          [1, "tese", `I start with what ${theme} asks of both of us.`],
          [0, "réplica", `Asks what, exactly?`],
          [1, "réplica", `A definition, ${a}, not a guess.`],
          [0, "virada", `A definition with no test is only an opinion.`],
          [1, "fechamento", `Then test it. I will wait for yours.`],
        ];
  return lines.map(([speaker, beat, text]) => ({
    speaker,
    name: speaker === 0 ? a : b,
    text,
    beat,
  }));
}
