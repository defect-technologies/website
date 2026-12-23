import "server-only";
import { FOUNDER_READS } from "@/lib/flags";
import type { Step } from "@/lib/ladder";
import type { InboundRequest } from "./db/schema";
import { awaitsReplyAfterAnswer, PREVIEW_LENGTH } from "@/lib/inbound";
import { openForFounders, openFromPeople, pastRequests } from "./inbound/requests";
import { pipeline, type PipelineRow } from "./pipeline";
import { threadsOnce } from "./requestCache";

/** A conversation with a business we know, or mail from someone who is not a business yet. */
export type InboxItem =
  | { kind: "thread"; id: string; name: string; preview: string; at: Date; unread: number; waits: boolean; ours: boolean; step: Step }
  | { kind: "request"; id: string; name: string; preview: string; at: Date; unread: number; waits: boolean; ours: boolean; request: InboundRequest };

/** Someone waits for a founder: a founder answers them themselves, or a card says their mail needs one. */
export const waitsForFounder = (row: PipelineRow) => row.place.cause === "yours_to_answer" || row.flags.some(({ flag }) => FOUNDER_READS.includes(flag.topic));

const requestName = (request: InboundRequest) => request.businessName || request.name || request.email;

/** A form shows what they told us; an email shows its subject, or its first words when it has none. */
const requestPreview = (request: InboundRequest) => (request.source === "email" ? request.subject || request.body : request.about || request.subject).slice(0, PREVIEW_LENGTH);

function requestItem(request: InboundRequest, waits: boolean): InboxItem {
  return { kind: "request", id: request.id, name: requestName(request), preview: requestPreview(request), at: request.at, unread: 0, waits, ours: false, request };
}

/**
 * Inbox as it is listed: who waits for a founder's answer, and every conversation, the newest first. Mail a bot answers
 * is in the full list only, and mail a program sent is in neither.
 * Forms held for review are their own list, so they add nothing to the count of who waits.
 */
export async function inbox() {
  const [threads, { rows }, forFounders, forBots, held, past] = await Promise.all([
    threadsOnce(),
    pipeline(),
    openForFounders(),
    openFromPeople(["bot"]),
    openFromPeople(["held"]),
    pastRequests(30),
  ]);
  const places = new Map(rows.map((row) => [row.business.id, row.place]));
  const waitingIds = new Set(rows.filter(waitsForFounder).map((row) => row.business.id));
  const conversations: InboxItem[] = threads.map((thread) => ({
    kind: "thread",
    id: thread.business.id,
    name: thread.business.businessName,
    preview: thread.lastBody,
    at: thread.lastAt,
    unread: thread.unread,
    waits: waitingIds.has(thread.business.id),
    ours: thread.lastDirection === "out",
    step: places.get(thread.business.id)?.step ?? "closed",
  }));
  const all = [
    ...conversations,
    ...forFounders.map((request) => requestItem(request, true)),
    ...forBots.filter((request) => !awaitsReplyAfterAnswer(request)).map((request) => requestItem(request, false)),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  return { waiting: all.filter((item) => item.waits), all, held: held.map((request) => requestItem(request, false)), past };
}

export type Inbox = Awaited<ReturnType<typeof inbox>>;
