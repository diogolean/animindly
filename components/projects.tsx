"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { CatalogCast } from "@/components/catalog-cast";
import { useI18n } from "@/components/locale";
import { apiErrorMessage } from "@/lib/i18n";
import { portraitImageUrl } from "@/lib/catalog";
import type { LibraryCharacter, PublicUser } from "@/lib/accounts/types";
interface ProjectMember {
  id: string;
  name: string;
  kind: "catalog" | "library";
  generated: boolean;
}

interface ListedProject {
  id: string;
  name: string;
  characterIds: string[];
  members: ProjectMember[];
}

export function ProjectsBoard() {
  const { t, locale } = useI18n();
  const [viewer, setViewer] = useState<PublicUser | null>(null);
  const [projects, setProjects] = useState<ListedProject[] | null>(null);
  const [library, setLibrary] = useState<LibraryCharacter[]>([]);
  const [errorCode, setErrorCode] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  async function load() {
    const me = await fetch("/api/auth/me", { cache: "no-store" });
    const session = me.ok ? ((await me.json()) as { user?: PublicUser | null }).user ?? null : null;
    setViewer(session);
    if (!session) {
      setProjects([]);
      return;
    }
    const [projectResponse, libraryResponse] = await Promise.all([
      fetch("/api/projects", { cache: "no-store" }),
      fetch("/api/library", { cache: "no-store" }),
    ]);
    const projectBody = (await projectResponse.json().catch(() => ({}))) as { projects?: ListedProject[]; code?: string };
    if (!projectResponse.ok) {
      setErrorCode(projectBody.code || "request_failed");
      setProjects([]);
      return;
    }
    setProjects(projectBody.projects ?? []);
    if (libraryResponse.ok) {
      const libraryBody = (await libraryResponse.json()) as { characters?: LibraryCharacter[] };
      setLibrary(libraryBody.characters ?? []);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (me) => {
        const session = me.ok ? ((await me.json()) as { user?: PublicUser | null }).user ?? null : null;
        if (cancelled) return null;
        setViewer(session);
        if (!session) {
          setProjects([]);
          return null;
        }
        const [projectResponse, libraryResponse] = await Promise.all([
          fetch("/api/projects", { cache: "no-store" }),
          fetch("/api/library", { cache: "no-store" }),
        ]);
        return { projectResponse, libraryResponse };
      })
      .then(async (loaded) => {
        if (cancelled || !loaded) return;
        const projectBody = (await loaded.projectResponse.json().catch(() => ({}))) as { projects?: ListedProject[]; code?: string };
        if (!loaded.projectResponse.ok) {
          setErrorCode(projectBody.code || "request_failed");
          setProjects([]);
          return;
        }
        setProjects(projectBody.projects ?? []);
        if (loaded.libraryResponse.ok) {
          const libraryBody = (await loaded.libraryResponse.json()) as { characters?: LibraryCharacter[] };
          setLibrary(libraryBody.characters ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setErrorCode("request_failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function toggle(id: string) {
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length >= 3 ? current : [...current, id]);
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    if (!name.trim()) {
      setNotice(t("projectNeedName"));
      return;
    }
    if (picked.length < 2 || picked.length > 3) {
      setNotice(t("projectNeedMembers"));
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), characterIds: picked }),
      });
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setNotice(apiErrorMessage(locale, { code: data.code || "invalid_project" }));
        return;
      }
      setName("");
      setPicked([]);
      await load();
    } catch {
      setNotice(apiErrorMessage(locale, { code: "request_failed" }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-testid="projects-page" className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col px-5 py-6 sm:px-8 sm:py-10">
      <h1 className="text-3xl font-medium tracking-tight">{t("projectsTitle")}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t("projectsLead")}</p>
      {!viewer ? (
        <p className="mt-6 text-sm text-muted-foreground">
          {t("projectsGuest")}{" "}
          <Link href="/login?next=/projects" className="underline">{t("signIn")}</Link>
        </p>
      ) : null}
      {errorCode ? <p data-testid="projects-error" className="mt-6 text-sm text-red-400">{apiErrorMessage(locale, { code: errorCode })}</p> : null}
      {projects === null ? (
        <p className="mt-10 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("loading")}</p>
      ) : viewer && projects.length === 0 ? (
        <p data-testid="projects-empty" className="mt-8 text-sm text-muted-foreground">{t("projectsEmpty")}</p>
      ) : viewer ? (
        <ul data-testid="project-list" className="mt-8 grid gap-3 sm:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id} className="min-w-0">
              <Link href={`/projects/${project.id}`} data-testid="project-card" className="block min-w-0 rounded-[1.5rem] border border-white/10 bg-white/[0.025] p-4 hover:border-white/25">
                <p className="truncate font-medium">{project.name}</p>
                <p className="mt-1 truncate text-sm text-muted-foreground">{project.members.map((member) => member.name).join(" · ")}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {viewer ? (
        <form onSubmit={create} data-testid="project-form" className="mt-12 min-w-0 rounded-[1.5rem] border border-white/10 bg-white/[0.025] p-5">
          <h2 className="text-sm font-medium">{t("newProject")}</h2>
          <label className="mt-4 block text-sm" htmlFor="project-name">{t("projectName")}</label>
          <input
            id="project-name"
            data-testid="project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            placeholder={t("projectNamePlaceholder")}
            className="mt-2 min-h-11 w-full min-w-0 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-base outline-none"
          />
          <CatalogCast selected={picked} onToggle={toggle} max={3} hint={t("projectCastHint")} />
          {library.length ? (
            <div className="mt-6">
              <p className="text-sm font-medium">{t("characters")}</p>
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {library.map((character) => {
                  const selected = picked.includes(character.id);
                  const disabled = !selected && picked.length >= 3;
                  return (
                    <li key={character.id} className="min-w-0">
                      <button
                        type="button"
                        data-testid="library-pick"
                        data-character={character.id}
                        aria-pressed={selected}
                        disabled={disabled}
                        onClick={() => toggle(character.id)}
                        className="flex w-full min-w-0 flex-col overflow-hidden rounded-[1.25rem] border border-white/10 bg-black text-left disabled:opacity-40"
                      >
                        <span className="flex aspect-[4/5] items-center justify-center bg-black">
                          {character.views.front ? <img src={character.views.front} alt="" className="max-h-full max-w-full object-contain" /> : <span className="px-3 text-center text-xs text-muted-foreground">{character.name}</span>}
                        </span>
                        <span className="truncate px-3 py-2 text-sm">{character.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {notice ? <p data-testid="project-notice" className="mt-3 text-sm text-muted-foreground">{notice}</p> : null}
          <button type="submit" data-testid="project-create" disabled={saving} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-black disabled:opacity-50">
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("createProject")}
          </button>
        </form>
      ) : (
        <CatalogCast selected={[]} onToggle={() => undefined} hint={t("projectCastHint")} />
      )}
    </div>
  );
}

export function ProjectDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const [project, setProject] = useState<ListedProject | null>(null);
  const [errorCode, setErrorCode] = useState("");
  const [speaker, setSpeaker] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { project?: ListedProject; code?: string };
        if (!response.ok || !data.project) throw Object.assign(new Error(""), { code: data.code || "project_missing" });
        return data.project;
      })
      .then((next) => {
        if (cancelled) return;
        setProject(next);
        setSpeaker(next.members[0]?.id ?? "");
      })
      .catch((error) => {
        if (!cancelled) setErrorCode(error && typeof error === "object" && "code" in error ? String(error.code) : "project_missing");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (errorCode) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-5xl px-5 py-10">
        <p data-testid="project-missing" className="text-sm text-red-400">{apiErrorMessage(locale, { code: errorCode || "project_missing" })}</p>
        <Link href="/projects" className="mt-4 inline-block text-sm underline">{t("projects")}</Link>
      </div>
    );
  }
  if (!project) {
    return <p className="mx-auto mt-10 flex items-center gap-2 px-5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("loading")}</p>;
  }

  const monologueHref = `/?project=${encodeURIComponent(project.id)}&intent=monologue${speaker ? `&cast=${encodeURIComponent(speaker)}` : ""}`;
  const debateHref = `/?project=${encodeURIComponent(project.id)}&intent=debate`;

  return (
    <div data-testid="project-detail" className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col px-5 py-6 sm:px-8 sm:py-10">
      <p className="text-sm text-muted-foreground"><Link href="/projects" className="underline">{t("projects")}</Link></p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight">{project.name}</h1>
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {project.members.map((member) => (
          <li key={member.id} data-testid="project-member" data-generated={member.generated ? "true" : "false"} className="min-w-0 overflow-hidden rounded-[1.25rem] border border-white/10 bg-black">
            <div className="flex aspect-[4/5] items-center justify-center bg-black">
              {member.kind === "catalog" ? <img src={portraitImageUrl(member.id)} alt="" className="max-h-full max-w-full object-contain" /> : <span className="px-3 text-center text-sm">{member.name}</span>}
            </div>
            <div className="px-3 py-2">
              <p className="truncate text-sm font-medium">{member.name}</p>
              {member.generated ? null : <p data-testid="not-generated" className="text-[11px] uppercase tracking-wide text-amber-200">{t("notGenerated")}</p>}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="min-w-0 text-sm">
          {t("pickMonologueMember")}
          <select data-testid="project-speaker" value={speaker} onChange={(event) => setSpeaker(event.target.value)} className="mt-2 min-h-11 w-full min-w-0 rounded-full border border-white/10 bg-black px-3 text-sm sm:w-56">
            {project.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </label>
        <Link href={monologueHref} data-testid="project-monologue" className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/15 px-4 text-sm">{t("startMonologue")}</Link>
        <Link href={debateHref} data-testid="project-debate" className="inline-flex min-h-11 items-center justify-center rounded-full bg-white px-4 text-sm font-medium text-black">{t("startDebate")}</Link>
      </div>
    </div>
  );
}
