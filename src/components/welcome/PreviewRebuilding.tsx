import { EnvelopeSimple } from "@phosphor-icons/react/dist/ssr";
import { buttonClasses } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { REBUILDING } from "@/content/headlines";

/** What an owner sees on /p/<code> or /welcome/<code> while the preview we sent them is gone and being built again. */
export default function PreviewRebuilding({ businessName }: { businessName: string }) {
  return (
    <>
      <SiteNav page="welcome" />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pt-32 pb-[16vh] sm:px-8">
        <PaintedHeadline as="h1" headline={REBUILDING} style={{ fontSize: "clamp(3rem, 9vw, 7rem)" }} />
        <p className="text-ink-soft max-w-[40ch] text-xl leading-relaxed text-pretty">
          The new website we made for <span className="text-ink font-semibold">{businessName}</span> is offline while we build it again. We&rsquo;ll email you as soon as it&rsquo;s back, at this same link.
        </p>
        <div className="flex flex-col gap-3">
          <a href="mailto:hello@defect.tech" className={buttonClasses("solid", "md", "w-fit")}>
            <EnvelopeSimple size={20} weight="bold" aria-hidden="true" />
            Email hello@defect.tech
          </a>
          <p className="text-ink-soft text-lg text-pretty">Or reply to the email we sent you.</p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
