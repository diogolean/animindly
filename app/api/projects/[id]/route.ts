import { json } from "@/lib/core";
import { StoreConfigError } from "@/lib/accounts/config";
import { isUser, requireUser } from "@/lib/accounts/http";
import { membersFor, projectFor } from "@/lib/accounts/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireUser();
  if (!isUser(actor)) return actor;
  const { id } = await params;
  try {
    const project = await projectFor(actor, id);
    if (!project) return json({ error: "Projeto não encontrado", code: "project_missing" }, 404);
    return json({ project: { ...project, members: await membersFor(actor, project.characterIds) }, viewer: actor });
  } catch (error) {
    if (error instanceof StoreConfigError) return json({ error: error.message, code: error.code }, error.status);
    throw error;
  }
}
