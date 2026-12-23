import { EnvelopeSimple } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { buttonClasses } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { REBUILDING, TAKEN_DOWN } from "@/content/headlines";

function Rebuilding({ name }: { name: ReactNode }) {
  return <>The new website we made for {name} is offline while we build it again. We&rsquo;ll email you as soon as it&rsquo;s back, at this same link.</>;
}

function TakenDown({ name }: { name: ReactNode }) {
  return <>We took down the new website we made for {name}. Reply to our email if you would like to see it again.</>;
}

/**
 * What an owner sees on /p/<code> or /welcome/<code> when the preview we sent them is gone: being built again, or taken
 * down, which is the case once their lead has no preview link.
 */
export default function PreviewRebuilding({ businessName, takenDown }: { businessName: string; takenDown: boolean }) {
  const Explanation = takenDown ? TakenDown : Rebuilding;
  return (
    <>
      <SiteNav page="welcome" />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pt-32 pb-[16vh] sm:px-8">
        <PaintedHeadline as="h1" headline={takenDown ? TAKEN_DOWN : REBUILDING} style={{ fontSize: "clamp(3rem, 9vw, 7rem)" }} />
        <p className="text-ink-soft max-w-[40ch] text-xl leading-relaxed text-pretty">
          <Explanation name={<span className="text-ink font-semibold">{businessName}</span>} />
        </p>
        <div className="flex flex-col gap-3">
          <a href="mailto:hello@defect.tech" className={buttonClasses("solid", "md", "w-fit")}>
            <EnvelopeSimple size={20} weight="bold" aria-hidden="true" />
            Email hello@defect.tech
          </a>
          {!takenDown && <p className="text-ink-soft text-lg text-pretty">Or reply to the email we sent you.</p>}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
