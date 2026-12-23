import { PlugsConnected } from "@phosphor-icons/react/dist/ssr";
import { connectDomainAction } from "@/app/portal/actions";
import SubmitButton from "@/components/admin/SubmitButton";
import { Notice } from "@/components/admin/ui";
import OldSiteLosses from "@/components/OldSiteLosses";
import type { ConnectResult } from "@/lib/domainConnectResult";
import type { EmailCheck } from "@/server/integrations/domainRecords";
import type { GoingLive } from "@/server/portal/goingLive";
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

/** What the old website left behind, which would keep sending some visitors to it. */
function OldSettings({ going }: { going: GoingLive }) {
  if (going.oldRecords.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="font-semibold">Delete these old ones</h4>
      <RecordTable records={going.oldRecords} copy={false} />
    </div>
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
      {going.partlyMoved && <OldSettings going={going} />}
      <details>
        <summary className="text-ink-soft hover:text-ink w-fit cursor-pointer text-sm">Add the settings yourself</summary>
        <div className="mt-3 flex flex-col gap-3">
          <RecordTable records={going.records} />
          {!going.partlyMoved && <OldSettings going={going} />}
        </div>
      </details>
    </>
  );
}

function ManualSettings({ going }: { going: GoingLive }) {
  return (
    <>
      <RecordTable records={going.records} />
      <OldSettings going={going} />
    </>
  );
}

function LiveAddress({ going }: { going: GoingLive }) {
  return (
    <>
      Your website is live at{" "}
      <a href={going.liveUrl} target="_blank" rel="noopener" className="text-ink underline underline-offset-4">
        {new URL(going.liveUrl).host}
      </a>
      .
    </>
  );
}

/** Why the settings aren't offered yet. */
const HELD_BACK: Record<Exclude<EmailCheck, "safe">, (domain: string) => string> = {
  "at-risk": () => "Your email runs on the same setting as your old website, so we'll move it first. We'll email you.",
  unknown: (domain) => `We couldn't check ${domain} just now. Reload this page in a minute.`,
};

function HeldBack({ going, check }: { going: GoingLive; check: Exclude<EmailCheck, "safe"> }) {
  return (
    <p className="text-ink-soft text-pretty">
      <LiveAddress going={going} /> {HELD_BACK[check](going.domain!)}
    </p>
  );
}

function ConnectDomain({ going, slug }: { going: GoingLive; slug: string }) {
  const where = going.dnsHost ? `at ${going.dnsHost}` : "where your domain is managed";
  const ask = going.oneClickAt
    ? `sign in at ${going.oneClickAt} and approve the change.`
    : `sign in ${where} and add these settings. Replace any you already have with the same name.`;
  return (
    <>
      <p className="text-ink-soft text-pretty">
        <LiveAddress going={going} /> To show it at {going.domain}, {ask}
      </p>
      {going.oneClickAt ? <ConnectInOneStep going={going} slug={slug} provider={going.oneClickAt} /> : <ManualSettings going={going} />}
      <p className="text-ink-soft text-sm text-pretty">
        {going.oneClickAt ? "" : "Change only the settings listed here. "}Your email keeps working because its settings stay as they are. This step turns green once {going.domain} shows your new website. If you&apos;d rather we did it, reply to
        our email.
      </p>
    </>
  );
}

function MoveDomain({ going, slug, result }: { going: GoingLive; slug: string; result: ConnectResult | null }) {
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
export default function DomainStep(props: { going: GoingLive; slug: string; result: ConnectResult | null }) {
  return (
    <>
      <OldSiteLosses sentences={props.going.oldSiteLosses} heading={<h4 className="font-semibold">Not on your new website</h4>} note="Tell us if you need any of these before your domain moves." />
      <MoveDomain {...props} />
    </>
  );
}
