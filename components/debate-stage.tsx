"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AvatarStage } from "@/components/avatar-stage";
import { PendingFace } from "@/components/pending-face";
import { useI18n } from "@/components/locale";
import type { LibraryCharacter } from "@/lib/accounts/types";
import type { Character, Viseme } from "@/lib/contract";
import {
  STAGE_ASPECT,
  blinkLids,
  inwardView,
  opponentGaze,
  personaName,
  speakingViseme,
  stageSide,
  viewHasArt,
  type StageSide,
} from "@/lib/debate-cast";
import { fixtureScene, presentStageScene, type StageScene } from "@/lib/stage-scene";

type StageLine = {
  speaker: number;
  name: string;
  kind: "quote" | "fixture";
  text: string | null;
  source: string | null;
  url: string | null;
  verification: "verified" | null;
};

type Loaded = { character: LibraryCharacter; rig: Character | null };

const BACKDROP: Record<StageScene["scenario"], string> = {
  studio: "linear-gradient(#1b2433 0%, #3d342c 46%, #241910 100%)",
  classroom: "linear-gradient(#2c261c 0%, #8a7048 48%, #3a2c1c 100%)",
  arena: "linear-gradient(#2a1422 0%, #7a3040 46%, #1a1016 100%)",
  space: "linear-gradient(#070b18 0%, #1a3058 52%, #0c0e16 100%)",
  agora: "linear-gradient(#3a3428 0%, #d2b48a 40%, #6d583c 100%)",
};

function isScript(value: unknown): value is { lines: StageLine[] } {
  if (!value || typeof value !== "object") return false;
  const body = value as { writer?: unknown; live?: unknown; lines?: unknown };
  return body.writer === "fixture" && body.live === false && Array.isArray(body.lines);
}

function lineOf(value: unknown, speaker: number, name: string): StageLine | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { speaker?: unknown; name?: unknown; kind?: unknown; text?: unknown; source?: unknown; url?: unknown; verification?: unknown };
  if (row.kind !== "quote" && row.kind !== "fixture") return null;
  const text = typeof row.text === "string" && row.text.trim() ? row.text.trim() : null;
  return {
    speaker: typeof row.speaker === "number" ? row.speaker : speaker,
    name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : name,
    kind: row.kind,
    text,
    source: typeof row.source === "string" ? row.source : null,
    url: typeof row.url === "string" ? row.url : null,
    verification: row.verification === "verified" ? "verified" : null,
  };
}

export function DebateStage() {
  const { t, locale } = useI18n();
  const [characters, setCharacters] = useState<LibraryCharacter[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [theme, setTheme] = useState("");
  const [loaded, setLoaded] = useState<Loaded[]>([]);
  const [scene, setScene] = useState<StageScene | null>(null);
  const [sceneryOn, setSceneryOn] = useState(true);
  const [lines, setLines] = useState<StageLine[] | null>(null);
  const [turn, setTurn] = useState(0);
  const [clock, setClock] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const language = locale === "pt-BR" ? "pt-BR" : "en-US";

  useEffect(() => {
    let cancel = false;
    fetch("/api/library", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) return { signedOut: true, characters: [] as LibraryCharacter[] };
        const body = await response.json().catch(() => ({})) as { characters?: LibraryCharacter[] };
        return { signedOut: false, characters: body.characters ?? [] };
      })
      .then((next) => {
        if (cancel) return;
        setSignedOut(next.signedOut);
        setCharacters(next.characters);
        const einstein = next.characters.find((character) => /einstein/i.test(character.name) && !/charge|caricatura/i.test(character.name));
        const other = next.characters.find((character) => character.id !== einstein?.id);
        const initial = einstein && other ? [einstein.id, other.id] : next.characters.slice(0, 2).map((character) => character.id);
        setPicked(initial);
      })
      .catch(() => {
        if (!cancel) setCharacters([]);
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (picked.length === 0) return;
    let cancel = false;
    Promise.all(picked.map(async (id) => {
      const response = await fetch(`/api/library/${encodeURIComponent(id)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as { character?: LibraryCharacter; rig?: Character | null };
      if (!response.ok || !body.character) return null;
      return { character: body.character, rig: body.rig ?? null };
    })).then((rows) => {
      if (!cancel) setLoaded(rows.filter((row): row is Loaded => Boolean(row)));
    }).catch(() => {
      if (!cancel) setLoaded([]);
    });
    return () => {
      cancel = true;
    };
  }, [picked]);

  const cast = useMemo(
    () => (picked.length === 0 ? [] : loaded.filter((item) => picked.includes(item.character.id))),
    [picked, loaded],
  );
  const names = useMemo(() => cast.map((item) => personaName(item.character)), [cast]);

  useEffect(() => {
    if (names.length < 2) return;
    let cancel = false;
    const handle = window.setTimeout(() => {
      void fetch("/api/stage/scenery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characterNames: names, theme, prompt: theme }),
      }).then(async (response) => {
        const body = await response.json().catch(() => null);
        if (cancel || !response.ok) return;
        setScene(presentStageScene(body, fixtureScene(names, theme)));
      }).catch(() => {});
    }, 250);
    return () => {
      cancel = true;
      window.clearTimeout(handle);
    };
  }, [names, theme]);

  useEffect(() => {
    if (!lines?.length) return;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const seconds = (now - started) / 1000;
      setClock(seconds);
      const hold = lines[Math.floor(seconds / 4.2) % lines.length] ? 4.2 : 4.2;
      setTurn(Math.floor(seconds / hold) % lines.length);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lines]);

  const plate = scene ?? fixtureScene(names, theme);
  const active = lines?.[turn] ?? null;

  function toggle(id: string) {
    setPicked((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 6) return current;
      return [...current, id];
    });
    setLines(null);
  }

  async function sheets(personas: string[]): Promise<StageLine[]> {
    const rows: StageLine[] = [];
    for (const [speaker, name] of personas.entries()) {
      try {
        const response = await fetch(`/api/personas/sheet?${new URLSearchParams({ name, lang: language })}`, { cache: "no-store" });
        const body = await response.json().catch(() => null) as { quotes?: { text?: string; source?: string; url?: string; verification?: string }[] } | null;
        const quote = body?.quotes?.find((item) => item.verification === "verified" || item.verification == null);
        const text = quote && typeof quote.text === "string" ? quote.text.trim() : "";
        rows.push(text ? {
          speaker,
          name,
          kind: "quote",
          text,
          source: typeof quote?.source === "string" ? quote.source : null,
          url: typeof quote?.url === "string" ? quote.url : null,
          verification: "verified",
        } : { speaker, name, kind: "fixture", text: null, source: null, url: null, verification: null });
      } catch {
        rows.push({ speaker, name, kind: "fixture", text: null, source: null, url: null, verification: null });
      }
    }
    return rows;
  }

  async function run() {
    if (names.length < 2 || !theme.trim()) return;
    setWaiting(true);
    setFailed(false);
    setLines(null);
    try {
      const created = await fetch("/api/debates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personas: names, theme: theme.trim(), language, writer: "fixture", live: false }),
      });
      const posted = await created.json().catch(() => null) as { id?: unknown } | null;
      const id = posted && typeof posted.id === "string" ? posted.id : "";
      if (created.ok && /^[a-f0-9]{8,32}$/.test(id)) {
        const seen = await fetch(`/api/debates?id=${encodeURIComponent(id)}`, { cache: "no-store" });
        const body = await seen.json().catch(() => null);
        if (seen.ok && isScript(body)) {
          const parsed = body.lines.map((item, index) => lineOf(item, index, names[index] ?? "")).filter((item): item is StageLine => Boolean(item));
          setLines(parsed.length ? parsed : names.map((name, speaker) => ({ speaker, name, kind: "fixture" as const, text: null, source: null, url: null, verification: null })));
          setTurn(0);
          setClock(0);
          return;
        }
      }
      const local = await sheets(names);
      setLines(local);
      setTurn(0);
      setClock(0);
      if (!created.ok && created.status !== 404 && created.status !== 503) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div data-testid="debate-stage" className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col px-5 py-6 sm:px-8">
      <h1 className="text-3xl font-medium tracking-tight">{t("stageTitle")}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t("stageLead")}</p>
      {signedOut ? (
        <Link href="/login?next=/debate" className="mt-4 text-sm underline">{t("stageSignIn")}</Link>
      ) : null}
      {characters === null ? <p className="mt-6 text-sm text-muted-foreground">{t("loading")}</p> : null}
      {characters && characters.length === 0 && !signedOut ? <p className="mt-6 text-sm text-muted-foreground">{t("stageEmptyLibrary")}</p> : null}
      {characters && characters.length > 0 ? (
        <ul data-testid="stage-cast" className="mt-4 flex flex-wrap gap-2">
          {characters.map((character) => {
            const on = picked.includes(character.id);
            return (
              <li key={character.id}>
                <button
                  type="button"
                  data-testid="stage-pick"
                  data-name={character.name}
                  aria-pressed={on}
                  className="min-h-11 rounded-full border border-white/20 px-4 text-sm"
                  onClick={() => toggle(character.id)}
                >
                  {character.name}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <label className="mt-4 block text-sm" htmlFor="stage-theme">{t("stageTheme")}</label>
      <input
        id="stage-theme"
        data-testid="stage-theme"
        value={theme}
        onChange={(event) => setTheme(event.target.value.slice(0, 200))}
        className="mt-1 min-h-11 max-w-xl rounded-2xl border border-white/15 bg-black px-4 text-base"
      />
      <button
        type="button"
        data-testid="stage-run"
        className="mt-3 inline-flex min-h-11 w-fit items-center rounded-full bg-white px-4 text-sm font-medium text-black disabled:opacity-50"
        disabled={waiting || names.length < 2 || !theme.trim()}
        onClick={() => void run()}
      >
        {t("stageRun")}
      </button>
      {names.length < 2 && characters && characters.length > 0 ? <p className="mt-2 text-sm text-white/70">{t("stageNeedTwo")}</p> : null}
      {waiting ? <p className="mt-2 text-sm">{t("stageRunning")}</p> : null}
      {failed ? <p data-testid="stage-failed" className="mt-2 text-sm">{t("requestFailed")}</p> : null}

      <section
        data-testid="stage-floor"
        data-scenery={sceneryOn ? "on" : "off"}
        data-scenario={plate.scenario}
        data-preview={plate.preview ? "true" : "false"}
        data-source={plate.source}
        className="relative mt-6 overflow-hidden rounded-[1.5rem] border border-white/10"
        style={{ background: sceneryOn ? BACKDROP[plate.scenario] : "#050505" }}
      >
        {sceneryOn && plate.imageUrl && !plate.preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={plate.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        {sceneryOn ? (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/5 bg-black/35" />
        ) : null}
        <div className="relative flex flex-wrap items-center gap-3 px-4 pt-4">
          <button
            type="button"
            role="switch"
            aria-checked={sceneryOn}
            data-testid="stage-scenery"
            className="min-h-11 rounded-full border border-white/30 bg-black/40 px-4 text-sm text-white"
            onClick={() => setSceneryOn((value) => !value)}
          >
            {t("stageScenery")}
          </button>
          {plate.preview ? (
            <p data-testid="stage-preview" className="text-sm font-medium text-amber-200">{t("stagePreview")}</p>
          ) : null}
        </div>
        <div className="relative flex items-end justify-center gap-3 px-3 pb-6 pt-2" style={{ minHeight: "24rem" }}>
          {cast.map((item, index) => {
            const side: StageSide = stageSide(index, cast.length);
            const choice = item.rig ? inwardView(item.rig, side) : { view: "front" as const, facing: "missing" as const };
            const view = item.rig?.views[choice.view];
            const art = viewHasArt(view);
            const speaking = active?.speaker === index && Boolean(active.text);
            const lids = blinkLids(clock + index * 0.7);
            const gaze = opponentGaze(side);
            const viseme: Viseme | null = speaking && view ? speakingViseme(view, clock / 0.18) : null;
            return (
              <figure
                key={item.character.id}
                data-testid="stage-figure"
                data-name={item.character.name}
                data-side={side}
                data-facing={choice.facing}
                data-gaze={gaze}
                data-speaking={speaking ? "true" : "false"}
                data-lids={lids}
                className="flex w-[46%] max-w-xs flex-col items-center"
              >
                <div className="flex h-[22rem] w-full items-end justify-center">
                  <div className="h-full max-w-full" style={{ aspectRatio: `${STAGE_ASPECT}` }}>
                    {art && view ? (
                      <AvatarStage
                        view={view}
                        emotion="rest"
                        lids={lids}
                        gaze={gaze}
                        framing="close"
                        scenery={false}
                        viseme={viseme}
                      />
                    ) : (
                      <PendingFace label={t("stageMissing")} testId="stage-pending" />
                    )}
                  </div>
                </div>
                <figcaption className="mt-2 text-center text-sm text-white">
                  <span className="font-medium">{item.character.name}</span>
                  <span className="mt-1 block text-xs text-white/75">
                    {choice.facing === "three-quarter" ? t("stageFacing") : choice.facing === "front" ? t("stageFront") : t("stageMissing")}
                  </span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </section>

      {active ? (
        <article data-testid="stage-line" data-speaker={active.speaker} className="mt-4 max-w-xl text-sm text-white/90">
          <p className="font-medium">{active.name}</p>
          {active.text ? (
            <>
              <p data-testid="stage-line-text">{active.text}</p>
              {active.source ? <p className="text-xs text-white/70">{active.source}{active.verification === "verified" ? ` · ${t("coreFixtureVerified")}` : ""}</p> : null}
              {active.url ? <a href={active.url} className="break-all text-xs text-white/70 underline" target="_blank" rel="noreferrer">{active.url}</a> : null}
            </>
          ) : (
            <p data-testid="stage-line-empty">{t("stageNoQuote")}</p>
          )}
        </article>
      ) : null}
    </div>
  );
}
