import { guardedGeneration } from "@/lib/accounts/generation";
import { isUser, requireUser } from "@/lib/accounts/http";
import { rememberOwned } from "@/lib/accounts/owned";
import { readAiwakeRequest } from "@/lib/aiwake";
import { mockCreateAiwakeJob } from "@/lib/aiwake-jobs";
import { aiwakeMockAllowed, requestHost } from "@/lib/aiwake-mode";
import { coreConfigured, coreOff, coreUserHeader, json, proxyJson } from "@/lib/core";

export const maxDuration = 30;

/**
 * Start one Aiwake job. Admin and super_admin only, through the site spend guard.
 * A core 404 or any other core error stays an error. The sample job runs only
 * when the development or preview mock flag is on.
 */
export async function POST(req: Request) {
  return guardedGeneration(req, "aiwake", () => perform(req));
}

async function perform(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const body = await req.json().catch(() => null);
  const parsed = readAiwakeRequest(body);
  if ("error" in parsed) return json({ error: parsed.error, code: parsed.code }, 400);

  if (aiwakeMockAllowed(requestHost(req))) {
    const job = await mockCreateAiwakeJob(parsed.request, actor.id);
    await rememberOwned(actor.id, JSON.stringify(job));
    return json(job, 202);
  }

  if (!coreConfigured()) return coreOff();
  const proxied = await proxyJson("/aiwake/jobs", {
    method: "POST",
    headers: coreUserHeader(actor.id),
    body: JSON.stringify(parsed.request),
  }, true);
  if (proxied.ok) await rememberOwned(actor.id, await proxied.clone().text());
  return proxied;
}
