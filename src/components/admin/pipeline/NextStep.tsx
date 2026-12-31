import { ArrowCounterClockwise, ArrowLineUp, ArrowRight, ArrowsClockwise, ArrowUUpLeft, Eye, Globe, Hammer, PaperPlaneTilt, RocketLaunch, WarningCircle, XCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { passAction, putBackAction, retryBuildAction } from "@/app/admin/(panel)/pipeline/actions";
import { approvePreviewAction, launchSiteAction, requestPreviewAction, runNextAction, settleAbandonedJobAction } from "@/app/admin/(panel)/sites/actions";
import { buttonClasses } from "@/components/Button";
import type { OutreachSettings } from "@/lib/emailTemplate";
import { isTest } from "@/lib/testBusiness";
import { businessPath, reviewPath } from "@/lib/adminPaths";
import { planHasEnded } from "@/lib/cancellation";
import { causeSpec, type Cause } from "@/lib/ladder";
import { isCancelled } from "@/lib/previewJobs";
import { skipReason } from "@/lib/skipReason";
import { standingOf } from "@/lib/standing";
import type { Business } from "@/server/db/schema";
import type { QueueItem } from "@/server/outreach/queue";
import type { PipelineRow } from "@/server/pipeline";
import { failureReason } from "@/server/runner/diagnose";
import type { QueuedBuild } from "@/server/runner/status";
import type { SiteDetail } from "@/server/sites/siteDetail";
import BuildProgress, { clockTime } from "../BuildProgress";
import CopyCommand from "../CopyCommand";
import { TextAreaField } from "../fields";
import FlagCard from "../FlagCard";
import Fold from "../Fold";
import OpenEditorButton from "../OpenEditorButton";
import QueueCard from "../QueueCard";
import SubmitButton from "../SubmitButton";
import { StatusMark, When } from "../ui";
import AddEmail from "./AddEmail";
import { TakeDownTestButton } from "./RemovalButtons";
import SendNow from "./SendNow";
import AdminLink from "@/components/admin/shell/AdminLink";
import { Card } from "../ui";

/** Everything a card may need about the open business, read once by the panel. */
export type StepContext = {
  row: PipelineRow;
  detail: SiteDetail;
  /** The email that waits to go out to this business, when one does. */
  queueItem: QueueItem | null;
  limitReached: boolean;
  outreach: OutreachSettings;
  /** The command that builds the site on a founder's own computer, once the lead has its price. */
  command: string | null;
  canLaunch: boolean;
  launchDomain: string | null;
  /** Their phone number from the nightly search, looked up only for a business with no email address. */
  phone: string;
  /** The page shows their site as a picture that opens it, so no button has to. */
  pictured?: boolean;
  /** The bot that should do the step's work doesn't run, so the card doesn't promise it. */
  botIsOff?: boolean;
};

export type CardParts = { say: string; warn?: string; sub?: ReactNode; actions?: ReactNode; body?: ReactNode; more?: ReactNode; moreTitle?: string };

function Shell({ stuck, say, warn, sub, actions, body, more, moreTitle = "More actions" }: CardParts & { stuck: boolean }) {
  return (
    <Card as="section" className="flex flex-col gap-3 p-5">
      {stuck && <StatusMark icon={WarningCircle} tone="bad" label="Stuck" detail="Nothing moves this business until a founder acts." />}
      {warn && <StatusMark icon={WarningCircle} tone="warn" label={warn} />}
      <h4 className="text-2xl leading-tight font-semibold text-balance">{say}</h4>
      {sub && <div className="text-ink-soft max-w-prose text-pretty">{sub}</div>}
      {body}
      {actions && <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>}
      {more && <Fold title={moreTitle}>{more}</Fold>}
    </Card>
  );
}

type ActionProps = { action: (form: FormData) => Promise<void>; id: string; children: ReactNode; icon?: ReactNode; variant?: "solid" | "soft" | "ghost"; fields?: Record<string, string> };

function Action({ action, id, children, icon, variant = "solid", fields = {} }: ActionProps) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton variant={variant} icon={icon}>
        {children}
      </SubmitButton>
    </form>
  );
}

function PreviewLink({ context: { row, pictured } }: { context: StepContext }) {
  const { previewUrl } = row.business;
  if (!previewUrl || pictured) return null;
  return (
    <a href={previewUrl} target="_blank" rel="noreferrer" className={buttonClasses("soft")}>
      <Eye size={18} aria-hidden="true" />
      Open preview
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** A note written while a build is queued or in work is kept for it, so the form says when the note is built. */
function NoteBuild({ context: { row, detail }, label }: { context: StepContext; label: string }) {
  const { business } = row;
  const busy = detail.build?.kind === "queued" || detail.build?.kind === "current";
  return (
    <form action={requestPreviewAction} className="flex flex-col gap-3">
      {busy && <p className="text-ink-soft text-sm text-pretty">A build is already on its way. This note is built with it or right after it.</p>}
      <input type="hidden" name="id" value={business.id} />
      <TextAreaField label="What the builder must change" name="note" id={`note-${business.id}`} rows={3} required maxLength={2000} />
      <SubmitButton className="w-fit" icon={<ArrowsClockwise size={18} aria-hidden="true" />}>
        {label}
      </SubmitButton>
    </form>
  );
}

function OwnComputer({ command }: { command: string | null }) {
  if (!command) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ink-soft text-sm">To build it on your computer, run this command.</p>
      <CopyCommand command={command} />
    </div>
  );
}

const startNow = (business: Business, label = "Start now") => (
  <Action action={requestPreviewAction} id={business.id} icon={<Hammer size={18} aria-hidden="true" />}>
    {label}
  </Action>
);

/** Where a founder can look for an address: their site, their Google listing, their Instagram, their phone and a web search. */
function placesToLook({ row: { business }, phone }: StepContext): [string, string][] {
  const search = [`"${business.businessName}"`, business.area, "email"].filter(Boolean).join(" ");
  const places: [string, string][] = [
    ["Their website", business.website],
    ["Google Maps", business.placeId ? `https://www.google.com/maps/place/?q=place_id:${business.placeId}` : ""],
    ["Instagram", business.instagram ? `https://instagram.com/${business.instagram}` : ""],
    [`Call ${phone}`, phone ? `tel:${phone.replace(/[^+\d]/g, "")}` : ""],
    ["Search the web", `https://www.google.com/search?q=${encodeURIComponent(search)}`],
  ];
  return places.filter(([, href]) => href);
}

function noEmailCard(context: StepContext): CardParts {
  const { business } = context.row;
  const bounced = business.bouncedEmail && business.email.toLowerCase() === business.bouncedEmail;
  const asked = context.detail.jobs[0]?.status === "queued";
  return {
    warn: "On hold",
    say: bounced ? "Their email address bounced" : "We don't know how to email them",
    sub: asked ? "The work you asked for is saved. It starts once they have an address." : "Nothing is designed or built for them until they have an address.",
    body: (
      <>
        <AddEmail businessId={business.id} />
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {placesToLook(context).map(([label, href]) => (
            <li key={label}>
              <a href={href} target="_blank" rel="noreferrer" className="decoration-ink/30 hover:decoration-ink underline underline-offset-4">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </>
    ),
  };
}

function foundCard(context: StepContext): CardParts {
  const { row, command } = context;
  const { business } = row;
  const note = <NoteBuild context={context} label="Start with this note" />;
  if (row.place.cause === "found_no_website") return { say: "It has no website", sub: "The runner starts only a business with a website to work from. Add a note that says what the site needs, or pass on this business.", body: note };
  const more = (
    <>
      {note}
      <OwnComputer command={command} />
    </>
  );
  if (row.place.cause === "found_idle") return { say: "It was not started again", sub: "A build was asked for before, so the runner does not start this business by itself.", actions: startNow(business), more };
  return { say: "It waits for the runner", sub: "The runner starts the most outdated site first. You can start this one now.", actions: startNow(business), more };
}

/** The runner turned a build down. A founder builds it anyway with one press, with a note if there is something to say. */
function BuildAnyway({ business }: { business: Business }) {
  return (
    <form action={requestPreviewAction} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={business.id} />
      <input type="hidden" name="anyway" value="yes" />
      <TextAreaField label="Note for the builder (optional)" name="note" id={`anyway-${business.id}`} rows={2} maxLength={2000} className="min-h-16" />
      <SubmitButton variant="solid" className="w-fit" icon={<Hammer size={18} aria-hidden="true" />}>
        Build it anyway
      </SubmitButton>
    </form>
  );
}

function PassOn({ business }: { business: Business }) {
  return (
    <Action action={passAction} id={business.id} variant="ghost" icon={<XCircle size={18} aria-hidden="true" />}>
      Pass on this business
    </Action>
  );
}

const cancelledCard = ({ row }: StepContext): CardParts => ({
  say: "The build was cancelled because they opted out",
  sub: "Their email, website or Google listing is on the do-not-contact list, so nothing is built for them or sent to them.",
  actions: row.place.step !== "closed" && <PassOn business={row.business} />,
});

function skippedCard(context: StepContext): CardParts {
  const { row, detail } = context;
  if (isCancelled(detail.jobs[0])) return cancelledCard(context);
  const { because, words } = skipReason(detail.jobs[0]?.criticVerdict ?? "");
  const asked = row.place.cause === "build_skipped";
  return {
    say: asked ? `The runner skipped your build because ${because}` : `Skipped because ${because}`,
    sub: words,
    body: <BuildAnyway business={row.business} />,
    actions: asked && <PassOn business={row.business} />,
  };
}

/** When a queued job starts: at a time, or after the job ahead of it when the current one runs long. */
function startWords({ job, position }: { job: QueuedBuild; position: number }, now: number): string {
  if (!job.after) return `around ${clockTime(job.startsAt, now)}`;
  return `when it finishes ${job.after}${position === 1 ? ", which is running long" : ""}`;
}

function buildInWork({ row, detail }: StepContext, drawing: boolean): CardParts {
  const build = detail.build;
  const what = drawing ? "three designs" : "the site";
  if (build?.kind === "current") return { say: drawing ? "The runner draws three designs now" : "The runner builds the site now", body: <BuildProgress step={build.job.step} eta={build.job.eta} now={detail.now} drawing={drawing} /> };
  if (build?.kind === "queued") {
    const first = build.position === 1;
    return {
      say: `Number ${build.position} in the queue`,
      sub: `The runner starts ${what} ${startWords(build, detail.now)}.`,
      actions: first ? undefined : (
        <Action action={runNextAction} id={build.job.id} variant="soft" icon={<ArrowLineUp size={18} weight="bold" aria-hidden="true" />}>
          Move to the front
        </Action>
      ),
    };
  }
  return { say: drawing ? "New designs are due" : "The build is due", sub: `The runner takes ${what} on its next turn.`, actions: startNow(row.business, "Put it in the queue") };
}

function failedCard(context: StepContext): CardParts {
  const { row, detail, command } = context;
  const job = detail.jobs[0];
  if (isCancelled(job)) return cancelledCard(context);
  const verdict = job?.criticVerdict || failureReason(job?.logTail ?? "") || "The runner stopped and gave no reason.";
  return {
    say: "The build failed",
    sub: (
      <>
        <p>{verdict}</p>
        {job?.finishedAt && (
          <p className="text-ink-faint text-sm">
            It stopped <When date={job.finishedAt} />.
          </p>
        )}
      </>
    ),
    actions: (
      <Action action={retryBuildAction} id={row.business.id} icon={<ArrowCounterClockwise size={18} aria-hidden="true" />}>
        Retry build
      </Action>
    ),
    more: (
      <>
        <NoteBuild context={context} label="Build with this note" />
        <OwnComputer command={command} />
      </>
    ),
  };
}

function abandonedCard({ detail }: StepContext): CardParts {
  const job = detail.build?.kind === "abandoned" ? detail.build.job : detail.jobs[0];
  if (!job) return { say: "The runner left this build" };
  return {
    say: "The runner left this build",
    sub: "It builds one site at a time, and it took another site before it finished this one.",
    actions: (
      <Action action={settleAbandonedJobAction} id={job.id} fields={{ intent: "requeue" }} icon={<ArrowCounterClockwise size={18} aria-hidden="true" />}>
        Put back in the queue
      </Action>
    ),
    more: (
      <Action action={settleAbandonedJobAction} id={job.id} fields={{ intent: "fail" }} variant="soft" icon={<XCircle size={18} aria-hidden="true" />}>
        Mark it failed
      </Action>
    ),
  };
}

const CHECK_SAY: Partial<Record<Cause, string>> = { check_repair: "The repair is done and waits for your check", check_held: "The outside reviewer wants changes", check_waiting: "The site is built and waits for your check" };

function checkCard(context: StepContext): CardParts {
  const { row } = context;
  const { business } = row;
  const held = row.place.cause === "check_held";
  return {
    say: CHECK_SAY[row.place.cause] ?? "It waits for your check",
    sub: `You approve it, or you send notes to the builder. ${isTest(business) ? "You can launch it after an approval." : "The first email goes out only after an approval."}`,
    actions: (
      <>
        <AdminLink href={reviewPath(business.id, businessPath(business.id))} className={buttonClasses("solid")}>
          Check the site
          <ArrowRight size={18} aria-hidden="true" />
        </AdminLink>
        <PreviewLink context={context} />
      </>
    ),
    more: (
      <>
        {held && (
          <Action action={approvePreviewAction} id={business.id} variant="soft" icon={<PaperPlaneTilt size={18} aria-hidden="true" />}>
            Approve it as it is
          </Action>
        )}
        <NoteBuild context={context} label="Rebuild with this note" />
      </>
    ),
  };
}

function BlockerList({ blockers }: { blockers: string[] }) {
  return (
    <ul className="text-bad list-disc pl-5">
      {blockers.map((blocker) => (
        <li key={blocker}>{blocker}</li>
      ))}
    </ul>
  );
}

const SEND_SAY: Partial<Record<Cause, string>> = { send_blocked: "The email cannot go out", send_manual: "It waits for you to send", send_ready: "The email goes out in work hours" };

function sendCard({ row, queueItem, limitReached, outreach }: StepContext): CardParts {
  const cause = row.place.cause;
  const capped = limitReached && queueItem?.kind !== "requested";
  const blocked = cause === "send_blocked";
  const email = queueItem && <QueueCard {...queueItem} limitReached={capped} plain />;
  const pace = `Auto-send sends ${outreach.dailyLimit} emails each day, Monday to Friday, 9 to 4 in Los Angeles.`;
  return {
    say: SEND_SAY[cause] ?? "It waits for its first email",
    body: blocked && email,
    sub: blocked ? <BlockerList blockers={row.sendBlockers} /> : cause === "send_ready" ? pace : capped ? `Today's ${outreach.dailyLimit} emails are sent. This one can go tomorrow.` : undefined,
    actions: queueItem && !blocked && <SendNow kind={queueItem.kind} businessId={row.business.id} to={row.business.email} disabled={capped} />,
    more: !blocked && email,
    moreTitle: "Read or change the email",
  };
}

function emailedSay(business: Business, cause: Cause): string {
  if (cause === "emailed_opened") return business.clickCount === 1 ? "They opened the preview one time" : `They opened the preview ${business.clickCount} times`;
  return cause === "emailed_followed_up" ? "They got the follow-up" : "We emailed them and wait for a reply";
}

function emailedCard(context: StepContext): CardParts {
  const { row, queueItem, limitReached, outreach } = context;
  const { business } = row;
  const followUp = business.followUpSentAt ? "No more email goes out by itself." : `One follow-up goes out ${outreach.followUpAfterDays} days after the first email.`;
  return {
    say: emailedSay(business, row.place.cause),
    sub: followUp,
    actions: <PreviewLink context={context} />,
    more: queueItem ? <QueueCard {...queueItem} limitReached={limitReached} plain /> : <NoteBuild context={context} label="Rebuild with this note" />,
  };
}

function followUpCard({ row, queueItem, limitReached }: StepContext): CardParts {
  const blocked = queueItem?.blockers ?? [];
  return {
    say: "A follow-up waits for you to send",
    sub: blocked.length > 0 ? <BlockerList blockers={blocked} /> : undefined,
    actions: queueItem && blocked.length === 0 && <SendNow kind="follow_up" businessId={row.business.id} to={row.business.email} disabled={limitReached} />,
    more: queueItem && <QueueCard {...queueItem} limitReached={limitReached} plain />,
    moreTitle: "Read or change the email",
  };
}

function talkingCard(context: StepContext): CardParts {
  const { row } = context;
  const ours = row.place.cause === "talking_ours";
  return {
    say: ours ? "They wrote to us" : "We answered and wait for them",
    sub: context.botIsOff ? "Answer them, and send the checkout link if they are interested." : "The Outreach bot answers their emails and sends an interested owner the checkout link.",
    actions: (
      <>
        <a href={`#write-${row.business.id}`} className={buttonClasses(ours ? "solid" : "soft")}>
          Answer myself
        </a>
        <PreviewLink context={context} />
      </>
    ),
    more: <NoteBuild context={context} label="Rebuild with this note" />,
  };
}

function LaunchButton({ business, domain }: { business: Business; domain: string | null }) {
  return (
    <form action={launchSiteAction} className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <input type="hidden" name="id" value={business.id} />
      <SubmitButton variant="solid" icon={<RocketLaunch size={18} aria-hidden="true" />}>
        {business.vercelProjectId ? "Redeploy the live site" : "Launch site"}
      </SubmitButton>
      <span className="text-ink-soft inline-flex items-center gap-1.5 text-sm">
        <Globe size={16} aria-hidden="true" />
        {domain || "a vercel.app address"}
      </span>
    </form>
  );
}

function setupCard(context: StepContext): CardParts {
  const { row, detail, canLaunch, launchDomain } = context;
  const { business } = row;
  if (row.place.cause === "setup_launching") return buildInWorkLaunch(context);
  return {
    say: "They paid and we set up their site",
    sub: context.botIsOff ? "Get what the site needs from the owner, then launch it." : "The bot collects what the site needs and launches it.",
    actions: (
      <>
        {canLaunch && !detail.build && <LaunchButton business={business} domain={launchDomain} />}
        <PreviewLink context={context} />
      </>
    ),
    more: <NoteBuild context={context} label="Rebuild with this note" />,
  };
}

function testSetupCard(context: StepContext): CardParts {
  const { row, detail, canLaunch, launchDomain } = context;
  return {
    say: "This test is ready to launch",
    sub: "It launches with no payment, and nobody gets an email.",
    actions: (
      <>
        {canLaunch && !detail.build && <LaunchButton business={row.business} domain={launchDomain} />}
        <PreviewLink context={context} />
      </>
    ),
    more: <NoteBuild context={context} label="Rebuild with this note" />,
  };
}

function cancelledSetupCard(context: StepContext): CardParts {
  const ended = planHasEnded(context.row.business);
  return { say: "They cancelled their plan", sub: ended ? "Their site can go live once they start a new plan from Billing in their portal." : "Resume it in Stripe to launch their site.", actions: <PreviewLink context={context} /> };
}

function buildInWorkLaunch({ detail }: StepContext): CardParts {
  const build = detail.build;
  if (build?.kind === "current") return { say: build.job.kind === "prepare" ? "The runner gets the site ready to go live" : "The site launches now", body: <BuildProgress step={build.job.step} eta={build.job.eta} now={detail.now} /> };
  return { say: "The launch is in the queue", sub: "The runner launches the site on its next turn." };
}

const LIVE_SAY: Partial<Record<Cause, string>> = { live_cancelled: "They cancelled their plan", live_request: "Their email waits for an answer", live_test: "This test site is live", live_ok: "Their site is live" };

function liveWords({ row, botIsOff }: StepContext): string | undefined {
  if (row.place.cause === "live_test") return "When you are done with it, take it down here. After that you can launch it again, or delete the test under Details.";
  if (row.place.cause !== "live_request") return undefined;
  return botIsOff ? "Answer them, and make the changes that they ask for." : "The Client care bot answers their emails and makes the changes that they ask for.";
}

function liveCard(context: StepContext): CardParts {
  const { row, detail, canLaunch, launchDomain } = context;
  const { business } = row;
  return {
    say: LIVE_SAY[row.place.cause] ?? LIVE_SAY.live_ok!,
    sub: liveWords(context),
    actions: (
      <>
        {detail.site && <OpenEditorButton slug={detail.site.slug} label="Open the editor" variant="solid" />}
        {business.siteUrl && !context.pictured && (
          <a href={business.siteUrl} target="_blank" rel="noreferrer" className={buttonClasses("soft")}>
            <Globe size={18} aria-hidden="true" />
            Open live site
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        {row.place.cause === "live_test" && <TakeDownTestButton businessId={business.id} />}
      </>
    ),
    more: (
      <>
        {canLaunch && !detail.build && <LaunchButton business={business} domain={launchDomain} />}
        <NoteBuild context={context} label="Build changes with this note" />
      </>
    ),
  };
}

const CLOSED_SUB: Partial<Record<Cause, string>> = {
  closed_by_you: "Nothing more is built or sent for this business.",
  closed_lost: "Nothing more is sent to this business.",
  closed_cancelled: "They were a client and stopped their plan.",
  closed_opted_out: "They asked us to stop. Nobody at their address is emailed again.",
};

function closedCard(context: StepContext): CardParts {
  const { business, place } = context.row;
  const { cause } = place;
  const reopens = cause === "closed_by_you" || cause === "closed_lost";
  return {
    say: causeSpec(cause).label,
    sub: CLOSED_SUB[cause],
    actions: reopens && (
      <Action action={putBackAction} id={business.id} icon={<ArrowUUpLeft size={18} aria-hidden="true" />}>
        Put it back
      </Action>
    ),
  };
}

function founderCard(context: StepContext): CardParts {
  const { row } = context;
  const waits = row.place.cause === "yours_to_answer";
  return {
    say: waits ? "Their email waits for your answer" : "A founder answers them",
    sub: row.business.founderAnswers ? "You took over the emails of this business. Its bot sends it nothing." : "Their bot is not going to answer in time.",
    actions: (
      <>
        {waits && (
          <a href={`#write-${row.business.id}`} className={buttonClasses("solid")}>
            Write the answer
          </a>
        )}
        <PreviewLink context={context} />
      </>
    ),
  };
}

const CARDS: Record<Cause, (context: StepContext) => CardParts> = {
  asks_you: () => ({ say: "A bot asks you" }),
  yours_to_answer: founderCard,
  founder_handles: founderCard,
  setup_cancelled: cancelledSetupCard,
  found_waiting: foundCard,
  found_no_email: noEmailCard,
  found_no_website: foundCard,
  found_idle: foundCard,
  design_choose: ({ row }) => ({
    say: "Three designs wait for you",
    sub: "The runner builds the one that you choose.",
    actions: row.boardId && (
      <AdminLink href={`/admin/designs/${row.boardId}`} className={buttonClasses("solid")}>
        Choose a design
        <ArrowRight size={18} aria-hidden="true" />
      </AdminLink>
    ),
  }),
  design_drawing: (context) => buildInWork(context, true),
  design_queued: (context) => buildInWork(context, true),
  build_failed: failedCard,
  build_skipped: skippedCard,
  build_abandoned: abandonedCard,
  build_paused: () => ({ say: "It waits for Claude usage", sub: "The runner reached Claude's usage limit. It continues this build when the pause ends." }),
  building: (context) => buildInWork(context, false),
  build_queued: (context) => buildInWork(context, false),
  check_repair: checkCard,
  check_held: checkCard,
  check_waiting: checkCard,
  send_blocked: sendCard,
  send_manual: sendCard,
  send_ready: sendCard,
  emailed_follow_up_due: followUpCard,
  emailed_opened: emailedCard,
  emailed_followed_up: emailedCard,
  emailed_waiting: emailedCard,
  talking_ours: talkingCard,
  talking_theirs: talkingCard,
  setup_test: testSetupCard,
  setup_launching: setupCard,
  setup_working: setupCard,
  live_cancelled: liveCard,
  live_request: liveCard,
  live_test: liveCard,
  live_ok: liveCard,
  closed_passed: skippedCard,
  closed_by_you: closedCard,
  closed_cancelled: closedCard,
  closed_lost: closedCard,
  closed_opted_out: closedCard,
};

/** What the step itself has to say and do, whatever a bot asks beside it. */
export function stepCard(context: StepContext): CardParts {
  const row = { ...context.row, place: context.row.beneath };
  return CARDS[row.place.cause]({ ...context, row });
}

/**
 * What a business waits for, with the one button that moves it on. A bot's question is its own card with its own
 * answers, so it stands in place of the step's card, unless the business has closed: then it comes second.
 */
export default function NextStep({ context }: { context: StepContext }) {
  const { cause, asked, moot } = standingOf(context.row);
  const questions = [...asked, ...moot];
  return (
    <div className="flex flex-col gap-3">
      {asked.length === 0 && <Shell stuck={Boolean(causeSpec(cause).stuck)} {...stepCard(context)} />}
      {questions.map((flag) => (
        <FlagCard key={flag.flag.id} row={flag} />
      ))}
    </div>
  );
}
