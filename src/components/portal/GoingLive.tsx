import { ArrowUpRight, CheckCircle, CircleNotch, EnvelopeSimple, RocketLaunch } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { approvePreviewAction } from "@/app/portal/actions";
import { buttonClasses } from "@/components/Button";
import SubmitButton from "@/components/admin/SubmitButton";
import KnifeStroke from "@/components/admin/KnifeStroke";
import { Card } from "@/components/admin/ui";
import type { ConnectResult } from "@/lib/domainConnectResult";
import { previewWithoutBanner } from "@/lib/previewAddress";
import type { GoingLive, StepState } from "@/server/portal/goingLive";
import DomainStep from "./DomainStep";

const changesEmail = (name: string) => `mailto:hello@defect.tech?subject=${encodeURIComponent(`Changes to ${name}'s new website`)}`;

function Step({ number, title, state, children }: { number: number; title: string; state: StepState; children?: ReactNode }) {
  return (
    <li aria-current={state === "current" ? "step" : undefined} className={`flex gap-4 ${state === "waiting" ? "text-ink-soft" : "text-ink"}`}>
      <span className="font-display relative isolate flex h-10 w-10 shrink-0 items-center justify-center self-start text-4xl leading-none font-black tabular-nums">
        {state === "current" && <KnifeStroke variant={number} className="text-vermilion/30 absolute -inset-x-2 inset-y-0 -z-10 h-full w-[calc(100%+1rem)]" />}
        {state === "done" ? <CheckCircle size={36} weight="fill" className="text-good" aria-label="Done" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3 pt-1">
        <h3 className="text-lg font-semibold">{title}</h3>
        {state === "current" && children}
      </div>
    </li>
  );
}

function ChangesStep({ going, slug, name }: { going: GoingLive; slug: string; name: string }) {
  if (going.makingChanges) {
    return (
      <p className="text-ink-soft flex items-center gap-2">
        <CircleNotch size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        We&apos;re making your changes. We&apos;ll email you when they&apos;re ready to look at.
      </p>
    );
  }
  return (
    <>
      <p className="text-ink-soft text-pretty">Look over your new website. When it&apos;s ready, we&apos;ll put it live. If you&apos;d like anything changed first, email us.</p>
      <div className="flex flex-wrap gap-3">
        <a href={previewWithoutBanner(going.previewUrl)} target="_blank" rel="noopener" className={buttonClasses("soft")}>
          Open my new website
          <ArrowUpRight size={18} weight="bold" aria-hidden="true" />
        </a>
        <form action={approvePreviewAction}>
          <input type="hidden" name="site" value={slug} />
          <SubmitButton variant="solid" icon={<RocketLaunch size={18} weight="bold" aria-hidden="true" />}>
            Looks good, make it live
          </SubmitButton>
        </form>
        <a href={changesEmail(name)} className={buttonClasses("ghost")}>
          <EnvelopeSimple size={18} aria-hidden="true" />
          Email us changes
        </a>
      </div>
    </>
  );
}

function LiveStep({ going }: { going: GoingLive }) {
  if (going.launchFailed) return <p className="text-ink-soft text-pretty">Something went wrong putting your website live. We&apos;ve been told, and we&apos;ll email you once it&apos;s fixed.</p>;
  return (
    <p className="text-ink-soft flex items-center gap-2">
      <CircleNotch size={18} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {going.launchQueuedBehind ? "Your website is next in line. It should be live within half an hour, and you can close this page." : "Your website is going live. This should take less than ten minutes."}
    </p>
  );
}

/** A new client's checklist, from the preview to their domain: what's done, what's happening, and what they can do now. */
export default function GoingLiveSteps({ going, slug, name, connect = null }: { going: GoingLive; slug: string; name: string; connect?: ConnectResult | null }) {
  return (
    <Card className="flex flex-col gap-6 p-6 sm:p-8">
      <h2 className="heading-card">Getting your website live</h2>
      <ol className="flex flex-col gap-7">
        <Step number={1} title="Tell us what to change" state={going.steps.changes}>
          <ChangesStep going={going} slug={slug} name={name} />
        </Step>
        <Step number={2} title="Your website goes live" state={going.steps.live}>
          <LiveStep going={going} />
        </Step>
        {going.domain && (
          <Step number={3} title={`Connect ${going.domain}`} state={going.steps.domain}>
            <DomainStep going={going} slug={slug} result={connect} />
          </Step>
        )}
      </ol>
    </Card>
  );
}
