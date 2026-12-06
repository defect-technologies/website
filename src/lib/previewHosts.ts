/**
 * Where previews live: a Vercel deployment's own address, or the clean alias the engine gives each one once the
 * preview.defect.tech DNS exists (engine/preview/deploy_preview.sh, PREVIEW_ALIAS_DOMAIN).
 */
export const PREVIEW_ALIAS_DOMAIN = "preview.defect.tech";

export function isPreviewHost(hostname: string): boolean {
  return hostname.endsWith(".vercel.app") || hostname.endsWith(`.${PREVIEW_ALIAS_DOMAIN}`);
}
