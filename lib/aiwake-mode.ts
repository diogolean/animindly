import { productEnv } from "./product-env";

/**
 * The Aiwake sample job is a development and preview tool.
 * Production never turns a missing core, a 404, or CORE_MOCK into a fake success.
 */
export function aiwakeMockAllowed(host?: string | null): boolean {
  const name = (host || "").split(",")[0]?.trim().split(":")[0]?.toLowerCase() || "";
  if (name === "animindly.com" || name === "www.animindly.com") return false;
  if ((process.env.VERCEL_ENV || "").trim() === "production") return false;
  return productEnv("CORE_MOCK") === "1" || process.env.ANIMINDLY_AIWAKE_MOCK === "1";
}

export function requestHost(req: Request): string | null {
  const header = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (header) return header;
  try {
    return new URL(req.url).host;
  } catch {
    return null;
  }
}
