import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { accountsConfigError, databaseUrl, onVercel } from "@/lib/accounts/config";
import { dataDir, newId } from "@/lib/accounts/paths";
import type { presentCorePayload } from "@/lib/avatar-core";
import { sqlFor } from "@/lib/spend/sql";

type Result = ReturnType<typeof presentCorePayload>;
export type Build = {
  pollId: string;
  coreId: string;
  attempt?: number;
  dryRun?: boolean;
  startedAt: number;
  transportFailure?: boolean;
  result?: Result;
};

let schema: { url: string; ready: Promise<void> } | undefined;

/** Compare the entire observed snapshot, including the attempt number, on retry and completion.
 * A racing retry or a late response from a previous attempt must not overwrite the winner. */
export async function avatarBuilds(ownerId: string) {
  const url = databaseUrl();
  if (!url) {
    if (onVercel()) throw accountsConfigError();
    return localBuilds(ownerId);
  }
  const db = sqlFor(url);
  if (schema?.url !== url) {
    const ready = db.session(async (sql) => {
      await sql`CREATE TABLE IF NOT EXISTS animind_avatar_builds (
        owner_id text NOT NULL REFERENCES animind_users(id) ON DELETE CASCADE,
        poll_id text NOT NULL,
        avatar_id text,
        build jsonb NOT NULL,
        PRIMARY KEY (owner_id, poll_id)
      )`;
    });
    schema = { url, ready: ready.catch((error) => { schema = undefined; throw error; }) };
  }
  await schema.ready;
  return {
    async claim(build: Build) {
      const rows = await db`INSERT INTO animind_avatar_builds (owner_id, poll_id, build)
        VALUES (${ownerId}, ${build.pollId}, ${JSON.stringify(build)}::jsonb)
        ON CONFLICT (owner_id, poll_id) DO NOTHING RETURNING poll_id`;
      return rows.length === 1;
    },
    async find(id: string): Promise<Build | undefined> {
      const rows = await db`SELECT build FROM animind_avatar_builds
        WHERE owner_id = ${ownerId} AND (poll_id = ${id} OR avatar_id = ${id}) LIMIT 1`;
      return rows[0]?.build as Build | undefined;
    },
    async replace(previous: Build, next: Build) {
      const avatarId = next.result && "requestId" in next.result.body ? next.result.body.requestId : null;
      const rows = await db`UPDATE animind_avatar_builds
        SET build = ${JSON.stringify(next)}::jsonb, avatar_id = ${avatarId}
        WHERE owner_id = ${ownerId} AND poll_id = ${previous.pollId}
          AND avatar_id IS NULL AND build = ${JSON.stringify(previous)}::jsonb
        RETURNING poll_id`;
      return rows.length === 1;
    },
  };
}

/** Single-host development without Postgres. Exclusive creation also guards concurrent workers. */
function localBuilds(ownerId: string) {
  const dir = path.join(dataDir(), "avatar-builds", ownerId);
  const file = (id: string) => path.join(dir, `${id}.json`);
  return {
    async claim(build: Build) {
      mkdirSync(dir, { recursive: true });
      try {
        writeFileSync(file(build.pollId), JSON.stringify(build), { flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    },
    async find(id: string): Promise<Build | undefined> {
      try {
        return JSON.parse(readFileSync(file(id), "utf8")) as Build;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
    },
    async replace(previous: Build, next: Build) {
      const dest = file(previous.pollId);
      const lock = `${dest}.lock`;
      try {
        writeFileSync(lock, "", { flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
      try {
        if (previous.result && "requestId" in previous.result.body) return false;
        if (readFileSync(dest, "utf8") !== JSON.stringify(previous)) return false;
        const data = JSON.stringify(next);
        const temp = file(newId("tmp"));
        writeFileSync(temp, data);
        renameSync(temp, dest);
        if (next.result && "requestId" in next.result.body && next.result.body.requestId !== next.pollId) {
          writeFileSync(file(next.result.body.requestId), data);
        }
        return true;
      } finally {
        unlinkSync(lock);
      }
    },
  };
}
