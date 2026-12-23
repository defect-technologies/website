"use client";

import { PaperPlaneTilt } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendFromQueue } from "@/app/admin/(panel)/outreachActions";
import { attempt } from "@/lib/attempt";
import { MAYBE_SENT } from "@/lib/failures";
import type { EmailKind } from "@/server/outreach/compose";
import ConfirmSubmit from "../ConfirmSubmit";
import { Notice } from "../ui";

type Outcome = { sent: string } | { error: string; tries: number } | null;

/** Sends the email that waits for a business as it is written, without opening it, after one question. */
export default function SendNow({ kind, businessId, to, disabled }: { kind: EmailKind; businessId: string; to: string; disabled: boolean }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const tries = outcome && "tries" in outcome ? outcome.tries : 0;

  const send = async () => {
    const result = await attempt(() => sendFromQueue(kind, businessId), { ok: false as const, error: MAYBE_SENT });
    setOutcome(result.ok ? { sent: result.to } : { error: result.error, tries: tries + 1 });
    if (result.ok) router.refresh();
  };

  if (outcome && "sent" in outcome) return <Notice tone="good">Sent to {outcome.sent}.</Notice>;
  return (
    <form action={send} className="flex flex-col items-start gap-2">
      <ConfirmSubmit key={tries} trigger="Send now" question={`Send this to ${to}?`} confirmLabel="Send" disabled={disabled} icon={<PaperPlaneTilt size={18} weight="bold" aria-hidden="true" />} />
      {outcome && "error" in outcome && <Notice tone="bad">{outcome.error}</Notice>}
    </form>
  );
}
