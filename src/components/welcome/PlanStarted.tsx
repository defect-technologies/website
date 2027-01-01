"use client";

import { useEffect } from "react";
import { track } from "@/lib/analytics";

/** The page can show this more than once without loading again. */
let counted = false;

/** A reload, or coming back to this page later, is the same plan and not a new one. */
function arrivedFresh() {
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return visit?.type === "navigate";
}

/** Counts a paid checkout when Stripe sends the owner back. */
export default function PlanStarted({ monthlyPrice }: { monthlyPrice: number }) {
  useEffect(() => {
    if (counted || !arrivedFresh()) return;
    counted = true;
    track("plan_started", { monthly_price: monthlyPrice });
  }, [monthlyPrice]);
  return null;
}
