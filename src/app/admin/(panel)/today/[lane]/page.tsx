import { ArrowCounterClockwise, ArrowRight, GearSix, X } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { buttonClasses, ButtonLink } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";
import FlagCard from "@/components/admin/FlagCard";
import BusinessPanel from "@/components/admin/pipeline/BusinessPanel";
import QueueCard from "@/components/admin/QueueCard";
import SettleCard from "@/components/admin/SettleCard";
import SearchButton from "@/components/admin/shell/SearchButton";
import { Pager, type PagerLinks } from "@/components/admin/shell/PathBar";
import SpotCheckCard from "@/components/admin/SpotCheckCard";
import SubmitButton from "@/components/admin/SubmitButton";
import { Card, Notice } from "@/components/admin/ui";
import { putBackAction } from "@/app/admin/(panel)/pipeline/actions";
import { businessPath, settingsPath } from "@/lib/adminPaths";
import { requireFounder } from "@/server/auth/session";
import { businessById } from "@/server/leads/businesses";
import { emailSetupProblems } from "@/server/outreach/compose";
import { queueOnce } from "@/server/requestCache";
import { hasOwnPage, isLane, laneItems, type Lane, type LaneItem } from "@/server/today";
import AdminLink from "@/components/admin/shell/AdminLink";

type Props = { params: Promise<{ lane: string }>; searchParams: Promise<{ at?: string; passed?: string }> };

const TITLE: Record<Lane, string> = { designs: "Choose designs", sites: "Check sites", replies: "Answer owners", questions: "Answer the bots", builds: "Fix builds", emails: "Send emails", ratings: "Rate sites", settle: "Settle up" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lane } = await params;
  return { title: isLane(lane) ? TITLE[lane] : "Today" };
}

const NAMED_BY_PAGE: LaneItem["kind"][] = ["build", "question"];

const lanePath = (lane: Lane, at: number) => `/admin/today/${lane}?at=${at}`;

function pagerFor(lane: Lane, at: number, of: number): PagerLinks {
  return { at, of, previous: at > 1 ? lanePath(lane, at - 1) : null, next: at < of ? lanePath(lane, at + 1) : null };
}

function BusinessLink({ id }: { id: string | null }) {
  if (!id) return null;
  return (
    <AdminLink href={businessPath(id)} className="text-ink-soft hover:text-ink focus-visible:outline-ink inline-flex min-h-11 w-fit items-center gap-1.5 rounded-control text-sm font-medium focus-visible:outline-2">
      Open the business
      <ArrowRight size={14} weight="bold" aria-hidden="true" />
    </AdminLink>
  );
}

/** Who was just passed on, with the way back. It reads the business, so it stays until the pass is undone. */
async function PassedRow({ id }: { id?: string }) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const business = await businessById(id);
  if (business?.stage !== "lost") return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <p role="status" className="text-ink-soft">
        You passed on {business.businessName}. It&apos;s in Closed.
      </p>
      <form action={putBackAction}>
        <input type="hidden" name="id" value={business.id} />
        <SubmitButton size="sm" variant="ghost" icon={<ArrowCounterClockwise size={16} aria-hidden="true" />}>
          Undo
        </SubmitButton>
      </form>
    </Card>
  );
}

function SetupRow() {
  return (
    <Notice tone="warn">
      <span className="flex flex-wrap items-center justify-between gap-3">
        Email isn&apos;t set up yet
        <ButtonLink href={settingsPath("emails")} variant="soft" size="sm" icon={<GearSix size={16} aria-hidden="true" />}>
          Set up email
        </ButtonLink>
      </span>
    </Notice>
  );
}

type EmailCard = { setupProblems: string[]; lane: { at: number; next: string } };

/** The one thing to act on now, as the card its kind of work already has. */
function Item({ item, email }: { item: LaneItem; email: EmailCard }): ReactNode {
  if (item.kind === "question") {
    return (
      <>
        <FlagCard row={item.flag} />
        <BusinessLink id={item.flag.flag.businessId} />
      </>
    );
  }
  if (item.kind === "build") return <BusinessPanel row={item.row} />;
  if (item.kind === "email") return <QueueCard {...item.email} {...email} limitReached={item.limitReached} />;
  if (item.kind === "rating") return <SpotCheckCard row={item.check} />;
  return <SettleCard balance={item.balance} isDue />;
}

function Top({ title, pager }: { title: string; pager: PagerLinks | null }) {
  return (
    <header className="flex items-center justify-between gap-3">
      <AdminLink href="/admin" className={buttonClasses("soft", "sm")}>
        <X size={16} weight="bold" aria-hidden="true" />
        Close
      </AdminLink>
      <p className="text-ink-soft min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
      {pager && pager.of > 1 && <Pager pager={pager} noun="item" />}
      <SearchButton className="lg:hidden" />
    </header>
  );
}

/**
 * One kind of today's work, one item at a time on the full screen: Close goes back to Today, and the arrows go to the
 * item before and after. An item that is dealt with leaves the list, so the next one takes its place.
 */
export default async function LanePage({ params, searchParams }: Props) {
  await requireFounder();
  const { lane } = await params;
  if (!isLane(lane)) notFound();
  // Designs and sites are taken one at a time on their own pages, and replies in Inbox.
  if (hasOwnPage(lane)) redirect("/admin");
  const items = await laneItems(lane);
  const query = await searchParams;
  const passed = lane === "emails" ? query.passed : undefined;
  if (items.length === 0) {
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <Top title={TITLE[lane]} pager={null} />
        <PassedRow id={passed} />
        <EmptyState title="Nothing more waits here" action={<ButtonLink href="/admin" variant="soft" icon={<ArrowRight size={18} aria-hidden="true" />}>Back to Today</ButtonLink>} />
      </div>
    );
  }
  const at = Math.min(Math.max(Number(query.at) || 1, 1), items.length);
  const item = items[at - 1];
  const setupProblems = item.kind === "email" ? emailSetupProblems((await queueOnce()).settings) : [];
  const later = { at, next: at < items.length ? lanePath(lane, at + 1) : "/admin" };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Top title={TITLE[lane]} pager={pagerFor(lane, at, items.length)} />
      <PassedRow id={passed} />
      {setupProblems.length > 0 && <SetupRow />}
      {/* The cards for an email, a rating and a month name their own subject; a build and a question do not. */}
      {NAMED_BY_PAGE.includes(item.kind) ? <h1 className="heading-page break-words">{item.title}</h1> : <h1 className="sr-only">{item.title}</h1>}
      {/* The key gives each item its own card state: a card that shows "Sent" must not carry it to the next business. */}
      <div key={item.id} className="flex flex-col gap-4">
        <Item item={item} email={{ setupProblems, lane: later }} />
      </div>
    </div>
  );
}
