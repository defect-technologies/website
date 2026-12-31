import { ArrowDown, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import { buttonClasses, ButtonLink } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import { WELCOME } from "@/content/headlines";
import type { Business } from "@/server/db/schema";
import { launchDomainOf } from "@/server/integrations/domain";
import SitePreviewFrame from "./SitePreviewFrame";
import WelcomeOpening from "./WelcomeOpening";

/** Out of sight until the opening's paint covers the screen, then simply there as the paint draws back. */
const UNDER_PAINT =
  "group-data-[opening=waiting]/hero:pointer-events-none group-data-[opening=waiting]/hero:opacity-0 group-data-[opening=painting]/hero:pointer-events-none group-data-[opening=painting]/hero:opacity-0";
/** The same, but the headline crosses this on its way, so it waits for that too. */
const UNDER_HEADLINE = `transition-opacity duration-200 motion-reduce:transition-none ${UNDER_PAINT} group-data-[opening=settling]/hero:pointer-events-none group-data-[opening=settling]/hero:opacity-0`;
/** The rest of the page joins in, so the first stroke lands on an empty screen. */
const EMPTY_SCREEN = "[&[data-opening=waiting]~*]:opacity-0 [&[data-opening=painting]~*]:opacity-0";
/**
 * The opening's own copy of the headline stands in for it, then hands over to the finished painting. That shows at once,
 * whatever the headline's own knife is still doing underneath.
 */
const UNDER_WORDS = `${UNDER_PAINT} group-data-[opening=settling]/hero:opacity-0 group-data-[opening=landed]/hero:opacity-0 group-data-[opening=done]/hero:[&_img]:opacity-100!`;

/** The first screen: what we're offering, beside the owner's actual new website. */
export default function WelcomeHero({ business, price }: { business: Business; price: number }) {
  return (
    <section suppressHydrationWarning className={`group/hero mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-4 pt-32 pb-[8vh] sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)] ${EMPTY_SCREEN}`}>
      <WelcomeOpening />
      <div className="flex flex-col gap-8">
        <PaintedHeadline as="h1" headline={WELCOME} className={`text-painted-welcome ${UNDER_WORDS}`} />
        <p className={`text-ink-soft max-w-[34ch] text-xl leading-relaxed text-pretty wrap-break-word ${UNDER_HEADLINE}`}>
          For ${price} a month, we&rsquo;ll host <span className="text-ink font-semibold">{business.businessName}</span>&rsquo;s new website and keep it up to date.
        </p>
        <div className={`flex flex-wrap gap-3 ${UNDER_HEADLINE}`}>
          <ButtonLink href="#checkout" icon={<ArrowDown size={20} weight="bold" aria-hidden="true" />}>
            Start my plan
          </ButtonLink>
          <a href={business.previewUrl} target="_blank" rel="noopener" className={buttonClasses("soft")}>
            Open my new website
            <ArrowUpRight size={20} weight="bold" aria-hidden="true" />
          </a>
        </div>
      </div>
      <SitePreviewFrame className={UNDER_PAINT} previewUrl={business.previewUrl} businessName={business.businessName} domain={launchDomainOf(business) ?? `${business.slug}.defect.tech`} />
    </section>
  );
}
