/** How many inspo photos one lead can have: enough to point at a look, few enough that each one is looked at. */
export const MAX_INSPO_PHOTOS = 12;
export const MAX_INSPO_NOTE = 200;
/** The browser makes every photo a JPEG no wider or taller than this before it goes up, so the builder reads it whole. */
export const INSPO_LONGEST_EDGE = 2000;
export const INSPO_QUALITY = 0.86;
/** A JPEG at INSPO_LONGEST_EDGE is well under this; the store refuses anything larger. */
export const MAX_INSPO_BYTES = 6 * 1024 * 1024;
export const INSPO_TYPE = "image/jpeg";

/** Where a lead's inspo photos live in the store. Uploads are only accepted under their own lead's folder. */
export const inspoFolder = (businessId: string) => `inspo/${businessId}/`;

/** The size a photo is shrunk to: its longest edge at most INSPO_LONGEST_EDGE, never enlarged. */
export function shrunkSize(width: number, height: number, longest = INSPO_LONGEST_EDGE): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The image files in a paste or a drop: a copied screenshot arrives as a file with no name. */
export function imageFilesIn(files: Iterable<File>): File[] {
  return [...files].filter((file) => file.type.startsWith("image/"));
}
