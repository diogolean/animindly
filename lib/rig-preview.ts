/** The standard pack panel is a preview mock. Production does not serve these packs. */
export function rigPreviewEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development") return true;
  return process.env.NODE_ENV !== "production" || process.env.ANIMINDLY_RIG_PREVIEW === "1";
}
