import { isUser, requireUser } from "@/lib/accounts/http";
import { jobKey, ownsResource, rememberOwned } from "@/lib/accounts/owned";
import { mockGetAiwakeJob } from "@/lib/aiwake-jobs";
import { coreMode, coreUserHeader, json, proxyJson } from "@/lib/core";

/** Poll one Aiwake job. This read does not start a generation. */
export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const { id } = await context.params;
  const key = jobKey(id);
  if (!key || !(await ownsResource(actor.id, "job", key))) return json({ error: "Job não encontrado" }, 404);
  if (key.startsWith("mock_")) {
    const job = await mockGetAiwakeJob(key, actor.id);
    if (!job) return json({ error: "Job não encontrado" }, 404);
    const text = JSON.stringify(job);
    await rememberOwned(actor.id, text);
    return new Response(text, { headers: { "content-type": "application/json" } });
  }
  if (coreMode() !== "core") return json({ error: "Job não encontrado" }, 404);
  const response = await proxyJson(`/aiwake/jobs/${encodeURIComponent(key)}`, { headers: coreUserHeader(actor.id) });
  if (response.ok) await rememberOwned(actor.id, await response.clone().text());
  return response;
}
