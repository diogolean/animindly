import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isReadyCastId, portraitById } from "../catalog";
import { databaseUrl, onVercel, accountsConfigError } from "./config";
import { dataDir, newId } from "./paths";
import { sqlFor, type SqlQuery } from "../spend/sql";
import { characterFor } from "./store";
import type { PublicUser, Result } from "./types";

export interface ProjectMember {
  id: string;
  name: string;
  kind: "catalog" | "library";
  generated: boolean;
}

export interface UserProject {
  id: string;
  ownerId: string;
  name: string;
  characterIds: string[];
  createdAt: string;
  updatedAt: string;
}

type StoredProject = UserProject;

const NAME_MAX = 80;
const locks = new Map<string, Promise<unknown>>();
let schema: { url: string; ready: Promise<void> } | null = null;

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const dir = dataDir();
  const prev = locks.get(dir) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  locks.set(dir, run.then(() => undefined, () => undefined));
  return run;
}

function filePath(): string {
  return path.join(dataDir(), "projects.json");
}

async function readFileProjects(): Promise<StoredProject[]> {
  try {
    const parsed = JSON.parse(await readFile(filePath(), "utf8")) as { projects?: StoredProject[] };
    return Array.isArray(parsed.projects) ? parsed.projects : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function writeFileProjects(projects: StoredProject[]): Promise<void> {
  const dest = filePath();
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ projects }, null, 2));
  try {
    await rename(tmp, dest);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EPERM" && code !== "EEXIST" && code !== "EBUSY") {
      await rm(tmp, { force: true });
      throw error;
    }
    await rm(dest, { force: true });
    await rename(tmp, dest);
  }
}

function sql(): SqlQuery {
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL ausente");
  return sqlFor(url);
}

async function ready(): Promise<SqlQuery> {
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL ausente");
  const db = sql();
  if (!schema || schema.url !== url) {
    const pending = db.session(async (locked) => {
      await locked`CREATE TABLE IF NOT EXISTS animind_projects (
        id text PRIMARY KEY,
        owner_id text NOT NULL,
        name text NOT NULL,
        character_ids jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      )`;
    });
    schema = {
      url,
      ready: pending.catch((error: unknown) => {
        schema = null;
        throw error;
      }),
    };
  }
  await schema.ready;
  return db;
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) return new Date(value).toISOString();
  throw new Error("Data de projeto inválida");
}

function asIds(value: unknown): string[] {
  if (typeof value === "string") return asIds(JSON.parse(value) as unknown);
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function fromRow(row: Record<string, unknown>): StoredProject {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    name: String(row.name),
    characterIds: asIds(row.character_ids),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function usesPostgres(): boolean {
  return Boolean(databaseUrl());
}

function assertStore(): void {
  if (!usesPostgres() && onVercel()) throw accountsConfigError();
}

async function allProjects(): Promise<StoredProject[]> {
  assertStore();
  if (!usesPostgres()) return readFileProjects();
  const db = await ready();
  const rows = await db`SELECT id, owner_id, name, character_ids, created_at, updated_at FROM animind_projects ORDER BY created_at DESC`;
  return rows.map((row) => fromRow(row));
}

async function insertProject(project: StoredProject): Promise<void> {
  assertStore();
  if (!usesPostgres()) {
    await exclusive(async () => {
      const projects = await readFileProjects();
      projects.push(project);
      await writeFileProjects(projects);
    });
    return;
  }
  const db = await ready();
  await db`INSERT INTO animind_projects (id, owner_id, name, character_ids, created_at, updated_at)
    VALUES (${project.id}, ${project.ownerId}, ${project.name}, ${JSON.stringify(project.characterIds)}::jsonb, ${project.createdAt}, ${project.updatedAt})`;
}

export async function resolveMember(actor: PublicUser, id: string): Promise<ProjectMember | null> {
  const clean = id.trim();
  if (!clean || clean.length > 80) return null;
  if (isReadyCastId(clean)) {
    const portrait = portraitById(clean);
    if (!portrait) return null;
    return { id: portrait.id, name: portrait.name, kind: "catalog", generated: portrait.generated === true };
  }
  const character = await characterFor(actor, clean);
  if (!character) return null;
  return { id: character.id, name: character.name, kind: "library", generated: character.status === "ready" };
}

export async function membersFor(actor: PublicUser, ids: string[]): Promise<ProjectMember[]> {
  const members: ProjectMember[] = [];
  for (const id of ids) {
    const member = await resolveMember(actor, id);
    if (member) members.push(member);
  }
  return members;
}

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_MAX) return null;
  return name;
}

function cleanIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) return null;
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const id = item.trim();
    if (!id || id.length > 80 || ids.includes(id)) return null;
    ids.push(id);
  }
  return ids;
}

export async function projectsFor(actor: PublicUser): Promise<UserProject[]> {
  return (await allProjects()).filter((project) => project.ownerId === actor.id);
}

export async function projectFor(actor: PublicUser, id: string): Promise<UserProject | null> {
  const project = (await allProjects()).find((item) => item.id === id);
  if (!project || project.ownerId !== actor.id) return null;
  return project;
}

export async function createProject(
  actor: PublicUser,
  input: { name?: unknown; characterIds?: unknown },
): Promise<Result<UserProject>> {
  const name = cleanName(input.name);
  if (!name) return { ok: false, error: "Nome inválido", status: 400 };
  const ids = cleanIds(input.characterIds);
  if (!ids) return { ok: false, error: "Escolha 2 ou 3 personagens", status: 400 };
  for (const id of ids) {
    const member = await resolveMember(actor, id);
    if (!member) return { ok: false, error: "Personagem não encontrado", status: 400 };
  }
  const now = new Date().toISOString();
  const project: UserProject = {
    id: newId("prj"),
    ownerId: actor.id,
    name,
    characterIds: ids,
    createdAt: now,
    updatedAt: now,
  };
  await insertProject(project);
  return { ok: true, value: project };
}
