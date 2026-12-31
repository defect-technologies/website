import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import { previewWithoutBanner } from "@/lib/previewAddress";

/** How much the page behind the window is shrunk: a quarter for a thumbnail, half for a picture that leads a page, which on a phone is a thumbnail's size again. */
const ZOOM = { quarter: "h-[400%] w-[400%] scale-25", half: "h-[200%] w-[200%] scale-50 max-sm:h-[400%] max-sm:w-[400%] max-sm:scale-25" };

type Window = { url: string; name: string; /** Where a click goes, when it isn't the page in the picture. */ href?: string; /** Words on the picture for what a click does. A thumbnail has only the arrow. */ label?: string; zoom?: keyof typeof ZOOM; className?: string };

/** A business's site as a picture: the real page, drawn at desktop width and shrunk. Opens the site in a new tab. */
export function SiteWindow({ url, name, href = url, label, zoom = "quarter", className = "" }: Window) {
  return (
    <a href={href} aria-label={label ? `${label} of ${name} in a new tab` : `Open ${name}'s preview in a new tab`} target="_blank" rel="noreferrer" className={`group focus-visible:outline-ink relative block overflow-hidden bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 ${className}`}>
      <iframe
        src={previewWithoutBanner(url)}
        title={`${name} preview`}
        aria-hidden="true"
        tabIndex={-1}
        loading="lazy"
        sandbox="allow-same-origin"
        className={`pointer-events-none absolute top-0 left-0 origin-top-left border-0 ${ZOOM[zoom]}`}
      />
      <span className={`text-paper absolute right-2 bottom-2 flex min-w-8 items-center justify-center gap-2 text-sm font-medium transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${label ? "bg-ink/85 min-h-9 rounded-control px-3" : "bg-ink/70 size-8 rounded-full opacity-80"}`}>
        {label}
        <ArrowSquareOut size={16} weight="bold" aria-hidden="true" />
      </span>
    </a>
  );
}

/** The lead's preview at a quarter of desktop size. Opens the real thing in a new tab. */
export default function PreviewThumb({ url, name }: { url: string; name: string }) {
  if (!url) {
    return (
      <div className="bg-paper-shade text-ink-faint grid aspect-[8/5] w-full place-items-center rounded-xl text-sm">No preview yet</div>
    );
  }
  return <SiteWindow url={url} name={name} className="aspect-[8/5] w-full rounded-xl outline outline-1 -outline-offset-1 outline-black/10" />;
}
