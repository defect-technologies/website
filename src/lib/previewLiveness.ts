/**
 * What a preview's address answered. "gone" is Vercel saying the deployment no longer exists: its retention deleted it
 * (410 DEPLOYMENT_DELETED) or there never was one there (404 DEPLOYMENT_NOT_FOUND). "unreachable" is anything else that
 * isn't a page: a timeout, a 5xx, a sign-in wall. That may pass, so it stops an email but never retires the preview.
 */
export type PreviewAnswer = { state: "up" } | { state: "gone"; why: string } | { state: "unreachable"; why: string };

const GONE_STATUSES = new Set([404, 410]);

/** The x-vercel-error codes of a deployment that no longer exists. */
export const GONE_ERRORS = new Set(["DEPLOYMENT_NOT_FOUND", "DEPLOYMENT_DELETED"]);

export function answerOf(status: number, vercelError: string | null): PreviewAnswer {
  if (GONE_STATUSES.has(status) || GONE_ERRORS.has(vercelError ?? "")) return { state: "gone", why: `Vercel answered ${status}${vercelError ? ` ${vercelError}` : ""}` };
  if (status < 400) return { state: "up" };
  return { state: "unreachable", why: `it answered ${status}` };
}

/** Why an email can't link to this preview right now, or null when it can. */
export function sendRefusal(previewUrl: string, answer: PreviewAnswer): string | null {
  if (answer.state === "up") return null;
  if (answer.state === "gone") return `Nothing was sent: the preview at ${previewUrl} is gone (${answer.why}). A new build or a founder flag takes it from here.`;
  return `Nothing was sent: the preview at ${previewUrl} didn't load (${answer.why}). Try again in a few minutes.`;
}
