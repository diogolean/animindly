import type { CreationMode, CreationPlan, CreationPlanCharacter, LanguageCode, VoiceGender } from "./contract";
import { inferAutoConfig } from "./auto-config";
import { fixturePersona } from "./persona-sheet";

const fold = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const titleCase = (value: string) =>
  value
    .trim()
    .replace(/^(?:o|a|um|uma)\s+/i, "")
    .replace(/\s+/g, " ")
    .slice(0, 60)
    .replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());

function inferMode(prompt: string, names: string[]): CreationMode {
  const text = fold(prompt);
  if (/\b(monologue|monologo)\b/.test(text)) return "monologue";
  if (/\b(debate|debates|debatem|debatendo|debater|debating|vs|versus|contra|confronto)\b/.test(text)) return "debate";
  if (names.length > 1 || /\b(conversa|conversando|dialogo|entrevista|dialogue|conversation|interview|(?:two|2) (?:characters|people|speakers)|(?:dois|duas|2) (?:personagens|pessoas))\b/.test(text)) return "dialogue";
  return "monologue";
}

function namedCharacters(prompt: string): string[] {
  // Split the cast before the topic so "Ada explains sound and light" stays solo.
  const prefix = /^(?:(?:create|write|make|crie|escreva)\s+)?(?:(?:a|um|uma)\s+)?(?:debate|conversa|di[aá]logo|conversation|dialogue|monologue|mon[oó]logo|(?:two|2) characters|dois personagens)\b[:\s-]*(?:(?:between|entre|with|com|de|do|da|by|from|of)\s+)?/i;
  const subject = prompt.replace(prefix, "").replace(/^.*?\b(?:between|entre)\s+/i, "");
  const cast = subject.split(/\b(?:sobre|about|on|in|em|debatendo|debatem|debating|discutindo|discutem|discuss(?:ing)?|conversando|conversam|falando|fala|explica|ensina|conta|reflete|explains?|teaches|teach|talks?|talking|speaking|says?|gives|monologue|mon[oó]logo)\b|[,:;!?]/i, 1)[0].trim();
  const pair = cast.replace(/\s+debates?\b.*$/i, "").split(/\s+(?:and|e|versus|vs\.?|contra|com|with|&)\s+/i);
  if (pair.length > 1) return pair.slice(0, 2).map(titleCase).filter(Boolean);
  const debate = cast.match(/^(.+?)\s+debates?\s+(.+)$/i);
  if (debate) return [titleCase(debate[1]), titleCase(debate[2])];
  if (!cast || /^(?:(?:two|2) (?:people|speakers|characters)|(?:dois|duas|2) (?:personagens|pessoas))$/i.test(cast)) return [];
  return [titleCase(cast.replace(/[.]+$/, ""))].filter(Boolean);
}

function inferTopic(prompt: string): string {
  const match = prompt.match(/\b(?:sobre|about|on|debatendo|discutindo|explicando|discuss|explains?)\s+(.+?)[.!?]*$/i);
  return (match?.[1] ?? prompt).trim().slice(0, 160);
}

export function inferLanguage(prompt: string): LanguageCode {
  if (/[\u3040-\u30ff]/u.test(prompt)) return "ja-JP";
  if (/[\uac00-\ud7af]/u.test(prompt)) return "ko-KR";
  if (/[\u4e00-\u9fff]/u.test(prompt)) return "zh-CN";
  if (/[\u0600-\u06ff]/u.test(prompt)) return "ar-SA";
  if (/[\u0590-\u05ff]/u.test(prompt)) return "he-IL";
  if (/[\u0e00-\u0e7f]/u.test(prompt)) return "th-TH";
  if (/[\u0900-\u097f]/u.test(prompt)) return "hi-IN";
  if (/[\u0370-\u03ff]/u.test(prompt)) return "el-GR";
  if (/[\u0400-\u04ff]/u.test(prompt)) return "ru-RU";
  const text = fold(prompt);
  const portugueseSignals = text.match(/\b(uma|entre|e|o|a|sobre|debatendo|conversa|personagem|fala|temas|biblicos|morte|ensina|com)\b/g)?.length ?? 0;
  if (portugueseSignals >= 2 || /[ãõçâêô]/i.test(prompt) || /\b(mon[oó]logo|personagens|debatem)\b/i.test(prompt)) return "pt-BR";
  if (/\b(between|monologue|about|two characters)\b/.test(text)) return "en-US";
  if (/\b(una|entre|sobre|habla|conversacion|personaje|ensenar|con)\b/.test(text) || /[ñ¿¡]/.test(prompt)) return "es-ES";
  if (/\b(une|entre|avec|parle|conversation|personnage|enseigne|sur)\b/.test(text)) return "fr-FR";
  if (/\b(eine|zwischen|spricht|gesprach|figur|lehrt|uber|mit)\b/.test(text)) return "de-DE";
  if (/\b(una|tra|parla|conversazione|personaggio|insegna|sulla)\b/.test(text)) return "it-IT";
  return "en-US";
}

function inferGender(name: string, prompt: string): VoiceGender {
  const text = fold(`${name} ${prompt}`);
  return /\b(mulher|menina|garota|rainha|mae|avo|feminina|female|woman|girl|maria|marie|curie|luna|ana|eva)\b/.test(text) ? "female" : "male";
}

export function inferCreationPlan(rawPrompt: string, requestedLanguage?: LanguageCode): CreationPlan {
  const prompt = rawPrompt.trim().replace(/\s+/g, " ").slice(0, 1200);
  const language = requestedLanguage ?? inferLanguage(prompt);
  const names = namedCharacters(prompt);
  const mode = inferMode(prompt, names);
  const defaults = language === "pt-BR"
    ? (mode === "monologue" ? ["Personagem principal"] : ["Personagem 1", "Personagem 2"])
    : (mode === "monologue" ? ["Main character"] : ["Character 1", "Character 2"]);
  const cast = defaults.map((fallback, index) => names[index] || fallback);
  const sheets = cast.map((name) => fixturePersona(name));
  const personaSheets = sheets.filter((sheet) => sheet.found);
  const characters: CreationPlanCharacter[] = cast.map((name, index) => {
    const sheet = sheets[index];
    const directed = sheet?.found && sheet.wikiquote
      ? `${sheet.name}. Use only the verified quotes at ${sheet.wikiquote}. Scene: ${prompt}`
      : language === "pt-BR"
        ? `${name}, coerente com esta criação: ${prompt}`
        : `${name}, consistent with this creation: ${prompt}`;
    return {
      name,
      prompt: directed.slice(0, 600),
      gender: inferGender(name, cast.length === 1 ? prompt : ""),
    };
  });
  const topic = inferTopic(prompt);
  const automatic = inferAutoConfig({
    mode: mode === "monologue" ? "monologue" : "dialogue",
    characterNames: cast,
    characterPrompts: characters.map((character) => character.prompt),
    topic,
    scriptPrompt: prompt,
  });
  return {
    prompt,
    language,
    mode,
    characters,
    topic,
    tone: automatic.tone,
    objective: mode === "debate" ? "debater" : automatic.objective,
    artStyle: automatic.artStyle,
    characterType: "illustrated",
    scenarioRequest: automatic.scenarioRequest,
    scenarioLabel: automatic.scenarioLabel,
    duration: automatic.duration,
    source: "local",
    ...(personaSheets.length ? { personaSheets } : {}),
  };
}
