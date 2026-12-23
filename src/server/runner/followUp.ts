import "server-only";
import { FAULT_STEP, founderNote, joinNotes, RETRY_NOTE } from "@/lib/previewJobs";
import type { Business, PreviewJob } from "../db/schema";
import { turnedAway } from "../leads/turnedAway";
import { activeJobFor, jobById, leadForJob, requestPreview } from "./jobs";

/** A job stopped for its faults keeps its note in the row, and retryBuild carries it: a new job now would fault too. */
const leftNotes = (job: PreviewJob) => Boolean(job.nextNote) && (job.status === "done" || (job.status === "failed" && job.step !== FAULT_STEP));

/**
 * What was written for this build that the owner's link doesn't show: all of it when the build failed, and also when
 * the new preview is held for a founder, because the next change request restores the version the owner saw.
 */
function wordsNotOnTheirLink(job: PreviewJob, lead: Business): string {
  const shown = job.status === "done" && lead.previewUrl === job.previewUrl;
  return job.kind === "preview" && !shown ? founderNote(job.note) : "";
}

/** Builds the notes that arrived too late for the job that just ended. */
export async function buildSavedNotes(jobId: string) {
  const job = await jobById(jobId);
  if (!job || !leftNotes(job)) return;
  const lead = await leadForJob(job);
  if (turnedAway(lead)) return;
  const earlier = (await activeJobFor(lead.id)) ? "" : wordsNotOnTheirLink(job, lead);
  // The retry's words mark the failed build's own notes as old, apart from what was written since.
  const retried = earlier && job.status === "failed" ? RETRY_NOTE : "";
  await requestPreview(lead, job.nextNoteBy, joinNotes(earlier, retried, job.nextNote));
}
