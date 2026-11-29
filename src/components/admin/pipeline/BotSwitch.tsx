"use client";

import { useOptimistic, useTransition } from "react";
import { setFounderAnswersAction } from "@/app/admin/(panel)/pipeline/actions";
import Switch from "../Switch";

/** Whether the step's bot answers this business. Off, a founder answers it and the bot sends it nothing. */
export default function BotSwitch({ businessId, botName, founderAnswers }: { businessId: string; botName: string; founderAnswers: boolean }) {
  const [, startTransition] = useTransition();
  const [botAnswers, setBotAnswers] = useOptimistic(!founderAnswers);
  const change = (checked: boolean) =>
    startTransition(async () => {
      setBotAnswers(checked);
      await setFounderAnswersAction(businessId, !checked);
    });
  return (
    <div className="flex flex-col">
      <Switch label={`The ${botName} bot answers them`} checked={botAnswers} onChange={(event) => change(event.target.checked)} />
      {!botAnswers && <p className="text-ink-soft text-sm">You answer this business. The bot sends it nothing, and no follow-up goes out by itself.</p>}
    </div>
  );
}
