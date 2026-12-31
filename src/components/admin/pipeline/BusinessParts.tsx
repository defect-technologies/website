import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { BOT_LABEL, ownerOfStage } from "@/lib/bots";
import { isTest } from "@/lib/testBusiness";
import { passAction, releaseUnsentAction } from "@/app/admin/(panel)/pipeline/actions";
import { builtDesignFor } from "@/server/boards/builtDesign";
import type { Business, Message } from "@/server/db/schema";
import { devShortcutsEnabled, env } from "@/server/env";
import { launchDomainOf } from "@/server/integrations/domain";
import { buildCommand } from "@/server/leads/buildCommand";
import { founderLaunchBlocker } from "@/server/leads/testBusinesses";
import { oldSiteLossesFor } from "@/server/leads/oldSiteLosses";
import { phoneOf } from "@/server/prospects";
import { isClientLead } from "@/server/leads/retention";
import { domainOf } from "@/server/mail/mime";
import { connectedMailboxes } from "@/server/mail/outbox";
import { replyPlan } from "@/server/mail/route";
import { firstKindFor, linkBaseFor, previewLink } from "@/server/outreach/compose";
import type { outreachQueue, QueueItem } from "@/server/outreach/queue";
import { isUnconfirmedSend } from "@/server/outreach/send";
import type { PipelineRow } from "@/server/pipeline";
import { queueOnce } from "@/server/requestCache";
import { siteDetail, type SiteDetail } from "@/server/sites/siteDetail";
import OldSiteLosses from "@/components/OldSiteLosses";
import BrandFiles from "../BrandFiles";
import { readsLikeOptOut, Thread } from "../Conversation";
import BuiltFrom from "../designs/BuiltFrom";
import Fold from "../Fold";
import InspoPhotos from "../inspo/InspoPhotos";
import LeadForm from "../LeadForm";
import PreviewThumb from "../PreviewThumb";
import SiteHistory from "../SiteHistory";
import SpotCheckCard from "../SpotCheckCard";
import SubmitButton from "../SubmitButton";
import { OptOutButton } from "../ThreadControls";
import { KeyValue, Notice, SectionHeading, When } from "../ui";
import BotSwitch from "./BotSwitch";
import type { StepContext } from "./NextStep";
import { DeletePreviewButton, EraseBusinessButton } from "./RemovalButtons";
import ReportSwitch from "./ReportSwitch";
import WriteBox from "./WriteBox";
import AdminLink from "@/components/admin/shell/AdminLink";

const EVENTS_SHOWN = 3;

type Opened = { business: Business; detail: SiteDetail };

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="decoration-ink/30 hover:decoration-ink inline-flex items-center gap-1 underline underline-offset-4">
      {children}
      <ArrowSquareOut size={14} aria-hidden="true" />
    </a>
  );
}

/** A business that asked us has no audit; what it told us stands in for one. */
function originRows(business: Business): [string, ReactNode][] {
  if (business.source === "request") {
    const rows: [string, ReactNode][] = [["Source", "They asked us for a website"]];
    if (business.brief) rows.push(["What they told us", <span key="brief" className="whitespace-pre-wrap">{business.brief}</span>]);
    return rows;
  }
  return [
    ["Source", "Nightly search"],
    ["Their site", [business.platform, business.outdatedSignals || `outdated score ${business.outdatedScore}`].filter(Boolean).join(": ")],
    ["Niche and area", [business.niche, business.area].filter(Boolean).join(", ") || "Unknown"],
  ];
}

/** A test has no email, price or email link to show. */
function testFacts(business: Business): [string, ReactNode][] {
  const rows: [string, ReactNode][] = [
    ["Source", "A test, not a real business"],
    ["Website", business.website ? <ExternalLink href={business.website}>{business.website.replace(/^https?:\/\//, "")}</ExternalLink> : "None"],
    ["Launch address", launchDomainOf(business)],
  ];
  if (business.brief) rows.push(["What the builder gets", <span key="brief" className="whitespace-pre-wrap">{business.brief}</span>]);
  return rows;
}

function facts(business: Business): [string, ReactNode][] {
  if (isTest(business)) return testFacts(business);
  const rows: [string, ReactNode][] = [
    ["Email", business.email || "None"],
    ["Website", business.website ? <ExternalLink href={business.website}>{business.website.replace(/^https?:\/\//, "")}</ExternalLink> : "None"],
    ["Price", business.priceArm ? `$${business.priceArm} a month` : "Not set"],
    ...originRows(business),
    ["Link in emails", <span key="link" className="font-mono text-sm break-all">{previewLink(business, linkBaseFor(firstKindFor(business)))}</span>],
  ];
  if (business.clickCount > 0) rows.push(["Opens", <span key="opens">{business.clickCount}, first <When date={business.clickedAt} /></span>]);
  if (business.placeId) rows.push(["Google Maps", <ExternalLink key="maps" href={`https://www.google.com/maps/place/?q=place_id:${business.placeId}`}>Open</ExternalLink>]);
  if (business.plan) rows.push(["Plan", business.plan]);
  if (business.dnsBackup) rows.push(["Old domain settings", <pre key="dns" className="overflow-x-auto font-mono text-xs">{business.dnsBackup}</pre>]);
  return rows;
}

const CAN_PASS: Business["stage"][] = ["new", "preview_built", "sent", "clicked", "replied"];

/**
 * The ways a founder ends a business: pass on it, which can be undone, mark it opted out, which cannot, and for one that
 * never paid, delete its preview or everything about it.
 */
function Ending({ business, client }: { business: Business; client: boolean }) {
  const canPass = CAN_PASS.includes(business.stage);
  if (!canPass && client) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canPass && (
        <form action={passAction}>
          <input type="hidden" name="id" value={business.id} />
          <SubmitButton variant="ghost" size="sm" className="text-bad hover:text-bad">
            Pass on this business
          </SubmitButton>
        </form>
      )}
      {canPass && !client && business.email && <OptOutButton businessId={business.id} domain={domainOf(business.email)} suggested={false} />}
      {!client && business.previewUrl && <DeletePreviewButton businessId={business.id} />}
      {!client && <EraseBusinessButton businessId={business.id} />}
    </div>
  );
}

/** Everything we hold about a business, with the ways to change it and to end it. `picture` is left out where the page shows their site already. */
export async function Details({ business, detail, picture = true }: Opened & { picture?: boolean }) {
  const [design, client] = await Promise.all([business.previewUrl ? builtDesignFor(business.id) : null, isClientLead(business.id)]);
  return (
    <Fold title="Details">
      <KeyValue rows={facts(business)} />
      {picture && business.previewUrl && (
        <div className="max-w-sm">
          <PreviewThumb url={business.previewUrl} name={business.businessName} />
        </div>
      )}
      {design && <BuiltFrom design={design} />}
      {detail.site && (
        <AdminLink href={`/admin/sites/live/${encodeURIComponent(detail.site.slug)}`} className="text-ink-soft hover:text-ink w-fit text-sm font-medium underline underline-offset-4">
          Owner, editors and sign-in links
        </AdminLink>
      )}
      {!isTest(business) && (
        <Fold title="Change the details">
          <LeadForm business={business} />
        </Fold>
      )}
      <BrandFiles leadId={business.id} files={detail.brand} canUpload={Boolean(env.brandFilesToken())} />
      <InspoPhotos leadId={business.id} photos={detail.inspo.map(({ id, url, note }) => ({ id, url, note }))} heading="h3" />
      <Ending business={business} client={client} />
    </Fold>
  );
}

export function Events({ detail }: { detail: SiteDetail }) {
  const older = detail.history.slice(EVENTS_SHOWN);
  return (
    <div className="flex flex-col gap-1">
      <SiteHistory items={detail.history.slice(0, EVENTS_SHOWN)} />
      {older.length > 0 && (
        <Fold title={older.length === 1 ? "1 older event" : `${older.length} older events`}>
          <SiteHistory items={older} />
        </Fold>
      )}
    </div>
  );
}

/** The step card sends the founder to this box to answer them. */
const awaitsOurAnswer = (row: PipelineRow) => ["yours_to_answer", "talking_ours"].includes(row.beneath.cause);

function queueItemFor(queue: Awaited<ReturnType<typeof outreachQueue>>, businessId: string): QueueItem | null {
  return [...queue.requested, ...queue.firstEmails, ...queue.followUps].find((item) => item.business.id === businessId) ?? null;
}

export async function contextFor(row: PipelineRow): Promise<StepContext> {
  const [detail, queue, phone] = await Promise.all([siteDetail(row.business), queueOnce(), row.beneath.cause === "found_no_email" ? phoneOf(row.business.id) : ""]);
  return {
    row,
    detail,
    queueItem: queueItemFor(queue, row.business.id),
    limitReached: queue.sentToday >= queue.settings.dailyLimit,
    outreach: queue.settings,
    command: buildCommand(row.business),
    canLaunch: !founderLaunchBlocker(row.business),
    launchDomain: launchDomainOf(row.business),
    phone,
  };
}

/** Where an email from the panel would go and which inbox would send it, or nowhere when none may. */
async function emailRoute(business: Business, thread: Message[]) {
  if (isTest(business)) return { emailTo: null, emailFrom: null };
  const mailboxes = await connectedMailboxes();
  const { to, mailbox } = replyPlan(business, thread, mailboxes);
  const reachable = business.stage !== "opted_out" && Boolean(mailbox || devShortcutsEnabled);
  return { emailTo: reachable ? to || null : null, emailFrom: mailbox?.email ?? null };
}

/** What a founder must settle before anything else is true: a send that Gmail never confirmed, and an email that reads like a no. */
export function Warnings({ business, detail }: Opened) {
  return (
    <>
      {isUnconfirmedSend(business) && <UnconfirmedSend businessId={business.id} />}
      {readsLikeOptOut(business, detail.thread) && <Notice tone="warn">Their last email reads like a no. You can mark them opted out in Details.</Notice>}
    </>
  );
}

function UnconfirmedSend({ businessId }: { businessId: string }) {
  return (
    <Notice tone="warn">
      <form action={releaseUnsentAction.bind(null, businessId)} className="flex flex-wrap items-center gap-3">
        <p>Gmail did not confirm the first email. Check Sent in Gmail.</p>
        <SubmitButton variant="soft" size="sm">
          It was not sent
        </SubmitButton>
      </form>
    </Notice>
  );
}

/** The emails in full, folded under their count. */
export async function Emails({ business, detail, open = false }: Opened & { open?: boolean }) {
  const { thread } = detail;
  if (thread.length === 0) return null;
  return (
    <Fold title={thread.length === 1 ? "1 email" : `${thread.length} emails`} open={open}>
      <Thread business={business} thread={thread} mailboxes={await connectedMailboxes()} />
    </Fold>
  );
}

/** The box for a note or an email. It opens as an email when the owner waits for this founder's answer. */
export async function Write({ row, detail }: { row: PipelineRow; detail: SiteDetail }) {
  const { business } = row;
  const { emailTo, emailFrom } = await emailRoute(business, detail.thread);
  return <WriteBox key={business.id} businessId={business.id} emailTo={emailTo} emailFrom={emailFrom} startAs={awaitsOurAnswer(row) ? "email" : "note"} />;
}

/** What goes to this business by itself: a bot's answers, and a client's monthly report. */
export function Switches({ business }: { business: Business }) {
  // A bot writes to a business only once it has had its first email, so the switch starts there.
  const bot = business.firstSentAt || business.paidAt ? ownerOfStage(business.stage) : null;
  return (
    <>
      {bot && <BotSwitch businessId={business.id} botName={BOT_LABEL[bot]} founderAnswers={business.founderAnswers} />}
      {business.paidAt && <ReportSwitch businessId={business.id} stopped={Boolean(business.reportStoppedAt)} />}
    </>
  );
}

export async function Losses({ business }: { business: Business }) {
  if (isTest(business)) return null;
  return <OldSiteLosses sentences={await oldSiteLossesFor(business)} heading={<SectionHeading>Not on their new website</SectionHeading>} note="Their welcome page lists these before they pay." />;
}

export function SpotChecks({ detail }: { detail: SiteDetail }) {
  return detail.spotChecks.map((check) => (
    <Fold key={check.check.id} title="Rate this site: it was picked for a spot check">
      <SpotCheckCard row={check} />
    </Fold>
  ));
}
