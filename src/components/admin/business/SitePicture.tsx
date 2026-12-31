import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import type { BoardOption } from "@/lib/boards";
import type { Business } from "@/server/db/schema";
import { BoardPicture } from "../designs/parts";
import KnifeStroke from "../KnifeStroke";
import { SiteWindow } from "../PreviewThumb";

/** Beside the statement on a laptop it is as high as the statement needs; on a phone it stands above it. */
const FRAME = "max-lg:aspect-[16/9] lg:min-h-[26rem]";

/** The page to show: the preview as long as it is up, since a new client's domain may still open their old site. */
const shownSite = ({ previewGoneAt, previewUrl, siteUrl }: Business) => (previewGoneAt ? siteUrl : previewUrl);

/** The three designs side by side while a founder has still to choose one. */
function Designs({ options, name }: { options: BoardOption[]; name: string }) {
  return (
    <div className={`${FRAME} relative`}>
      <div className="absolute inset-0 grid grid-cols-3 gap-px">
        {options.map((option) => (
          <BoardPicture key={option.letter} src={option.pictures.desktop} alt={`${name}, design ${option.letter.toUpperCase()}`} className="h-full object-cover object-left-top" />
        ))}
      </div>
    </div>
  );
}

/** No site of ours to show: a bare canvas with the first stroke on it, and the way to the site they have now. */
function BareCanvas({ website }: { website: string }) {
  return (
    <div className="bg-paper-shade/60 relative isolate grid place-items-center min-h-40 overflow-hidden lg:min-h-72">
      <KnifeStroke variant={1} className="text-paper-shade absolute inset-x-0 top-1/2 -z-10 h-28 w-full -translate-y-1/2" />
      {website ? (
        <a href={website} target="_blank" rel="noreferrer" className="text-ink decoration-ink/30 hover:decoration-ink focus-visible:outline-ink inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 font-medium underline underline-offset-4 focus-visible:outline-2">
          See the site they have now
          <ArrowSquareOut size={16} aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <p className="text-ink-soft font-medium">They have no website</p>
      )}
    </div>
  );
}

/** The business's site as the picture on its page: the designs to choose from, the site we built, or nothing yet. */
export default function SitePicture({ business, designs }: { business: Business; designs: BoardOption[] }) {
  if (designs.length > 0) return <Designs options={designs} name={business.businessName} />;
  const url = shownSite(business);
  if (!url) return <BareCanvas website={business.website} />;
  return <SiteWindow url={url} name={business.businessName} href={business.siteUrl || url} label={business.siteUrl ? "Open live site" : "Open preview"} zoom="half" className={FRAME} />;
}

/** Whether there is a picture worth the wide side of the page. */
export const hasPicture = (business: Business, designs: BoardOption[]) => designs.length > 0 || Boolean(shownSite(business));
