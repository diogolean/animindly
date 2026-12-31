import { guardedRead } from "@/lib/accounts/generation";
import type { PublicUser } from "@/lib/accounts/types";
import { jobKey, ownsResource, rememberOwned } from "@/lib/accounts/owned";
import type { Character } from "@/lib/contract";
import { coreMode, coreUserHeader, json, proxyJson } from "@/lib/core";
import { holdUnprovenCharacter } from "@/lib/eye-rig";
import { jobRef, listEntries, settle } from "@/lib/spend/ledger";

/** Poll one character build. The POST that started it already reserved the spend. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  return guardedRead(req, "job", (actor) => perform(actor, context));
}

async function perform(actor: PublicUser, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = jobKey(id);
  if (!key || !(await ownsResource(actor.id, "job", key))) return json({ error: "Job não encontrado" }, 404);
  if (coreMode() !== "core") return json({ error: "Job não encontrado" }, 404);
  const response = await proxyJson(`/character-jobs/${encodeURIComponent(key)}`, { headers: coreUserHeader(actor.id) });
  if (!response.ok) return response;
  const job = await response.clone().json().catch(() => null) as {
    id?: unknown; status?: unknown; result?: Character;
  } | null;
  if (job && (job.status === "done" || job.status === "failed")) await settleJob(actor.id, key, job.status === "done");
  if (response.ok) await rememberOwned(actor.id, await response.clone().text());
  if (response.ok && job?.status === "done" && job.result && typeof job.result === "object" && job.result.views) {
    return json({ ...job, result: holdUnprovenCharacter(job.result) });
  }
  return response;
}

async function settleJob(userId: string, id: string, ok: boolean) {
  const ref = jobRef(id);
  if (!ref) return;
  const { entries } = await listEntries();
  const open = entries.find((entry) => entry.userId === userId && entry.jobRef === ref && entry.status === "reserved");
  if (!open) return;
  await settle(open.id, { status: ok ? "succeeded" : "failed", jobRef: ref });
}
