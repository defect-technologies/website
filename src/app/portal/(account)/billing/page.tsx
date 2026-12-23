import { ArrowSquareOut, CheckCircle, ClockCountdown, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buttonClasses, ButtonLink } from "@/components/Button";
import { Card, Notice } from "@/components/admin/ui";
import PortalShell from "@/components/portal/PortalShell";
import { planDate, planHasEnded, siteOnlineUntil } from "@/lib/cancellation";
import { messageFor } from "@/lib/messageFor";
import { clientPlan, type ClientPlan } from "@/server/integrations/stripe";
import { isOwnerOf, portalContext, type PortalContext } from "@/server/portal/context";
import { siteName } from "@/server/editor/signInLinks";

export const metadata: Metadata = { title: "Billing" };

const PROBLEMS: Record<string, string> = {
  missing: "We couldn't find a plan for this site. Email hello@defect.tech and we'll sort it out.",
  failed: "Your billing page didn't open. Try again in a minute, or email hello@defect.tech.",
  ended: "Your plan has ended, so editing is closed.",
};

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

type StatusLine = { icon: ReactNode; text: string; tone: string };

const warning = (text: string): StatusLine => ({ icon: <ClockCountdown size={20} weight="fill" aria-hidden="true" />, text, tone: "text-warn" });

function cancelledLine(periodEnd: Date | null, onlineUntil: Date | null): StatusLine {
  if (!periodEnd) return warning("Cancelled.");
  const online = onlineUntil ? ` Your site stays online until ${planDate(onlineUntil)}.` : "";
  return warning(`Cancelled. Your plan ends on ${planDate(periodEnd)}.${online}`);
}

function runningLine(plan: ClientPlan, onlineUntil: Date | null): StatusLine {
  if (plan.status === "past_due" || plan.status === "unpaid") {
    return { icon: <WarningCircle size={20} weight="fill" aria-hidden="true" />, text: "Your last payment didn't go through. Update your card to keep your site online.", tone: "text-bad" };
  }
  if (plan.ending || plan.status === "canceled") return cancelledLine(plan.periodEnd, onlineUntil);
  const next = plan.periodEnd ? ` Next charge on ${planDate(plan.periodEnd)}.` : "";
  return { icon: <CheckCircle size={20} weight="fill" aria-hidden="true" />, text: `Active.${next}`, tone: "text-good" };
}

function StatusText({ line }: { line: StatusLine }) {
  return <p className={`flex items-start gap-2 ${line.tone}`}>{line.icon}<span>{line.text}</span></p>;
}

function EndedPlan({ endedOn, linkCode }: { endedOn: Date; linkCode: string | null }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <StatusText line={warning(`Your plan ended on ${planDate(endedOn)}.`)} />
      {linkCode && <ButtonLink href={`/welcome/${linkCode}`}>Start a new plan</ButtonLink>}
    </div>
  );
}

function PlanSummary({ plan, site }: { plan: ClientPlan | null; site: PortalContext["site"] }) {
  if (planHasEnded(site)) return <EndedPlan endedOn={site.planEndsAt!} linkCode={site.linkCode} />;
  if (!plan) {
    return (
      <p className="text-ink-soft text-pretty">
        {site.stripeCustomerId ? "Your plan details can't be loaded right now." : "We don't have a plan on file for this site."} Email
        hello@defect.tech and we&apos;ll help.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-ink-soft font-medium">Your plan</h2>
      <p className="flex items-baseline gap-2">
        <span className="font-display text-6xl leading-none font-black tabular-nums">{dollars(plan.cents)}</span>
        <span className="text-ink-soft text-lg">a {plan.interval}</span>
      </p>
      <StatusText line={runningLine(plan, siteOnlineUntil(site))} />
    </div>
  );
}

/** An ended plan leaves only its invoices behind, and starting a new one is the main action. */
function ManageBilling({ slug, ended }: { slug: string; ended: boolean }) {
  return (
    <div className="border-ink/8 flex flex-col items-start gap-3 border-t pt-6">
      {/* A plain link, not next/link: prefetching would create a Stripe session in the background. */}
      <a href={`/portal/billing/${slug}`} className={buttonClasses(ended ? "soft" : "solid")}>
        Manage billing
        <ArrowSquareOut size={20} aria-hidden="true" />
      </a>
      <p className="text-ink-faint text-sm">
        {ended ? "Opens Stripe, where you can see past invoices." : "Opens Stripe, where you can switch between monthly and yearly, update your card, see past invoices or cancel."}
      </p>
    </div>
  );
}

function BillingForEditor({ context }: { context: PortalContext }) {
  return (
    <PortalShell context={context} path="/portal/billing">
      <h1 className="text-3xl font-semibold sm:text-4xl">Billing</h1>
      <Card className="max-w-2xl p-6 sm:p-8">
        <p className="text-ink-soft text-pretty">
          {context.site.ownerEmail} owns {siteName(context.site.businessName, context.site.url)} and looks after its plan.
        </p>
      </Card>
    </PortalShell>
  );
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ site?: string; problem?: string }> }) {
  const query = await searchParams;
  const context = await portalContext(query.site);
  const { site } = context;
  if (!isOwnerOf(site)) return <BillingForEditor context={context} />;
  const plan = site.stripeCustomerId ? await clientPlan(site.stripeCustomerId) : null;
  if (plan && plan.state !== "ok") console.error(`[portal] Plan for ${site.slug} unavailable`, plan);
  const current = plan?.state === "ok" ? plan.data : null;
  const problem = messageFor(PROBLEMS, query.problem);

  return (
    <PortalShell context={context} path="/portal/billing">
      <h1 className="text-3xl font-semibold sm:text-4xl">Billing</h1>
      {problem && <Notice tone="bad">{problem}</Notice>}
      <Card className="flex max-w-2xl flex-col gap-6 p-6 sm:p-8">
        <PlanSummary plan={current} site={site} />
        {site.stripeCustomerId && <ManageBilling slug={site.slug} ended={planHasEnded(site)} />}
      </Card>
    </PortalShell>
  );
}
