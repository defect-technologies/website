import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "@/components/Button";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import SitePreviewFrame from "@/components/welcome/SitePreviewFrame";
import type { Business } from "@/server/db/schema";
import { launchDomainOf } from "@/server/integrations/domain";

/** The welcome page for someone who is already a client: the way into their portal and their website, with nothing to sell. */
export default function SignedUpClient({ business }: { business: Business }) {
  const shown = business.previewGoneAt ? business.siteUrl : business.previewUrl;
  return (
    <>
      <SiteNav page="welcome" />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-4 pt-32 pb-[16vh] sm:px-8">
        <div className="flex flex-col items-start gap-6">
          <h1 className="font-display text-6xl font-black text-balance sm:text-8xl">You&rsquo;ve signed up.</h1>
          <p className="text-ink-soft max-w-[40ch] text-xl leading-relaxed text-pretty wrap-break-word">
            Your portal is where you look after <span className="text-ink font-semibold">{business.businessName}</span>&rsquo;s website and your plan.
          </p>
          <ButtonLink href={`/portal/sign-in?site=${business.slug}`} icon={<ArrowRight size={20} weight="bold" aria-hidden="true" />}>
            Open my portal
          </ButtonLink>
          <p className="text-ink-soft text-lg text-pretty">
            If you have a question, write to{" "}
            <a href="mailto:hello@defect.tech" className="text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4">
              hello@defect.tech
            </a>
            .
          </p>
        </div>
        {shown && <SitePreviewFrame previewUrl={shown} businessName={business.businessName} domain={launchDomainOf(business) ?? `${business.slug}.defect.tech`} />}
      </main>
      <SiteFooter />
    </>
  );
}
