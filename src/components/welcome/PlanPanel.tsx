import type { ReactNode } from "react";
import { CONTACT_LINE, SELLER_BY_EMAIL } from "@/content/welcome";
import { REGULAR_MONTHLY_PRICE } from "@/lib/emailTemplate";
import { LEGAL_NAME, MAILING_ADDRESS } from "@/lib/seo";
import { Card } from "../admin/ui";
import LinkedText from "./LinkedText";
import { Guarantee, ReturningRefundRule } from "./RefundPolicy";

function PriceSummary({ price }: { price: number }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-baseline gap-2">
        <span className="font-display text-ink text-8xl leading-none font-black tabular-nums">${price}</span>
        <span className="text-ink-soft text-xl">a month</span>
      </p>
      {price < REGULAR_MONTHLY_PRICE && <p className="text-ink-soft text-lg text-pretty">The plan is usually ${REGULAR_MONTHLY_PRICE} a month. Your price stays the same for as long as you&rsquo;re with us.</p>}
    </div>
  );
}

/** California (BPC 17538(d)) wants the seller's name and address before payment, no smaller than the offer, with how to get them by email beside them. */
function Seller() {
  return (
    <p className="text-ink-soft text-pretty">
      <span className="block">{LEGAL_NAME}</span>
      <span className="block">{MAILING_ADDRESS}</span>
      <LinkedText>{SELLER_BY_EMAIL}</LinkedText>
    </p>
  );
}

function Payment({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {children}
      <p className="text-ink-soft text-pretty">
        <LinkedText>{CONTACT_LINE}</LinkedText>
      </p>
      <Seller />
    </div>
  );
}

type Props = { price: number; returning: boolean; children: ReactNode };

/**
 * The price, the refund rule and the checkout on one card. The payment form opens where its button was, so nothing
 * else on the card moves. A returning client has no guarantee, so their checkout takes that half of the card.
 */
export default function PlanPanel({ price, returning, children }: Props) {
  if (returning) {
    return (
      <Card className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div className="flex flex-col gap-4">
          <PriceSummary price={price} />
          <ReturningRefundRule />
        </div>
        <Payment>{children}</Payment>
      </Card>
    );
  }
  return (
    <Card className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-0 lg:p-0">
      <div className="lg:px-10 lg:pt-10">
        <PriceSummary price={price} />
      </div>
      <div className="lg:bg-paper-shade/60 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:rounded-r-2xl lg:p-10">
        <div className="lg:sticky lg:top-24">
          <Guarantee />
        </div>
      </div>
      <div className="lg:px-10 lg:pb-10">
        <Payment>{children}</Payment>
      </div>
    </Card>
  );
}
