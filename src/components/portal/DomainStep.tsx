import { ArrowUpRight, PlugsConnected } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { connectDomainAction } from "@/app/portal/actions";
import { buttonClasses } from "@/components/Button";
import SubmitButton from "@/components/admin/SubmitButton";
import { Notice } from "@/components/admin/ui";
import OldSiteLosses from "@/components/OldSiteLosses";
import { dnsGuideFor, type DnsGuide } from "@/content/dnsGuides";
import { namedHost } from "@/lib/dnsHosts";
import type { ConnectResult } from "@/lib/domainConnectResult";
import type { DomainChoice } from "@/lib/ownDomain";
import type { EmailCheck } from "@/server/integrations/domainRecords";
import type { GoingLive } from "@/server/portal/goingLive";
import ChooseDomain from "./ChooseDomain";
import CopyValue from "./CopyValue";

type Setting = { type: string; name: string; value: string };

function RecordRow({ record, copy }: { record: Setting; copy: boolean }) {
  return (
    <tr className="border-ink/10 border-t align-middle">
      <td className="py-2 pr-4 font-mono text-sm">{record.type}</td>
      <td className="py-2 pr-4 font-mono text-sm">{record.name}</td>
      <td className="py-2 pr-2 font-mono text-sm break-all">{record.value}</td>
      {copy && (
        <td className="py-1 text-right">
          <CopyValue value={record.value} label={`the ${record.type} value`} />
        </td>
      )}
    </tr>
  );
}

function RecordTable({ records, copy = true }: { records: Setting[]; copy?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead className="text-ink-faint text-sm">
          <tr>
            <th scope="col" className="pr-4 pb-1 font-normal">Type</th>
            <th scope="col" className="pr-4 pb-1 font-normal">Name</th>
            <th scope="col" className="pb-1 font-normal">Value</th>
            {copy && <th scope="col" className="sr-only">Copy</th>}
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <RecordRow key={`${record.type}-${record.name}-${record.value}`} record={record} copy={copy} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RESULT_NOTICES: Record<ConnectResult, { tone: "good" | "warn" | "bad"; text: (going: GoingLive) => string }> = {
  sent: { tone: "good", text: (going) => `Your settings are in. It can take a few hours before ${going.domain} shows your new website.` },
  partial: { tone: "warn", text: () => "Some settings didn't go in. Add the missing ones from the list below, or reply to our email and we'll help." },
  denied: { tone: "warn", text: () => "Nothing was changed. Connect again when you're ready." },
  "wrong-account": { tone: "warn", text: (going) => `${going.domain} isn't in the account you signed in to. Sign in to the account that holds it, then connect again.` },
  failed: { tone: "bad", text: () => "That didn't work, and nothing was changed. Try again, or add the settings yourself." },
};

/** What to do about the settings the old website left behind, which would keep sending some visitors to it. */
function OldSettings({ going, guide }: { going: GoingLive; guide: DnsGuide | null }) {
  return (
    <>
      <p className="text-pretty">{guide?.remove ?? "Delete these old ones."}</p>
      {!guide?.hidesOldValues && <RecordTable records={going.oldRecords} copy={false} />}
    </>
  );
}

function OpenSettings({ going, guide }: { going: GoingLive; guide: DnsGuide | null }) {
  const host = namedHost(going.dnsHost);
  if (!guide) {
    return (
      <p className="text-pretty">
        Sign in {host ? `at ${host}` : "to the company that manages your domain"} and open the DNS settings for {going.domain}.
        {!host && going.dnsHost && ` We don't know which company that is, but its servers are called ${going.dnsHost}.`}
      </p>
    );
  }
  return (
    <>
      <a href={guide.signIn} target="_blank" rel="noopener" className={buttonClasses("soft", "sm", "w-fit")}>
        Sign in at {host}
        <ArrowUpRight size={16} weight="bold" aria-hidden="true" />
      </a>
      <p className="text-pretty">{guide.open}</p>
      {guide.note && <p className="text-ink-soft text-sm text-pretty">{guide.note}</p>}
    </>
  );
}

/** The new settings, each named the way the owner's company wants it typed. */
const asTyped = (records: Setting[], guide: DnsGuide | null) => records.map((record) => (record.name === "@" ? { ...record, name: guide?.rootName ?? "@" } : record));

function ManualStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="marker:text-ink-faint pl-1 marker:tabular-nums">
      <div className="flex flex-col gap-2">
        <h4 className="font-semibold">{title}</h4>
        {children}
      </div>
    </li>
  );
}

/** How to change the settings by hand, in the words of the company that holds them where we know it. */
function ManualSettings({ going }: { going: GoingLive }) {
  const guide = dnsGuideFor(going.dnsHost, going.domain!);
  return (
    <ol className="flex list-decimal flex-col gap-6 pl-5 max-sm:-ml-14">
      <ManualStep title="Open your domain's settings">
        <OpenSettings going={going} guide={guide} />
      </ManualStep>
      {going.oldRecords.length > 0 && (
        <ManualStep title="Delete the old settings">
          <OldSettings going={going} guide={guide} />
        </ManualStep>
      )}
      <ManualStep title="Add the new settings">
        <p className="text-pretty">{guide?.add ?? "Add each of these."}</p>
        <RecordTable records={asTyped(going.records, guide)} />
      </ManualStep>
    </ol>
  );
}

function ConnectInOneStep({ going, slug, provider }: { going: GoingLive; slug: string; provider: string }) {
  return (
    <>
      <form action={connectDomainAction}>
        <input type="hidden" name="site" value={slug} />
        <SubmitButton variant="solid" icon={<PlugsConnected size={18} weight="bold" aria-hidden="true" />}>
          Connect at {provider}
        </SubmitButton>
      </form>
      {/* Some settings are in, so what's left of the old ones is why this isn't done: shown without being asked for. */}
      <details open={going.partlyMoved && going.oldRecords.length > 0}>
        <summary className="text-ink-soft hover:text-ink w-fit cursor-pointer text-sm">Change the settings yourself</summary>
        <div className="mt-4">
          <ManualSettings going={going} />
        </div>
      </details>
    </>
  );
}

function LiveAddress({ going }: { going: GoingLive }) {
  return (
    <>
      Your new website is online at{" "}
      <a href={going.liveUrl} target="_blank" rel="noopener" className="text-ink underline underline-offset-4">
        {new URL(going.liveUrl).host}
      </a>
      .
    </>
  );
}

/** Why the settings aren't offered yet. */
const HELD_BACK: Record<Exclude<EmailCheck, "safe">, (domain: string) => string> = {
  "at-risk": () => "Your email runs on the same setting as your old website, so we'll move your email first. Until we email you, your domain keeps showing your old website.",
  unknown: (domain) => `We couldn't check ${domain} just now. Reload this page in a minute.`,
};

function HeldBack({ going, check }: { going: GoingLive; check: Exclude<EmailCheck, "safe"> }) {
  return (
    <p className="text-ink-soft text-pretty">
      <LiveAddress going={going} /> {HELD_BACK[check](going.domain!)}
    </p>
  );
}

const HELP = `mailto:hello@defect.tech?subject=${encodeURIComponent("Connect my domain")}`;

function ConnectDomain({ going, slug }: { going: GoingLive; slug: string }) {
  const ask = going.oneClickAt ? `Sign in at ${going.oneClickAt} and approve the change.` : "Change these settings where your domain is managed.";
  return (
    <>
      <p className="text-ink-soft text-pretty">
        <LiveAddress going={going} /> {going.domainShowsOldSite ? `Visitors to ${going.domain} still see your old website until you connect the domain.` : `It isn't on ${going.domain} until you connect the domain.`} {ask}
      </p>
      {going.oneClickAt ? <ConnectInOneStep going={going} slug={slug} provider={going.oneClickAt} /> : <ManualSettings going={going} />}
      <p className="text-ink-soft text-sm text-pretty">
        {going.oneClickAt ? "" : "Leave every other setting as it is, so your email keeps working. "}It can take a few hours before everyone sees your new website at {going.domain}. This step turns green once it&apos;s connected.
      </p>
      <p className="text-sm">
        <a href={HELP} className="underline underline-offset-4">
          Email us if you&apos;d like us to do this for you
        </a>
      </p>
    </>
  );
}

const SETTING_UP: Record<NonNullable<GoingLive["settingUpDomain"]>, (domain: string) => string> = {
  working: (domain) => `We're getting it ready for ${domain}. This takes a few minutes, and this page updates by itself.`,
  failed: (domain) => `Something went wrong getting it ready for ${domain}. We've been told, and we'll email you once it's fixed.`,
};

function MoveDomain({ going, slug, result }: { going: GoingLive; slug: string; result: ConnectResult | null }) {
  if (going.settingUpDomain) {
    return (
      <p className="text-ink-soft text-pretty">
        <LiveAddress going={going} /> {SETTING_UP[going.settingUpDomain](going.domain!)}
      </p>
    );
  }
  if (going.emailCheck !== "safe") return <HeldBack going={going} check={going.emailCheck} />;
  const notice = result ? RESULT_NOTICES[result] : null;
  return (
    <>
      {notice && <Notice tone={notice.tone}>{notice.text(going)}</Notice>}
      <ConnectDomain going={going} slug={slug} />
    </>
  );
}

/** The last step: point the owner's domain at the live site, in one approval where their DNS provider allows it. */
export default function DomainStep({ choice, ...props }: { going: GoingLive; slug: string; result: ConnectResult | null; choice: DomainChoice | null }) {
  return (
    <>
      <OldSiteLosses sentences={props.going.oldSiteLosses} heading={<h4 className="font-semibold">Not on your new website</h4>} note="Tell us if you need any of these before your domain moves." />
      <MoveDomain {...props} />
      {props.going.settingUpDomain !== "working" && <ChooseDomain slug={props.slug} domain={props.going.domain} choice={choice} />}
    </>
  );
}
