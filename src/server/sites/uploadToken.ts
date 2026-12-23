import "server-only";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isUploadPathname, MAX_UPLOAD_BYTES, UPLOAD_CONTENT_TYPES } from "@/lib/siteImages";
import { env } from "../env";
import { mayEdit } from "./access";
import { clientSite } from "./clientSites";

const TOKEN_MINUTES = 10;

export type UploadReply = { status: number; body: object };

const refuse = (status: number, message: string): UploadReply => ({ status, body: { ok: false, message, issues: [] } });

/** What's wrong with the upload a browser asks for, or null when this site's editor may have a token for it. */
function problemWith(slug: string, body: { type?: unknown; payload?: { pathname?: unknown; multipart?: unknown } } | null): string | null {
  if (body?.type !== "blob.generate-client-token") return "This site doesn't take that kind of upload request.";
  if (!isUploadPathname(slug, body.payload?.pathname)) return "That photo can't be saved under that name.";
  return body.payload?.multipart ? "That photo is too large to upload." : null;
}

/** A short-lived token that lets the editor's browser upload one photo into its own site's folder. */
export async function issueUploadToken(session: { site: string; email: string }, body: unknown, request: Request): Promise<UploadReply> {
  const site = await clientSite(session.site);
  if (!site || !(await mayEdit(site, session.email))) return refuse(403, "You can't add photos to this site anymore.");
  const token = env.siteImagesToken();
  if (!token) return refuse(503, "Uploading photos isn't switched on yet. Paste a link to the photo instead.");
  const problem = problemWith(session.site, body as Parameters<typeof problemWith>[1]);
  if (problem) return refuse(400, problem);
  const reply = await handleUpload({
    token,
    request,
    body: body as HandleUploadBody,
    onBeforeGenerateToken: async () => ({
      allowedContentTypes: UPLOAD_CONTENT_TYPES,
      maximumSizeInBytes: MAX_UPLOAD_BYTES,
      addRandomSuffix: true,
      allowOverwrite: false,
      validUntil: Date.now() + TOKEN_MINUTES * 60 * 1000,
    }),
  }).catch((error: unknown) => {
    console.error(`[upload-token] ${session.site} failed`, error);
    return null;
  });
  return reply ? { status: 200, body: reply } : refuse(500, "Uploads aren't working right now. Paste a link to the photo instead, and let us know.");
}
