import { productEnv } from "./product-env";

/**
 * The Aiwake sample job is a development and preview tool.
 * Production never turns a missing core, a 404, or CORE_MOCK into a fake success.
 */
export function aiwakeMockAllowed(): boolean {
  if ((process.env.VERCEL_ENV || "").trim() === "production") return false;
  return productEnv("CORE_MOCK") === "1" || process.env.ANIMINDLY_AIWAKE_MOCK === "1";
}
