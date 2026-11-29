"use client";

import { PaperPlaneTilt } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sendFromQueue } from "@/app/admin/(panel)/outreachActions";
import type { EmailKind } from "@/server/outreach/compose";
import { Button } from "../../Button";
import { Notice } from "../ui";

type Outcome = { sent: string } | { error: string } | null;

/** Sends the email that waits for a business as it is written, without opening it. */
export default function SendNow({ kind, businessId, disabled }: { kind: EmailKind; businessId: string; disabled: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [outcome, setOutcome] = useState<Outcome>(null);

  const send = () =>
    startTransition(async () => {
      const result = await sendFromQueue(kind, businessId);
      setOutcome(result.ok ? { sent: result.to } : { error: result.error });
      if (result.ok) router.refresh();
    });

  if (outcome && "sent" in outcome) return <Notice tone="good">Sent to {outcome.sent}.</Notice>;
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="solid" onClick={send} disabled={disabled || pending} aria-busy={pending} icon={<PaperPlaneTilt size={18} weight="bold" aria-hidden="true" />}>
        {pending ? "Sending" : "Send now"}
      </Button>
      {outcome && "error" in outcome && <Notice tone="bad">{outcome.error}</Notice>}
    </div>
  );
}
