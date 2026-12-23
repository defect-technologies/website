import { ArrowRight, Minus, Plus, Prohibit, Storefront } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { resortRequestAction } from "@/app/admin/(panel)/requests/actions";
import { founderName } from "@/lib/founders";
import { INBOUND_KIND_LABEL, INBOUND_STATUS_LABEL } from "@/lib/inbound";
import type { InboundRequest } from "@/server/db/schema";
import SubmitButton from "./SubmitButton";
import { When } from "./ui";

/** Moves an email between kinds by hand: a missed request, or mail that needs no one. */
export function ResortButtons({ request, kinds }: { request: InboundRequest; kinds: ("request" | "ignore")[] }) {
  return (
    <form action={resortRequestAction} className="flex flex-wrap gap-2">
      <input type="hidden" name="id" value={request.id} />
      {kinds.includes("request") && (
        <SubmitButton variant="soft" size="sm" name="kind" value="request" icon={<Storefront size={16} aria-hidden="true" />}>
          It&apos;s a website request
        </SubmitButton>
      )}
      {kinds.includes("ignore") && (
        <SubmitButton variant="ghost" size="sm" name="kind" value="ignore" icon={<Prohibit size={16} aria-hidden="true" />}>
          Ignore
        </SubmitButton>
      )}
    </form>
  );
}

const sender = (request: InboundRequest) => request.businessName || request.name || request.email;

/** An email the bot hasn't sorted yet, or one it's answering. */
export function EmailRow({ request, actions }: { request: InboundRequest; actions?: ReactNode }) {
  return (
    <li className="border-ink/8 flex flex-col gap-2 border-b pb-3 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">{request.subject || "(no subject)"}</p>
        <span className="text-ink-faint text-sm">
          {request.email}, <When date={request.at} />
        </span>
      </div>
      <p className="text-ink-soft line-clamp-3 text-sm whitespace-pre-wrap" title={request.reason ? `Client care: ${request.reason}` : undefined}>
        {request.body}
      </p>
      {actions}
    </li>
  );
}

function decidedBy(request: InboundRequest) {
  const who = request.decidedBy || request.sortedBy;
  if (!who) return "";
  return who.startsWith("bot:") ? "Client care" : founderName(who);
}

function Said({ heading, text }: { heading?: string; text: string }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-1">
      {heading && <p className="font-medium">{heading}</p>}
      <p className="text-ink-soft whitespace-pre-wrap break-words">{text}</p>
    </div>
  );
}

/** A request someone already dealt with: one line that opens to what they wrote and what we answered. */
export function PastRow({ request }: { request: InboundRequest }) {
  const canReopen = request.status !== "accepted" && request.kind !== "request";
  const by = decidedBy(request);
  return (
    <li className="border-ink/8 border-b pb-3 text-sm last:border-b-0 last:pb-0">
      <details>
        <summary className="focus-visible:outline-ink grid min-h-11 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-control focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="min-w-0 truncate font-medium">{sender(request)}</span>
            <span className="text-ink-soft">
              {INBOUND_KIND_LABEL[request.kind]}: {INBOUND_STATUS_LABEL[request.status]}
              {by ? ` by ${by}` : ""}, <When date={request.at} />
            </span>
          </span>
          <Plus size={16} weight="bold" className="[details[open]>summary>&]:hidden" aria-hidden="true" />
          <Minus size={16} weight="bold" className="hidden [details[open]>summary>&]:block" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-3 pt-2">
          {request.subject && <p className="font-medium break-words">{request.subject}</p>}
          <Said text={request.about || request.body} />
          <Said heading="Our reply" text={request.replyBody} />
          {request.businessId ? (
            <Link href={`/admin/business/${request.businessId}`} className="inline-flex min-h-11 w-fit items-center gap-1 font-medium hover:underline">
              Open lead <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : (
            canReopen && <ResortButtons request={request} kinds={["request"]} />
          )}
        </div>
      </details>
    </li>
  );
}
