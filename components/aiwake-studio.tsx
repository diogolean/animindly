"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/components/locale";
import { apiErrorMessage } from "@/lib/i18n";
import { portraitImageUrl, readyCast } from "@/lib/catalog";
import type { AiwakeCastMember, AiwakeFormat, AiwakeJob, AiwakeLiveFormat } from "@/lib/aiwake";
import { pollAiwakeJob } from "@/lib/aiwake-poll";
import type { LibraryCharacter, PublicUser } from "@/lib/accounts/types";

const FORMATS: AiwakeFormat[] = ["debate", "battle", "rap_battle"];

function portraitSrc(character: LibraryCharacter): string | null {
  return character.views.front || character.views.three_quarter_left || character.views.three_quarter || null;
}

export function AiwakeStudio() {
  const { t, locale } = useI18n();
  const [viewer, setViewer] = useState<PublicUser | null | undefined>(undefined);
  const [library, setLibrary] = useState<LibraryCharacter[]>([]);
  const [picked, setPicked] = useState<AiwakeCastMember[]>([]);
  const [theme, setTheme] = useState("");
  const [format, setFormat] = useState<AiwakeLiveFormat>("debate");
  const [job, setJob] = useState<AiwakeJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (response) => {
        const data = response.ok ? ((await response.json()) as { user?: PublicUser | null }) : { user: null };
        if (cancelled) return;
        setViewer(data.user ?? null);
        if (!data.user) return;
        const libraryResponse = await fetch("/api/library", { cache: "no-store" });
        if (!libraryResponse.ok || cancelled) return;
        const body = (await libraryResponse.json()) as { characters?: LibraryCharacter[] };
        if (!cancelled) setLibrary(body.characters ?? []);
      })
      .catch(() => {
        if (!cancelled) setViewer(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const catalog = useMemo(() => readyCast(), []);
  const language = locale === "pt-BR" ? "pt-BR" : "en-US";
  const canGenerate = Boolean(viewer?.generationEnabled);

  function toggle(member: AiwakeCastMember) {
    setPicked((current) => {
      if (current.some((item) => item.id === member.id)) return current.filter((item) => item.id !== member.id);
      if (current.length >= 2) return [current[1]!, member];
      return [...current, member];
    });
  }

  async function poll(id: string) {
    const outcome = await pollAiwakeJob(id, { onUpdate: setJob });
    if (!outcome.ok) {
      if (outcome.job) setJob(outcome.job);
      setErrorCode(outcome.code);
    }
    setBusy(false);
  }

  async function start() {
    setErrorCode("");
    setJob(null);
    if (picked.length !== 2) {
      setErrorCode("cast_incomplete");
      return;
    }
    if (!theme.trim()) {
      setErrorCode("invalid_theme");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/aiwake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characters: picked, theme: theme.trim(), format, language }),
      });
      const body = (await response.json().catch(() => ({}))) as AiwakeJob & { code?: string };
      if (!response.ok || !body.id) {
        setErrorCode(body.code || "request_failed");
        setBusy(false);
        return;
      }
      setJob(body);
      if (body.status === "done" || body.status === "failed" || body.status === "partial") {
        setBusy(false);
        return;
      }
      await poll(body.id);
    } catch {
      setErrorCode("request_failed");
      setBusy(false);
    }
  }

  return (
    <div data-testid="aiwake-page" className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col px-5 py-6 sm:px-8 sm:py-10">
      <h1 className="text-3xl font-medium tracking-tight">{t("aiwakeTitle")}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{t("aiwakeLead")}</p>
      {job?.core === "mock" ? <p data-testid="aiwake-mock-note" className="mt-3 max-w-2xl text-sm text-amber-200">{t("aiwakeMockNote")}</p> : null}

      {viewer === undefined ? (
        <p className="mt-10 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("loading")}</p>
      ) : null}

      {viewer === null ? (
        <p className="mt-6 text-sm text-muted-foreground">
          {t("aiwakeGuest")}{" "}
          <Link href="/login?next=/aiwake" className="underline">{t("signIn")}</Link>
        </p>
      ) : null}

      {viewer && !canGenerate ? (
        <p data-testid="aiwake-denied" className="mt-6 text-sm text-muted-foreground">{t("aiwakeAdminOnly")}</p>
      ) : null}

      {viewer ? (
        <>
          <section className="mt-8">
            <h2 className="text-sm font-medium">{t("aiwakeCast")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("aiwakeCastHint")}</p>
            {library.length ? (
              <ul data-testid="aiwake-library" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {library.map((character) => {
                  const selected = picked.some((item) => item.id === character.id);
                  const src = portraitSrc(character);
                  return (
                    <li key={character.id}>
                      <button
                        type="button"
                        data-testid="aiwake-library-card"
                        data-character={character.id}
                        aria-pressed={selected}
                        onClick={() => toggle({ id: character.id, name: character.name, kind: "library" })}
                        className={`flex w-full min-w-0 flex-col overflow-hidden rounded-[1.25rem] border bg-black text-left ${selected ? "border-white/50" : "border-white/10"}`}
                      >
                        <span className="flex aspect-[4/5] items-center justify-center overflow-hidden bg-black">
                          {src ? <img src={src} alt="" className="h-full w-full object-contain" /> : null}
                        </span>
                        <span className="truncate px-3 py-2 text-sm">{character.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">{t("aiwakeLibraryEmpty")}</p>
            )}
            <ul data-testid="aiwake-catalog" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {catalog.map((portrait) => {
                const selected = picked.some((item) => item.id === portrait.id);
                return (
                  <li key={portrait.id}>
                    <button
                      type="button"
                      data-testid="aiwake-catalog-card"
                      data-portrait={portrait.id}
                      aria-pressed={selected}
                      onClick={() => toggle({ id: portrait.id, name: portrait.name, kind: "catalog" })}
                      className={`flex w-full min-w-0 flex-col overflow-hidden rounded-[1.25rem] border bg-black text-left ${selected ? "border-white/50" : "border-white/10"}`}
                    >
                      <span className="flex aspect-[4/5] items-center justify-center overflow-hidden bg-black">
                        <img src={portraitImageUrl(portrait.id)} alt="" className="h-full w-full object-contain" />
                      </span>
                      <span className="truncate px-3 py-2 text-sm">{portrait.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p data-testid="aiwake-picked" className="mt-3 text-sm text-muted-foreground">
              {picked.length === 2 ? `${picked[0]!.name} · ${picked[1]!.name}` : t("aiwakeNeedTwo")}
            </p>
          </section>

          <section className="mt-8 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm">
              {t("topic")}
              <Input data-testid="aiwake-theme" value={theme} onChange={(event) => setTheme(event.target.value)} maxLength={200} />
            </label>
            <fieldset className="grid gap-2 text-sm">
              <legend>{t("aiwakeFormat")}</legend>
              <div className="flex flex-wrap gap-2">
                {FORMATS.map((item) => {
                  const live = item !== "rap_battle";
                  return (
                    <button
                      key={item}
                      type="button"
                      data-testid={`aiwake-format-${item}`}
                      disabled={!live}
                      aria-pressed={format === item}
                      onClick={() => live && setFormat(item)}
                      className={`min-h-11 rounded-full border px-3 text-sm ${format === item ? "border-white/50" : "border-white/10"} ${live ? "" : "opacity-40"}`}
                    >
                      {item === "debate" ? t("aiwakeFormatDebate") : item === "battle" ? t("aiwakeFormatBattle") : t("aiwakeFormatRap")}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t("aiwakeRapOff")}</p>
            </fieldset>
          </section>

          <div className="mt-6">
            <Button data-testid="aiwake-start" disabled={!canGenerate || busy} onClick={start}>
              {busy ? t("aiwakeRunning") : t("aiwakeStart")}
            </Button>
          </div>
        </>
      ) : null}

      {errorCode ? <p data-testid="aiwake-error" className="mt-4 text-sm text-red-400">{apiErrorMessage(locale, { code: errorCode })}</p> : null}

      {job ? (
        <section data-testid="aiwake-job" data-status={job.status} className="mt-8 rounded-[1.5rem] border border-white/10 p-4">
          <p className="text-sm" data-testid="aiwake-status">
            {job.status === "done" && (job.core === "mock" || job.result?.writer === "mock" || job.result?.live === false)
              ? t("aiwakeDoneSample")
              : job.status === "done"
                ? t("aiwakeDone")
                : job.status === "partial"
                  ? t("aiwakePartial")
                  : job.status === "failed"
                    ? t("aiwakeFailed")
                    : t("aiwakeProgress")}
            {job.stage ? ` · ${job.stage}` : ""}
            {` · ${Math.round(job.progress * 100)}%`}
          </p>
          {job.status === "failed" || job.status === "partial" ? (
            <p data-testid="aiwake-reason" className="mt-2 text-sm text-red-400">
              {apiErrorMessage(locale, { code: job.reason || job.code || "request_failed" })}
            </p>
          ) : null}
          {job.result?.writer ? (
            <p data-testid="aiwake-writer" className="mt-2 text-xs text-muted-foreground">
              {t("aiwakeWriter")}: {job.result.writer}
            </p>
          ) : null}
          {job.cost && (job.cost.reservedCents !== null || job.cost.spentCents !== null) ? (
            <p data-testid="aiwake-cost" className="mt-2 text-xs text-muted-foreground">
              {t("aiwakeCost")}: {job.cost.reservedCents ?? "—"} / {job.cost.spentCents ?? "—"}
              {job.cost.currency ? ` ${job.cost.currency}` : ""}
            </p>
          ) : null}
          {job.result?.script?.length ? (
            <ol data-testid="aiwake-script" className="mt-4 grid gap-2">
              {job.result.script.map((line, index) => (
                <li key={`${line.speaker}-${index}`} className="text-sm">
                  <span className="font-medium">{line.name}</span>
                  <span className="text-muted-foreground"> · {line.beat}</span>
                  <p>{line.text}</p>
                </li>
              ))}
            </ol>
          ) : null}
          {job.result?.videoUrl ? (
            <video data-testid="aiwake-video" className="mt-4 w-full max-w-sm" controls src={job.result.videoUrl} />
          ) : job.status === "done" && job.result ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {job.core === "mock" || job.result.writer === "mock" ? t("aiwakeNoVideoSample") : t("aiwakeNoVideo")}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
