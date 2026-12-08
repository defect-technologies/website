import { PlugsConnected } from "@phosphor-icons/react/dist/ssr";
import { connectDomainAction } from "@/app/portal/actions";
import SubmitButton from "@/components/admin/SubmitButton";
import { Notice } from "@/components/admin/ui";
import type { ConnectResult } from "@/lib/domainConnectResult";
import type { LaunchRecord } from "@/lib/launchRecords";
import type { GoingLive } from "@/server/portal/goingLive";
import CopyValue from "./CopyValue";

function RecordRow({ record }: { record: LaunchRecord }) {
  return (
    <tr className="border-ink/10 border-t align-middle">
      <td className="py-2 pr-4 font-mono text-sm">{record.type}</td>
      <td className="py-2 pr-4 font-mono text-sm">{record.name}</td>
      <td className="py-2 pr-2 font-mono text-sm break-all">{record.value}</td>
      <td className="py-1 text-right">
        <CopyValue value={record.value} label={`the ${record.type} value`} />
      </td>
    </tr>
  );
}

function RecordTable({ records }: { records: LaunchRecord[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead className="text-ink-faint text-sm">
          <tr>
            <th scope="col" className="pb-1 font-normal">Type</th>
            <th scope="col" className="pb-1 font-normal">Name</th>
            <th scope="col" className="pb-1 font-normal">Value</th>
            <th scope="col" className="sr-only">Copy</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <RecordRow key={`${record.type}-${record.host}-${record.value}`} record={record} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RESULT_NOTICES: Record<ConnectResult, { tone: "good" | "warn" | "bad"; text: (going: GoingLive) => string }> = {
  sent: { tone: "good", text: (going) => `Your records are in. It can take a few hours before ${going.domain} shows your new website.` },
  partial: { tone: "warn", text: () => "Some of the records didn't go in. Add the missing ones from the list below, or reply to our email and we'll help." },
  denied: { tone: "warn", text: () => "Nothing was changed. Connect again when you're ready." },
  "wrong-account": { tone: "warn", text: (going) => `${going.domain} isn't in the account you signed in to. Sign in to the account that holds it, then connect again.` },
  failed: { tone: "bad", text: () => "That didn't work, and nothing was changed. Try again, or add the records yourself." },
};

function ConnectInOneStep({ going, slug, provider }: { going: GoingLive; slug: string; provider: string }) {
  return (
    <>
      <form action={connectDomainAction}>
        <input type="hidden" name="site" value={slug} />
        <SubmitButton variant="solid" icon={<PlugsConnected size={18} weight="bold" aria-hidden="true" />}>
          Connect at {provider}
        </SubmitButton>
      </form>
      <details>
        <summary className="text-ink-soft hover:text-ink w-fit cursor-pointer text-sm">Add the records yourself</summary>
        <div className="mt-3 flex flex-col gap-3">
          <RecordTable records={going.records} />
        </div>
      </details>
    </>
  );
}

/** The last step: point the owner's domain at the live site, in one approval where their DNS provider allows it. */
export default function DomainStep({ going, slug, result }: { going: GoingLive; slug: string; result: ConnectResult | null }) {
  const notice = result ? RESULT_NOTICES[result] : null;
  const where = going.dnsHost ? `at ${going.dnsHost}` : "where your domain is managed";
  const ask = going.oneClickAt ? `sign in at ${going.oneClickAt} and approve the records we need.` : `sign in ${where} and add these records:`;
  return (
    <>
      {notice && <Notice tone={notice.tone}>{notice.text(going)}</Notice>}
      <p className="text-ink-soft text-pretty">
        Your website is live at{" "}
        <a href={going.liveUrl} target="_blank" rel="noopener" className="text-ink underline underline-offset-4">
          {new URL(going.liveUrl).host}
        </a>
        . To show it at {going.domain}, {ask}
      </p>
      {going.oneClickAt ? <ConnectInOneStep going={going} slug={slug} provider={going.oneClickAt} /> : <RecordTable records={going.records} />}
      <p className="text-ink-soft text-sm text-pretty">
        {going.oneClickAt ? "" : "Change only these. "}Your email keeps working because its records stay as they are. This step turns green once {going.domain} shows your new website. If you&apos;d rather we did it, reply to our
        email.
      </p>
    </>
  );
}
