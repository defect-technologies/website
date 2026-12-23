/** A copy of what client sites may upload, from site-kit's packages/kit/src/storage/blob-rules.ts. Change both together. */
import { SITE_SLUG } from "./siteKey";

export const UPLOAD_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const FILE_NAME = /^[a-z0-9][a-z0-9_-]{0,80}\.(jpg|png|webp|avif|gif)$/;

/** Whether a pathname is one this site's editor may write: its own folder, one plain file name. */
export function isUploadPathname(slug: string, pathname: unknown): boolean {
  if (typeof pathname !== "string" || !SITE_SLUG.test(slug)) return false;
  const prefix = `sites/${slug}/`;
  return pathname.startsWith(prefix) && FILE_NAME.test(pathname.slice(prefix.length));
}
