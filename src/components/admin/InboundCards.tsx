"use client";

import { ChatText, EnvelopeSimple, Globe, Hammer, PaperPlaneTilt, PencilSimple, Phone, X, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import type { ReactNode } from "react";
import { acceptRequestAction, closeRequestAction, declineRequestAction, replyRequestAction, type RequestActionState } from "@/app/admin/(panel)/requests/actions";
import { useDraftText } from "@/hooks/useDraftText";
import { useFormAction } from "@/hooks/useFormAction";
import { MAYBE_SENT, NOTHING_SAVED } from "@/lib/failures";
import { ABOUT_LIMIT, awaitsReplyAfterAnswer, type InboundSource } from "@/lib/inbound";
import type { Stage } from "@/lib/stages";
import type { InboundRequest } from "@/server/db/schema";
import ConfirmSubmit from "./ConfirmSubmit";
import { TextAreaField, TextField } from "./fields";
import MessageFiles from "./MessageFiles";
import SubmitButton from "./SubmitButton";
import { Card, Notice, StageChip, When } from "./ui";

const IDLE: RequestActionState = { ok: false, message: "" };

export type MatchedLead = { id: string; businessName: string; stage: Stage } | null;

function Outcome({ state }: { state: RequestActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? "good" : "bad"}>{state.message}</Notice>;
}

const summaryClass = "text-ink-soft hover:text-ink inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 text-sm font-medium [&::-webkit-details-marker]:hidden";

const SOURCE: Record<InboundSource, { Icon: typeof Globe; label: string }> = {
  form: { Icon: Globe, label: "From the form" },
  email: { Icon: EnvelopeSimple, label: "By email" },
  call: { Icon: Phone, label: "From the booking page" },
};

/** Why a form was held shows as words. Client care's reason for its sorting is in the tooltip. */
function Origin({ request }: { request: InboundRequest }) {
  const { Icon: SourceIcon, label } = SOURCE[request.source];
  const held = request.kind === "held";
  return (
    <p className="text-ink-faint flex flex-wrap items-center gap-x-2 text-sm" title={!held && request.reason ? `Client care: ${request.reason}` : undefined}>
      <SourceIcon size={16} aria-label={label} />
      <span>{request.name ? `${request.name}, ${request.email}` : request.email}</span>
      <When date={request.at} />
      {held && <span className="text-warn w-full font-medium">{request.reason}</span>}
    </p>
  );
}

function TheirWords({ text }: { text: string }) {
  if (!text) return null;
  return <p className="bg-paper-shade/60 max-w-prose rounded-xl p-3 text-sm whitespace-pre-wrap">{text}</p>;
}

function LeadMatch({ lead }: { lead: MatchedLead }) {
  if (!lead) return null;
  return (
    <p className="text-warn flex flex-wrap items-center gap-2 text-sm font-medium" title="We already have this business, so the preview goes on its page. If we haven't emailed them yet, we'll use the address from this request.">
      <Link href={`/admin/business/${lead.id}`} className="underline underline-offset-4">
        Same as {lead.businessName}
      </Link>
      <StageChip stage={lead.stage} />
    </p>
  );
}

function CardShell({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Card id={`request-${id}`} className="flex scroll-mt-8 flex-col gap-3 p-5">
      <h3 className="text-xl font-semibold">{title}</h3>
      {children}
    </Card>
  );
}

const couldNot = (message: string) => (previous: RequestActionState, typed: Record<string, string>): RequestActionState => ({ ...previous, ok: false, doneAt: undefined, message, values: typed });

/** A fold in a card's action row that opens over the full width of the card. */
function CardFold({ icon: FoldIcon, label, open, children }: { icon: Icon; label: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="order-last open:basis-full" open={open}>
      <summary className={summaryClass}>
        <FoldIcon size={16} aria-hidden="true" />
        {label}
      </summary>
      {children}
    </details>
  );
}

function DeclineForm({ request }: { request: InboundRequest }) {
  const [declined, decline] = useFormAction(declineRequestAction, IDLE, couldNot(MAYBE_SENT));
  const [reply, setReply] = useDraftText(declined.doneAt);
  return (
    <CardFold icon={X} label="Turn down">
      <form action={decline} className="mt-2 flex flex-col gap-3">
        <input type="hidden" name="id" value={request.id} />
        <TextAreaField label="Reply (optional)" id={`decline-${request.id}`} name="reply" rows={3} placeholder="Leave empty to close without writing back" value={reply} onChange={(event) => setReply(event.target.value)} />
        <Outcome state={declined} />
        <div>
          <SubmitButton variant="soft" size="sm" icon={<X size={16} weight="bold" aria-hidden="true" />}>
            Turn down
          </SubmitButton>
        </div>
      </form>
    </CardFold>
  );
}

/** Writes back from hello@ and keeps the request open. */
function AnswerForm({ request }: { request: InboundRequest }) {
  const [state, action] = useFormAction(replyRequestAction, IDLE, couldNot(MAYBE_SENT));
  const [reply, setReply] = useDraftText(state.doneAt);
  return (
    <CardFold icon={ChatText} label="Reply">
      <form action={action} className="mt-2 flex flex-col gap-3">
        <input type="hidden" name="id" value={request.id} />
        <TextAreaField label="Reply from hello@" id={`answer-${request.id}`} name="reply" rows={3} required value={reply} onChange={(event) => setReply(event.target.value)} />
        <Outcome state={state} />
        <div>
          <SubmitButton variant="solid" size="sm" icon={<PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />}>
            Send reply
          </SubmitButton>
        </div>
      </form>
    </CardFold>
  );
}

function OurReply({ request }: { request: InboundRequest }) {
  if (!request.repliedAt) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-ink-faint text-sm">
        You replied <When date={request.repliedAt} />
      </p>
      <TheirWords text={request.replyBody} />
    </div>
  );
}

/** Build a preview, with the details the builder uses folded away. The form is `contents` so its button and fold sit in the card's action row. */
function AcceptForm({ request, action, typed }: { request: InboundRequest; action: (form: FormData) => void; typed?: Record<string, string> }) {
  const field = (name: string) => `${name}-${request.id}`;
  const shown = { ...request, ...typed };
  return (
    <form action={action} className="contents">
      <input type="hidden" name="id" value={request.id} />
      <SubmitButton variant="solid" size="sm" icon={<Hammer size={16} weight="bold" aria-hidden="true" />}>
        Build a preview
      </SubmitButton>
      <CardFold icon={PencilSimple} label="Edit details" open={!request.businessName}>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <TextField label="Business name" id={field("businessName")} name="businessName" defaultValue={shown.businessName} required />
          <TextField label="Website" id={field("website")} name="website" defaultValue={shown.website} placeholder="None" />
          <TextField label="Their name" id={field("name")} name="name" defaultValue={shown.name} />
          <TextField label="Email" id={field("email")} name="email" type="email" defaultValue={shown.email} required />
          <div className="sm:col-span-2">
            <TextAreaField label="About the business" id={field("about")} name="about" defaultValue={shown.about} maxLength={ABOUT_LIMIT} rows={4} />
          </div>
        </div>
      </CardFold>
    </form>
  );
}

/** Someone asked for a website. Building a preview makes them a lead; the folded fields are what the builder and the email use. */
export function RequestCard({ request, lead, gmailUrl }: { request: InboundRequest; lead: MatchedLead; gmailUrl: string | null }) {
  const [accepted, accept] = useFormAction(acceptRequestAction, IDLE, couldNot(NOTHING_SAVED));
  return (
    <CardShell id={request.id} title={request.businessName || request.email}>
      <Origin request={request} />
      <LeadMatch lead={lead} />
      {request.website ? (
        <a href={request.website} target="_blank" rel="noreferrer" className="w-fit text-sm font-medium underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
          {request.website.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="text-warn text-sm font-medium" title="The builder only has what they told us.">
          No website
        </span>
      )}
      <TheirWords text={request.about || request.body} />
      <MessageFiles files={request.attachments} gmailUrl={gmailUrl} />
      <OurReply request={request} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AcceptForm request={request} action={accept} typed={accepted.values} />
        <AnswerForm request={request} />
        <DeclineForm request={request} />
      </div>
      <Outcome state={accepted} />
    </CardShell>
  );
}

/** An email Client care couldn't answer, open until a reply goes out. A founder replies from hello@defect.tech, or closes it. */
export function FounderEmailCard({ request, gmailUrl }: { request: InboundRequest; gmailUrl: string | null }) {
  const [state, action] = useFormAction(closeRequestAction, IDLE, couldNot(MAYBE_SENT));
  const [reply, setReply] = useDraftText(state.doneAt);
  const closeWithoutReply = (form: FormData) => {
    form.set("intent", "close");
    action(form);
  };
  return (
    <CardShell id={request.id} title={request.subject || request.email}>
      <Origin request={request} />
      {request.businessName && <p className="text-sm font-medium">{request.businessName}</p>}
      <TheirWords text={request.body} />
      <MessageFiles files={request.attachments} gmailUrl={gmailUrl} />
      {awaitsReplyAfterAnswer(request) && <p className="text-ink-soft text-sm">The Client care bot has your answer but hasn&apos;t replied yet.</p>}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={request.id} />
        <TextAreaField label="Reply from hello@" id={`reply-${request.id}`} name="reply" rows={3} value={reply} onChange={(event) => setReply(event.target.value)} />
        <Outcome state={state} />
        <div className="flex flex-wrap gap-2">
          <SubmitButton variant="solid" size="sm" icon={<PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />}>
            Send reply
          </SubmitButton>
          <ConfirmSubmit
            trigger="Close without replying"
            question={`Close this with no reply to ${request.email}?`}
            confirmLabel="Close it"
            triggerVariant="ghost"
            variant="soft"
            size="sm"
            formAction={closeWithoutReply}
          />
        </div>
      </form>
    </CardShell>
  );
}
