import { requireFounder } from "@/server/auth/session";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";
import QueuedStudio from "@/components/admin/review/QueuedStudio";
import type { StudioActions, StudioPaths } from "@/components/admin/review/StudioContext";
import { returnPath } from "@/lib/adminPaths";
import { sitesToCheck } from "@/server/pipeline";
import { reviewQueue } from "@/server/review/queue";
import { answerProposalAction, approveReviewAction, reviewAsksAction, sendReviewAction, splitSpokenNotesAction } from "./studioActions";

export const metadata: Metadata = { title: "Review" };

const FOUNDER_STUDIO: StudioActions = { send: sendReviewAction, approve: approveReviewAction, splitSpoken: splitSpokenNotesAction, asks: reviewAsksAction, answerProposal: answerProposalAction };

function founderPaths(from: string | undefined): StudioPaths {
  const back = returnPath(from);
  return { close: back, closeLabel: "Close and go back", review: "/admin/review", done: back, from, canSearch: true };
}

/** One preview at a time: point at what's wrong, say it, and send it all back to the builder in one go. */
export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ id?: string; from?: string }> }) {
  await requireFounder();
  const { id, from } = await searchParams;
  // The sites Pipeline lists under Check, so the count here is the count there.
  const toCheck = await sitesToCheck(id);
  const queue = await reviewQueue(60, toCheck);
  if (!queue.length) {
    return (
      <EmptyState title="Every preview has been reviewed" action={<ButtonLink href="/admin/pipeline/build" variant="soft" icon={<CheckCircle size={18} aria-hidden="true" />}>See what&rsquo;s building</ButtonLink>}>
        New previews land here as the runner finishes them.
      </EmptyState>
    );
  }
  return <QueuedStudio queue={queue} id={id} actions={FOUNDER_STUDIO} paths={founderPaths(from)} />;
}
