import { guardedRead } from "@/lib/accounts/generation";
import type { PublicUser } from "@/lib/accounts/types";
import { jobKey, ownsResource, rememberOwned } from "@/lib/accounts/owned";
import { mockGetAiwakeJob } from "@/lib/aiwake-jobs";
import { aiwakeMockAllowed, requestHost } from "@/lib/aiwake-mode";
import { coreConfigured, coreUserHeader, json, proxyJson } from "@/lib/core";
import { jobRef, listEntries, settle } from "@/lib/spend/ledger";

/** Poll one Aiwake job. This read does not start a generation. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  return guardedRead(req, "job", (actor) => perform(actor, context, req));
}

async function perform(actor: PublicUser, { params }: { params: Promise<{ id: string }> }, req: Request) {
  const { id } = await params;
  const key = jobKey(id);
  if (!key || !(await ownsResource(actor.id, "job", key))) return json({ error: "Job não encontrado" }, 404);
  if (key.startsWith("mock_")) {
    if (!aiwakeMockAllowed(requestHost(req))) return json({ error: "Job não encontrado", code: "core_error" }, 404);
    const job = await mockGetAiwakeJob(key, actor.id);
    if (!job) return json({ error: "Job não encontrado" }, 404);
    const text = JSON.stringify(job);
    await rememberOwned(actor.id, text);
    if (job.status === "done" || job.status === "failed" || job.status === "partial") {
      await settleJob(actor.id, key, job.status !== "failed");
    }
    return new Response(text, { headers: { "content-type": "application/json" } });
  }
  if (!coreConfigured()) return json({ error: "Job não encontrado" }, 404);
  const response = await proxyJson(`/aiwake/jobs/${encodeURIComponent(key)}`, { headers: coreUserHeader(actor.id) }, true);
  if (!response.ok) return response;
  const job = await response.clone().json().catch(() => null) as { status?: unknown } | null;
  if (job && (job.status === "done" || job.status === "failed" || job.status === "partial")) {
    await settleJob(actor.id, key, job.status !== "failed");
  }
  await rememberOwned(actor.id, await response.clone().text());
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
