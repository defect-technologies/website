import { ArrowUpRight, CheckCircle, CircleNotch, EnvelopeSimple, RocketLaunch } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { approvePreviewAction } from "@/app/portal/actions";
import { buttonClasses } from "@/components/Button";
import SubmitButton from "@/components/admin/SubmitButton";
import KnifeStroke from "@/components/admin/KnifeStroke";
import LiveRefresh from "@/components/admin/overview/LiveRefresh";
import { Card } from "@/components/admin/ui";
import type { ConnectResult } from "@/lib/domainConnectResult";
import { previewWithoutBanner } from "@/lib/previewAddress";
import type { DomainChoice } from "@/lib/ownDomain";
import type { GoingLive, StepState } from "@/server/portal/goingLive";
import { readStarted } from "@/server/requestCache";
import ChooseDomain from "./ChooseDomain";
import DomainStep from "./DomainStep";

/** Approving puts the website online, but the owner's domain moves only when they connect it. */
function untilConnected({ domain, domainShowsOldSite }: GoingLive): string {
  if (!domain) return "";
  return domainShowsOldSite ? ` ${domain} keeps showing your old website until you connect it in step 3.` : ` It isn't on ${domain} until you connect the domain in step 3.`;
}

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

function ChangesStep({ going, slug, name, choice }: { going: GoingLive; slug: string; name: string; choice: DomainChoice | null }) {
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
      <p className="text-ink-soft text-pretty">
        Look over your new website. If you&apos;d like anything changed first, email us. When you&apos;re happy with it, we&apos;ll put it online{going.domain ? " at a temporary address" : ""}.{untilConnected(going)}
      </p>
      <div className="flex flex-wrap gap-3">
        <a href={previewWithoutBanner(going.previewUrl)} target="_blank" rel="noopener" className={buttonClasses("soft")}>
          Open my new website
          <ArrowUpRight size={18} weight="bold" aria-hidden="true" />
        </a>
        <form action={approvePreviewAction}>
          <input type="hidden" name="site" value={slug} />
          <SubmitButton variant="solid" icon={<RocketLaunch size={18} weight="bold" aria-hidden="true" />}>
            Looks good, put it online
          </SubmitButton>
        </form>
        <a href={changesEmail(name)} className={buttonClasses("ghost")}>
          <EnvelopeSimple size={18} aria-hidden="true" />
          Email us changes
        </a>
      </div>
      <ChooseDomain slug={slug} domain={going.domain} choice={choice} />
    </>
  );
}

function LiveStep({ going }: { going: GoingLive }) {
  if (going.launchFailed) return <p className="text-ink-soft text-pretty">Something went wrong putting your website online. We&apos;ve been told, and we&apos;ll email you once it&apos;s fixed.</p>;
  return (
    <p className="text-ink-soft flex items-center gap-2">
      <CircleNotch size={18} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {going.launchQueuedBehind ? "Your website is next in line. It should be online within half an hour, and you can close this page." : "We're putting your website online. This takes a few minutes, and this page updates by itself."}
      {untilConnected(going)}
    </p>
  );
}

const WATCHED_REFRESH_MS = 5_000;

/** Whether the page will change without the owner doing anything. */
const weAreWorking = (going: GoingLive) => going.makingChanges || (going.steps.live === "done" && going.settingUpDomain === "working") || (going.steps.live === "current" && !going.launchFailed);

/** A new client's checklist, from the preview to their domain: what's done, what's happening, and what they can do now. */
export default function GoingLiveSteps({ going, slug, name, connect = null, choice = null }: { going: GoingLive; slug: string; name: string; connect?: ConnectResult | null; choice?: DomainChoice | null }) {
  return (
    <Card className="flex flex-col gap-6 p-6 sm:p-8">
      {weAreWorking(going) && <LiveRefresh renderedAt={readStarted()} silent everyMs={WATCHED_REFRESH_MS} />}
      <h2 className="heading-card">Getting your website online</h2>
      <ol className="flex flex-col gap-7">
        <Step number={1} title="Tell us what to change" state={going.steps.changes}>
          <ChangesStep going={going} slug={slug} name={name} choice={choice} />
        </Step>
        <Step number={2} title="We put your website online" state={going.steps.live}>
          <LiveStep going={going} />
        </Step>
        {going.domain && (
          <Step number={3} title={`Connect ${going.domain}`} state={going.steps.domain}>
            <DomainStep going={going} slug={slug} result={connect} choice={choice} />
          </Step>
        )}
      </ol>
    </Card>
  );
}
