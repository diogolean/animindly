import { coreFetch, coreMode, json } from "@/lib/core";

/** Which backend the app is using: the real core, the dev mock, or none. */
export async function GET() {
  const mode = coreMode();
  if (mode !== "core") return json({ mode });
  try {
    const r = await coreFetch("/health");
    if (!r.ok) return json({ mode, core: { ok: false, status: r.status } });
    const { ok, generator, dryRun, scenarios } = await r.json();
    return json({ mode, core: {
      ok: ok === true,
      generator: generator === "mock" ? "mock" : generator === "gemini" ? "gemini" : undefined,
      dryRun: dryRun === true,
      scenarios: Array.isArray(scenarios) ? scenarios.filter((id) => ["studio", "classroom", "arena", "space", "agora"].includes(id)) : [],
    } });
  } catch {
    return json({ mode, core: { ok: false } });
  }
}
