import { generationSwitch, userMayGenerate } from "@/lib/accounts/generation-policy";
import { isUser, requireUser } from "@/lib/accounts/http";
import { rememberOwned } from "@/lib/accounts/owned";
import { readAiwakeRequest } from "@/lib/aiwake";
import { mockCreateAiwakeJob } from "@/lib/aiwake-jobs";
import { coreMode, coreOff, coreUserHeader, json, proxyJson } from "@/lib/core";

export const maxDuration = 30;

/**
 * Start one Aiwake job. Admin and super_admin only.
 * The live core has no /v1/aiwake/jobs yet. A 404 there falls back to the site mock.
 * The mock never calls a paid provider.
 */
export async function POST(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  if (!userMayGenerate(actor)) return json({ error: "Esta conta ainda não pode gerar", code: "unapproved" }, 403);
  const switched = generationSwitch();
  if (switched.state !== "on") {
    return json({ error: "Geração desligada", code: switched.code }, switched.code === "unavailable" ? 503 : 403);
  }
  const body = await req.json().catch(() => null);
  const parsed = readAiwakeRequest(body);
  if ("error" in parsed) return json({ error: parsed.error, code: parsed.code }, 400);

  const mode = coreMode();
  if (mode === "off") return coreOff();
  if (mode === "core") {
    const proxied = await proxyJson("/aiwake/jobs", {
      method: "POST",
      headers: coreUserHeader(actor.id),
      body: JSON.stringify(parsed.request),
    });
    if (proxied.status !== 404 && proxied.status !== 405) {
      if (proxied.ok) await rememberOwned(actor.id, await proxied.clone().text());
      return proxied;
    }
  }

  const job = await mockCreateAiwakeJob(parsed.request, actor.id);
  await rememberOwned(actor.id, JSON.stringify(job));
  return json(job, 202);
}
