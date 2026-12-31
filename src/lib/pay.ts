import { planDate, planHasEnded } from "./cancellation";

type Payer = { paidAt: Date | null; cancelledAt: Date | null; planEndsAt: Date | null; plan: string; priceArm: number | null };

/** What a business pays us, as a figure and the sentence that goes with it. A plan that ended or never began pays $0. */
export type Pay = { pays: boolean; amount: string; per: string; note: string };

/** A plan as Stripe's sync writes it, "$59/month", and as a founder types it, "$59 a month". */
const PLAN = /^(\$[\d,.]+)\D+(month|year)$/;

function price({ plan, priceArm }: Payer): { amount: string; per: string } {
  const [, amount, per] = PLAN.exec(plan.trim()) ?? [];
  if (amount) return { amount, per: `a ${per}` };
  return priceArm ? { amount: `$${priceArm}`, per: "a month" } : { amount: "Paid", per: "" };
}

function paidNote({ paidAt, cancelledAt, planEndsAt }: Payer): string {
  if (!cancelledAt) return `Since ${planDate(paidAt!)}`;
  return planEndsAt ? `They cancelled. It ends ${planDate(planEndsAt)}` : "They cancelled";
}

function unpaidNote({ paidAt, planEndsAt, priceArm }: Payer): string {
  if (paidAt && planEndsAt) return `Their plan ended ${planDate(planEndsAt)}`;
  return priceArm ? `We ask $${priceArm} a month` : "They have no price yet";
}

export function payOf(payer: Payer, now = new Date()): Pay {
  if (payer.paidAt && !planHasEnded(payer, now)) return { pays: true, ...price(payer), note: paidNote(payer) };
  return { pays: false, amount: "$0", per: "a month", note: unpaidNote(payer) };
}
