"use client";

import { ArrowsClockwise, PaperPlaneTilt, Prohibit } from "@phosphor-icons/react";
import { useState, useTransition } from "react";
import { checkMailAction, optOutAction, replyAction, type ReplyState } from "@/app/admin/(panel)/messages/actions";
import { useDraftText } from "@/hooks/useDraftText";
import { useFormAction } from "@/hooks/useFormAction";
import { attempt } from "@/lib/attempt";
import { MAYBE_SENT } from "@/lib/failures";
import { Button } from "../Button";
import ConfirmButton from "./ConfirmButton";
import { controlClass } from "./fields";
import SubmitButton from "./SubmitButton";
import { Notice } from "./ui";

export function CheckMailButton() {
  const [pending, startTransition] = useTransition();
  const [summary, setSummary] = useState("");
  const check = () => startTransition(async () => setSummary((await attempt(checkMailAction, { summary: "Mail wasn't checked. Check your connection and try again." })).summary));
  return (
    <div className="flex items-center gap-3">
      {summary && (
        <p role="status" className="text-ink-soft text-sm">
          {summary}
        </p>
      )}
      <Button size="sm" onClick={check} disabled={pending} aria-busy={pending} icon={<ArrowsClockwise size={16} weight="bold" className={pending ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden="true" />}>
        Check mail
      </Button>
    </div>
  );
}

export function ReplyBox({ businessId, to, from }: { businessId: string; to: string; from: string | null }) {
  const [state, action] = useFormAction(replyAction.bind(null, businessId), { ok: false } as ReplyState, () => ({ ok: false, error: MAYBE_SENT }));
  const [body, setBody] = useDraftText(state.sentAt);

  return (
    <form action={action} className="flex flex-col gap-3">
      <label htmlFor="reply" className="text-sm font-medium">
        {from ? `Reply to ${to} from ${from}` : `Reply to ${to}`}
      </label>
      <textarea id="reply" name="body" required rows={5} value={body} onChange={(event) => setBody(event.target.value)} className={`${controlClass} resize-y`} placeholder="Hi Sam," />
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      {state.sentAt && <Notice tone="good">Sent.</Notice>}
      <div className="flex justify-end">
        <SubmitButton variant="solid" icon={<PaperPlaneTilt size={18} weight="bold" aria-hidden="true" />}>
          Send reply
        </SubmitButton>
      </div>
    </form>
  );
}

/** Opting out is permanent for the whole email domain, so it asks once more before doing it. */
export function OptOutButton({ businessId, domain, suggested }: { businessId: string; domain: string; suggested: boolean }) {
  return (
    <ConfirmButton
      label="Mark opted out"
      variant={suggested ? "soft" : "ghost"}
      icon={<Prohibit size={16} aria-hidden="true" />}
      warning={`Nobody at ${domain || "this address"} will be emailed again.`}
      confirmLabel="Opt out"
      onConfirm={() => optOutAction(businessId)}
    />
  );
}
