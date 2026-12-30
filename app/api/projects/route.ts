import { json } from "@/lib/core";
import { StoreConfigError } from "@/lib/accounts/config";
import { isUser, requireUser } from "@/lib/accounts/http";
import { createProject, membersFor, projectsFor } from "@/lib/accounts/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  try {
    const projects = await projectsFor(actor);
    const listed = await Promise.all(projects.map(async (project) => ({
      ...project,
      members: await membersFor(actor, project.characterIds),
    })));
    return json({ projects: listed, viewer: actor });
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
}

export async function POST(req: Request) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  let body: { name?: unknown; characterIds?: unknown };
  try {
    body = (await req.json()) as { name?: unknown; characterIds?: unknown };
  } catch {
    return json({ error: "JSON inválido", code: "invalid_json" }, 400);
  }
  try {
    const created = await createProject(actor, body);
    if (!created.ok) return json({ error: created.error, code: "invalid_project" }, created.status);
    return json({ project: { ...created.value, members: await membersFor(actor, created.value.characterIds) } }, 201);
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
}
