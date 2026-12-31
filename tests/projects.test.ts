import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createProject, projectFor, projectsFor } from "../lib/accounts/projects";
import { createAccount, upsertPilotSuperAdmin } from "../lib/accounts/store";
import type { PublicUser } from "../lib/accounts/types";

let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "animind-projects-"));
  process.env.ANIMINDLY_DATA_DIR = dir;
  process.env.ANIMINDLY_SKIP_ENV_FILE = "1";
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
});

afterEach(() => {
  delete process.env.ANIMINDLY_DATA_DIR;
});

async function account(email: string): Promise<PublicUser> {
  const admin = await upsertPilotSuperAdmin("pilot@example.com", "pilot-pass-1");
  if (email === admin.email) return admin;
  const created = await createAccount(admin, { email, name: email.split("@")[0] ?? "User", password: "user-pass-1", role: "user" });
  if (!created.ok) throw new Error(created.error);
  return created.value;
}

describe("owner-scoped projects", () => {
  it("stores a named project of catalog characters for the owner only", async () => {
    const owner = await account("owner@example.com");
    const other = await account("other@example.com");
    const created = await createProject(owner, { name: "Debates científicos", characterIds: ["newton", "curie"] });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.value.name, "Debates científicos");
    assert.deepEqual(created.value.characterIds, ["newton", "curie"]);
    const mine = await projectsFor(owner);
    assert.equal(mine.length, 1);
    assert.equal(mine[0]?.id, created.value.id);
    assert.equal(await projectFor(other, created.value.id), null);
    assert.equal((await projectsFor(other)).length, 0);
    const stored = JSON.parse(await readFile(path.join(dir, "projects.json"), "utf8")) as { projects: { ownerId: string }[] };
    assert.equal(stored.projects[0]?.ownerId, owner.id);
  });

  it("rejects a project that is not two or three known characters", async () => {
    const owner = await account("owner@example.com");
    const one = await createProject(owner, { name: "Solo", characterIds: ["newton"] });
    assert.equal(one.ok, false);
    const unknown = await createProject(owner, { name: "Unknown", characterIds: ["newton", "nobody"] });
    assert.equal(unknown.ok, false);
    const unnamed = await createProject(owner, { name: "  ", characterIds: ["newton", "darwin"] });
    assert.equal(unnamed.ok, false);
    const three = await createProject(owner, { name: "Trio", characterIds: ["newton", "tesla", "darwin"] });
    assert.equal(three.ok, true);
  });

  it("does not call generation when a project is saved", async () => {
    const source = await readFile(new URL("../lib/accounts/projects.ts", import.meta.url), "utf8");
    const route = await readFile(new URL("../app/api/projects/route.ts", import.meta.url), "utf8");
    assert.equal(source.includes("guardedGeneration"), false);
    assert.equal(route.includes("guardedGeneration"), false);
    assert.equal(route.includes("coreFetch"), false);
    const studio = await readFile(new URL("../components/creation-studio.tsx", import.meta.url), "utf8");
    assert.match(studio, /catalog-cast/);
    assert.match(studio, /notGenerated|CatalogCast/);
    assert.match(studio, /projectId/);
  });
});
