"use client";

import { CheckoutElementsProvider } from "@stripe/react-stripe-js/checkout";
import { loadStripe } from "@stripe/stripe-js";
import { useEffect, useMemo, useState } from "react";
import { startCheckoutAction } from "@/app/welcome/[code]/actions";
import CheckoutForm, { CheckoutFailed, CheckoutLoading } from "./CheckoutForm";
import { CHECKOUT_APPEARANCE, CHECKOUT_FONTS } from "./stripeAppearance";

type Start = { state: "starting" } | { state: "ready"; clientSecret: string } | { state: "failed" };

/** What paying signs them up for, said where they pay: the price, that it renews, and how to stop it. */
function RenewalTerms({ monthlyPrice }: { monthlyPrice: number }) {
  return <p className="text-ink-soft text-sm text-pretty">Your plan renews every month at ${monthlyPrice} until you cancel. You can cancel online anytime from your portal.</p>;
}

/** The page's own checkout form around Stripe's card fields, and the renewal terms under it. The checkout starts when the page opens. */
export default function PlanCheckout({ code, publishableKey, suggestedEmail, monthlyPrice }: { code: string; publishableKey: string; suggestedEmail: string; monthlyPrice: number }) {
  const [start, setStart] = useState<Start>({ state: "starting" });
  const stripe = useMemo(() => loadStripe(publishableKey), [publishableKey]);

  useEffect(() => {
    let current = true;
    startCheckoutAction(code).then(
      (clientSecret) => current && setStart({ state: "ready", clientSecret }),
      () => current && setStart({ state: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [code]);

  if (start.state === "failed") return <CheckoutFailed />;
  if (start.state === "starting") return <CheckoutLoading />;
  return (
    <div className="flex flex-col gap-4">
      <CheckoutElementsProvider
        stripe={stripe}
        options={{ clientSecret: start.clientSecret, defaultValues: { email: suggestedEmail }, elementsOptions: { appearance: CHECKOUT_APPEARANCE, fonts: CHECKOUT_FONTS, loader: "never" } }}
      >
        <CheckoutForm code={code} suggestedEmail={suggestedEmail} />
      </CheckoutElementsProvider>
      <RenewalTerms monthlyPrice={monthlyPrice} />
    </div>
  );
}
