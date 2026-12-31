import { ArrowRight, Plus } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClasses } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";
import Fold from "@/components/admin/Fold";
import { FounderEmailCard, RequestCard, type MatchedLead } from "@/components/admin/InboundCards";
import { EmailRow, PastRow, ResortButtons } from "@/components/admin/InboundRows";
import { FreshOnArrival } from "@/components/admin/overview/LiveRefresh";
import BusinessPanel from "@/components/admin/pipeline/BusinessPanel";
import AdminLink, { PendingFill } from "@/components/admin/shell/AdminLink";
import PageTop from "@/components/admin/shell/PageTop";
import PathBar from "@/components/admin/shell/PathBar";
import { CheckMailButton } from "@/components/admin/ThreadControls";
import { When } from "@/components/admin/ui";
import { businessPath } from "@/lib/adminPaths";
import { gmailLink } from "@/lib/attachments";
import { STEP_LABEL, stepNumber } from "@/lib/ladder";
import { MORE_ROWS, shownCount, visibleRows } from "@/lib/paging";
import { requireFounder } from "@/server/auth/session";
import { awaitsReplyAfterAnswer } from "@/lib/inbound";
import type { InboundRequest } from "@/server/db/schema";
import { inbox, type InboxItem } from "@/server/inbox";
import { leadMatcher } from "@/server/inbound/requests";
import { connectedMailboxes } from "@/server/mail/outbox";
import { pipelineRow } from "@/server/pipeline";
import { readStarted } from "@/server/requestCache";
import { SEGMENT, SEGMENT_TRACK, segmentState } from "@/components/admin/segment";
import { Card } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Inbox" };

type Query = { view?: string; b?: string; r?: string; n?: string };

/** How many conversations the list shows before "Show 50 more". */
const CONVERSATIONS_SHOWN = 50;

const inboxPath = (all: boolean, item?: Pick<InboxItem, "kind" | "id">, shown = CONVERSATIONS_SHOWN) => {
  const search = new URLSearchParams();
  if (all) search.set("view", "all");
  if (item) search.set(item.kind === "thread" ? "b" : "r", item.id);
  if (shown > CONVERSATIONS_SHOWN) search.set("n", String(shown));
  const text = search.toString();
  return text ? `/admin/inbox?${text}` : "/admin/inbox";
};

function Views({ all, waiting }: { all: boolean; waiting: number }) {
  const options = [
    { on: !all, href: "/admin/inbox", label: "Waits for you", count: waiting },
    { on: all, href: "/admin/inbox?view=all", label: "All", count: 0 },
  ];
  return (
    <div role="group" aria-label="Which conversations show" className={`${SEGMENT_TRACK} w-fit`}>
      {options.map((option) => (
        <AdminLink
          key={option.label}
          href={option.href}
          aria-current={option.on ? "true" : undefined}
          className={`${SEGMENT} inline-flex min-h-9 gap-1.5 px-3 ${segmentState(option.on)}`}
        >
          {option.label}
          {option.count > 0 && <span className="tabular-nums">{option.count}</span>}
        </AdminLink>
      ))}
    </div>
  );
}

function ItemRow({ item, all, selected, shown }: { item: InboxItem; all: boolean; selected: boolean; shown: number }) {
  const fresh = item.unread > 0 || (item.kind === "request" && item.waits);
  return (
    <AdminLink
      href={inboxPath(all, item, shown)}
      load={false}
      aria-current={selected ? "true" : undefined}
      className={`focus-visible:outline-ink relative isolate -mx-2 flex flex-col gap-0.5 rounded-xl px-3 py-2.5 transition-colors duration-150 focus-visible:outline-2 ${selected ? "lg:bg-surface lg:shadow-card" : "hover:bg-paper-shade"}`}
    >
      <span className="flex items-center gap-2">
        {fresh && !selected && <span className="bg-vermilion size-2 shrink-0 rounded-full" aria-hidden="true" />}
        <span className={`min-w-0 flex-1 truncate ${fresh ? "font-semibold" : "font-medium"}`}>{item.name}</span>
        <span className="text-ink-faint shrink-0 text-sm">
          <When date={item.at} />
        </span>
      </span>
      <span className="text-ink-soft line-clamp-2 text-sm">
        {item.ours ? "We wrote: " : ""}
        {item.preview}
      </span>
      {fresh && <span className="sr-only">Not read yet</span>}
      <PendingFill className="bg-surface shadow-card max-lg:bg-paper-shade max-lg:shadow-none" />
    </AdminLink>
  );
}

function List({ items, all, selectedId, shown = CONVERSATIONS_SHOWN }: { items: InboxItem[]; all: boolean; selectedId: string | null; shown?: number }) {
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`}>
          <ItemRow item={item} all={all} selected={item.id === selectedId} shown={shown} />
        </li>
      ))}
    </ul>
  );
}

/** The newest conversations, and the open one wherever it is, with the way to the next 50. */
function Conversations({ items, all, selected, shown }: { items: InboxItem[]; all: boolean; selected: InboxItem | null; shown: number }) {
  const rest = items.length - shown;
  const listed = visibleRows(items, shown, selected?.id ?? null, (item) => item.id).map(({ row }) => row);
  return (
    <div className="flex flex-col gap-2">
      <List items={listed} all={all} selectedId={selected?.id ?? null} shown={shown} />
      {rest > 0 && (
        <AdminLink href={inboxPath(all, selected ?? undefined, shown + MORE_ROWS)} scroll={false} load={false} className={buttonClasses("soft", "sm", "w-fit")}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          Show {Math.min(rest, MORE_ROWS)} more
        </AdminLink>
      )}
    </div>
  );
}

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="heading-page break-words">{title}</h2>
      {children}
    </div>
  );
}

/** A conversation with a business: who they are on the ladder, then their emails and everything else about them. */
async function Conversation({ id }: { id: string }) {
  const row = await pipelineRow(id);
  if (!row) return <p className="text-ink-faint">This business is gone.</p>;
  const number = stepNumber(row.place.step);
  return (
    <>
      <Heading title={row.business.businessName}>
        <Link href={businessPath(row.business.id)} className="text-ink-soft hover:text-ink focus-visible:outline-ink inline-flex w-fit items-center gap-1.5 rounded-control focus-visible:outline-2">
          {number ? `Step ${number} of 9: ${STEP_LABEL[row.place.step]}` : "Closed"}
          <ArrowRight size={14} weight="bold" aria-hidden="true" />
          <span className="sr-only">Open the business</span>
        </Link>
      </Heading>
      <BusinessPanel row={row} emailsOpen />
    </>
  );
}

/** Mail from someone who is not a business yet, with what a founder can do about its kind. */
async function gmailUrlOf({ mailboxId, gmailId }: InboundRequest) {
  const mailbox = (await connectedMailboxes()).find(({ id }) => id === mailboxId);
  return mailbox && gmailId ? gmailLink(mailbox.email, gmailId) : null;
}

async function Request({ request }: { request: InboundRequest }) {
  const gmailUrl = await gmailUrlOf(request);
  const heldCall = request.kind === "held" && request.source === "call";
  if (request.kind === "founder" || heldCall) return <FounderEmailCard request={request} gmailUrl={gmailUrl} />;
  if (request.kind === "request" || request.kind === "held") {
    const lead = (await leadMatcher())(request);
    const matched: MatchedLead = lead ? { id: lead.id, businessName: lead.businessName, stage: lead.stage } : null;
    return <RequestCard request={request} lead={matched} gmailUrl={gmailUrl} />;
  }
  if (awaitsReplyAfterAnswer(request)) return <FounderEmailCard request={request} gmailUrl={gmailUrl} />;
  const sorted = request.kind === "bot";
  return (
    <Card className="flex flex-col gap-3 p-5">
      <ul>
        <EmailRow request={request} actions={sorted ? undefined : <ResortButtons request={request} kinds={["request", "ignore"]} />} />
      </ul>
      <p className="text-ink-soft text-sm">{sorted ? "The Client care bot answers this email." : "The Client care bot has not sorted this email yet. You can sort it now."}</p>
    </Card>
  );
}

function Selected({ item }: { item: InboxItem }) {
  if (item.kind === "thread") return <Conversation id={item.id} />;
  return (
    <>
      <Heading title={item.name} />
      <Request request={item.request} />
    </>
  );
}

function Held({ items, all, selectedId }: { items: InboxItem[]; all: boolean; selectedId: string | null }) {
  if (items.length === 0) return null;
  return (
    <Fold title={`Held for review, ${items.length}`} open={items.some((item) => item.id === selectedId)}>
      <List items={items} all={all} selectedId={selectedId} />
    </Fold>
  );
}

function Past({ requests }: { requests: InboundRequest[] }) {
  if (requests.length === 0) return null;
  return (
    <Fold title={`Dealt with, ${requests.length}`}>
      <ul className="flex flex-col gap-3">
        {requests.map((request) => (
          <PastRow key={request.id} request={request} />
        ))}
      </ul>
    </Fold>
  );
}

/**
 * The people who wait for a founder's answer, and with All every conversation. On a laptop the list stays at the left
 * and the selected conversation opens beside it; on a phone a conversation is a screen with Back.
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireFounder();
  const readAt = readStarted();
  const query = await searchParams;
  const all = query.view === "all";
  const { waiting, all: everything, held, past } = await inbox();
  const items = all ? everything : waiting;
  const selectedId = query.b ?? query.r ?? null;
  // A conversation opened from a link stays open when it is not in the short list.
  const selected = selectedId ? ([...everything, ...held].find((item) => item.id === selectedId) ?? null) : null;
  const listHidden = selected ? "max-lg:hidden" : "";
  const shown = shownCount(query.n, CONVERSATIONS_SHOWN);

  return (
    <>
      <div className={listHidden}>
        <PageTop title="Inbox">
          <FreshOnArrival renderedAt={readAt} />
          <CheckMailButton />
        </PageTop>
      </div>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className={`flex flex-col gap-4 ${listHidden}`}>
          <Views all={all} waiting={waiting.length} />
          {items.length === 0 ? <EmptyState title={all ? "No conversations yet" : "Nobody waits for you"} /> : <Conversations items={items} all={all} selected={selected} shown={shown} />}
          <Held items={held} all={all} selectedId={selectedId} />
          {all && <Past requests={past} />}
        </div>
        <div className={`flex max-w-2xl min-w-0 flex-col gap-5 ${selected ? "" : "max-lg:hidden"}`}>
          {selected ? (
            <>
              <PathBar crumbs={[{ label: "Inbox", href: inboxPath(all, undefined, shown) }]} />
              <Selected item={selected} />
            </>
          ) : (
            <p className="text-ink-faint grid min-h-64 place-items-center text-center">Select a conversation. It opens here.</p>
          )}
        </div>
      </div>
    </>
  );
}
