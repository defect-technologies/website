import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ButtonLink } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import PlanStarted from "@/components/welcome/PlanStarted";
import ConfirmingPayment from "@/components/welcome/ConfirmingPayment";
import SectionHeading from "@/components/welcome/SectionHeading";
import SignUpSteps from "@/components/welcome/SignUpSteps";
import { hasRunningPlan } from "@/lib/cancellation";
import { SIGNED_UP } from "@/content/headlines";
import { stepsAfterPaying } from "@/content/welcome";
import { freeLaunchAddress, launchDomainOf } from "@/server/integrations/domain";
import { finishWelcomeCheckout, paidWith } from "@/server/integrations/stripe";
import type { Business } from "@/server/db/schema";
import { businessByLinkCode } from "@/server/leads/businesses";
import { monthlyPriceOf } from "@/server/leads/priceArm";

export const metadata: Metadata = { title: "Your sign-up", robots: { index: false, follow: false } };

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ session_id?: string }> };

type Access = { business: Business; verified: boolean; showAddress: boolean };

/** The address the portal knows them by, shown only to the browser that came back from a checkout paid with it. */
function PortalAccess({ business, verified, showAddress }: Access) {
  return (
    <div className="flex flex-col items-start gap-3">
      {verified && business.ownerEmail && (
        <p className="text-ink-soft text-lg text-pretty wrap-break-word">
          Your portal signs you in with {showAddress ? <span className="text-ink font-semibold">{business.ownerEmail}</span> : "the email already on your account"}.{" "}
          <a href="mailto:hello@defect.tech?subject=Wrong%20sign-in%20address" className="text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4">
            Wrong address? Email us
          </a>
        </p>
      )}
      <ButtonLink href={`/portal/sign-in?site=${business.slug}`} icon={<ArrowRight size={20} weight="bold" aria-hidden="true" />}>
        Open my portal
      </ButtonLink>
    </div>
  );
}

function SignedUp(access: Access) {
  const { business } = access;
  return (
    <>
      <div className="flex flex-col gap-6">
        <PaintedHeadline as="h1" headline={SIGNED_UP} className="text-painted-hero" />
        <p className="text-ink-soft max-w-[40ch] text-xl leading-relaxed text-pretty">
          Thank you for choosing us for <span className="text-ink font-semibold">{business.businessName}</span>. A welcome email is on its way. We&rsquo;ll follow up within a business day
          about anything you&rsquo;d like changed.
        </p>
        <PortalAccess {...access} />
      </div>
      <section className="flex flex-col gap-10" aria-labelledby="next">
        <SectionHeading id="next">What happens next</SectionHeading>
        <SignUpSteps steps={stepsAfterPaying({ domain: launchDomainOf(business), freeAddress: freeLaunchAddress(business) })} current={0} />
      </section>
    </>
  );
}

/** Stripe sends the owner here after checkout. The payment is recorded now rather than at the next half-hourly sync. */
export default async function SignedUpPage({ params, searchParams }: Props) {
  const [{ code }, { session_id: sessionId = "" }] = await Promise.all([params, searchParams]);
  const business = await businessByLinkCode(code);
  if (!business) notFound();
  const status = await finishWelcomeCheckout(sessionId, business);
  const verified = status === "complete";
  const signedUp = verified || hasRunningPlan(business);
  if (!signedUp && status !== "unknown") redirect(`/welcome/${code}#checkout`);
  // Read again after a verified checkout: recording it is what saves the email they paid with.
  const current = verified ? ((await businessByLinkCode(code)) ?? business) : business;
  const showAddress = verified && (await paidWith(sessionId, current.ownerEmail));
  return (
    <>
      <SiteNav page="welcome" />
      {verified && <PlanStarted monthlyPrice={monthlyPriceOf(current)} />}
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 pt-32 pb-[16vh] sm:px-8">
        {signedUp ? <SignedUp business={current} verified={verified} showAddress={showAddress} /> : <ConfirmingPayment checkAgainHref={`/welcome/${code}/done?session_id=${encodeURIComponent(sessionId)}`} />}
      </main>
      <SiteFooter />
    </>
  );
}
