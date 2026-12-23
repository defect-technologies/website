"use client";

import { useOptimistic, useTransition } from "react";
import { setMonthlyReportAction } from "@/app/admin/(panel)/pipeline/actions";
import Switch from "../Switch";

/** Whether a client gets the monthly email about their site. */
export default function ReportSwitch({ businessId, stopped }: { businessId: string; stopped: boolean }) {
  const [, startTransition] = useTransition();
  const [sends, setSends] = useOptimistic(!stopped);
  const change = (checked: boolean) =>
    startTransition(async () => {
      setSends(checked);
      await setMonthlyReportAction(businessId, checked);
    });
  return <Switch label="Send them the monthly report" checked={sends} onChange={(event) => change(event.target.checked)} />;
}
