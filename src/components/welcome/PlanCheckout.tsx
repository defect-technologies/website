"use client";

import { CheckoutElementsProvider } from "@stripe/react-stripe-js/checkout";
import { Lock } from "@phosphor-icons/react";
import type { Stripe } from "@stripe/stripe-js";
// The package's main entry adds Stripe's script to the page as soon as it is imported; this one waits until asked.
import { loadStripe } from "@stripe/stripe-js/pure";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { recordEarlierPaymentAction, startCheckoutAction } from "@/app/welcome/[code]/actions";
import { track } from "@/lib/analytics";
import { Button } from "../Button";
import CheckoutForm, { CheckoutFailed, CheckoutLoading } from "./CheckoutForm";
import SignedUpMessage from "./SignedUpMessage";
import { CHECKOUT_APPEARANCE, CHECKOUT_FONTS } from "./stripeAppearance";

type Start = { state: "idle" } | { state: "starting" } | { state: "ready"; stripe: Stripe; clientSecret: string } | { state: "paid" } | { state: "failed" };

/** What paying signs them up for, said where they pay: the price, and that it renews until they cancel. */
function RenewalTerms({ monthlyPrice }: { monthlyPrice: number }) {
  return <p className="text-ink-soft text-sm text-pretty">Your plan renews every month at ${monthlyPrice} until you cancel.</p>;
}

async function openCheckout(code: string, publishableKey: string): Promise<Start> {
  if (await recordEarlierPaymentAction(code)) return { state: "paid" };
  const [stripe, clientSecret] = await Promise.all([loadStripe(publishableKey), startCheckoutAction(code)]);
  return stripe ? { state: "ready", stripe, clientSecret } : { state: "failed" };
}

type Props = { code: string; publishableKey: string; suggestedEmail: string; emailHint?: string; monthlyPrice: number };

/** The page's own checkout form around Stripe's card fields, and the renewal terms under it. Stripe loads when the owner asks to pay. */
export default function PlanCheckout({ code, publishableKey, suggestedEmail, emailHint, monthlyPrice }: Props) {
  const [start, setStart] = useState<Start>({ state: "idle" });
  const region = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const showSignedUp = () => {
    setStart({ state: "paid" });
    router.refresh();
  };
  const begin = async () => {
    setStart({ state: "starting" });
    // The button is about to go away, so keyboard focus stays on the area that replaces it.
    region.current?.focus({ preventScroll: true });
    const next = await openCheckout(code, publishableKey).catch((): Start => ({ state: "failed" }));
    if (next.state === "paid") return showSignedUp();
    track(next.state === "ready" ? "checkout_opened" : "checkout_failed", { monthly_price: monthlyPrice });
    setStart(next);
  };

  return (
    <div ref={region} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {start.state === "idle" && (
        <Button variant="solid" icon={<Lock size={18} weight="bold" aria-hidden="true" />} className="w-full" onClick={begin}>
          Continue to payment
        </Button>
      )}
      {start.state === "starting" && <CheckoutLoading />}
      {start.state === "failed" && <CheckoutFailed />}
      {start.state === "paid" && <SignedUpMessage />}
      {start.state === "ready" && (
        <CheckoutElementsProvider
          stripe={start.stripe}
          options={{ clientSecret: start.clientSecret, defaultValues: suggestedEmail ? { email: suggestedEmail } : undefined, elementsOptions: { appearance: CHECKOUT_APPEARANCE, fonts: CHECKOUT_FONTS, loader: "never" } }}
        >
          <CheckoutForm code={code} suggestedEmail={suggestedEmail} emailHint={emailHint} onAlreadyPaid={showSignedUp} />
        </CheckoutElementsProvider>
      )}
      {(start.state === "idle" || start.state === "ready") && <RenewalTerms monthlyPrice={monthlyPrice} />}
    </div>
  );
}
