import { ArrowDown, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import { buttonClasses, ButtonLink } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import { WELCOME } from "@/content/headlines";
import type { Business } from "@/server/db/schema";
import { launchDomainOf } from "@/server/integrations/domain";
import SitePreviewFrame from "./SitePreviewFrame";

/** The first screen: what we're offering, beside the owner's actual new website. */
export default function WelcomeHero({ business, price }: { business: Business; price: number }) {
  return (
    <section className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-4 pt-32 pb-[8vh] sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
      <div className="flex flex-col gap-8">
        <PaintedHeadline as="h1" headline={WELCOME} className="text-painted-welcome" />
        <p className="text-ink-soft max-w-[34ch] text-xl leading-relaxed text-pretty wrap-break-word">
          For ${price} a month, we&rsquo;ll host <span className="text-ink font-semibold">{business.businessName}</span>&rsquo;s new website and keep it up to date.
        </p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="#checkout" icon={<ArrowDown size={20} weight="bold" aria-hidden="true" />}>
            Start my plan
          </ButtonLink>
          <a href={business.previewUrl} target="_blank" rel="noopener" className={buttonClasses("soft")}>
            Open my new website
            <ArrowUpRight size={20} weight="bold" aria-hidden="true" />
          </a>
        </div>
      </div>
      <SitePreviewFrame previewUrl={business.previewUrl} businessName={business.businessName} domain={launchDomainOf(business) ?? `${business.slug}.defect.tech`} />
    </section>
  );
}
