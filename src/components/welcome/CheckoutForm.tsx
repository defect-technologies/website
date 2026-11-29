"use client";

import { CircleNotch, Lock } from "@phosphor-icons/react";
import { PaymentElement, useCheckoutElements, type StripeCheckoutElementsValue } from "@stripe/react-stripe-js/checkout";
import { useState, type FormEvent } from "react";
import { acceptTermsAction } from "@/app/welcome/[code]/actions";
import { Button } from "../Button";
import { TextField } from "../admin/fields";
import { Card, Notice } from "../admin/ui";
import PromoCode from "./PromoCode";

export function CheckoutFailed() {
  return (
    <Notice tone="bad">
      The payment form didn&apos;t load. Try refreshing the page. If that doesn&apos;t work, email{" "}
      <a href="mailto:hello@defect.tech" className="underline underline-offset-4">
        hello@defect.tech
      </a>
      . We&apos;ll sign you up by email instead.
    </Notice>
  );
}

/** The form's own outline while Stripe answers, so the page doesn't jump when the fields arrive. */
export function CheckoutLoading() {
  return (
    <Card className="flex min-h-[34rem] flex-col gap-6 p-6 sm:p-8" aria-busy="true">
      <span className="sr-only">Loading the payment form</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex flex-col gap-2" aria-hidden="true">
          <span className="bg-paper-shade h-4 w-32 rounded-sm" />
          <span className="bg-paper-shade h-11 rounded-lg" />
        </div>
      ))}
    </Card>
  );
}

export default function CheckoutForm({ code, suggestedEmail }: { code: string; suggestedEmail: string }) {
  const result = useCheckoutElements();
  if (result.type === "loading") return <CheckoutLoading />;
  if (result.type === "error") return <CheckoutFailed />;
  return <PaymentForm checkout={result.checkout} code={code} suggestedEmail={suggestedEmail} />;
}

type Checkout = StripeCheckoutElementsValue;

/** Stripe answers with the terms time recorded, then takes the payment and sends the owner to the done page. */
async function pay(checkout: Checkout, code: string, email: string): Promise<string | null> {
  const terms = await checkout.runServerUpdate(() => acceptTermsAction(code, checkout.id));
  if (terms.type === "error") return terms.error.message;
  const paid = await checkout.confirm({ email });
  return paid.type === "error" ? paid.error.message : null;
}

function PaymentForm({ checkout, code, suggestedEmail }: { checkout: Checkout; code: string; suggestedEmail: string }) {
  const [email, setEmail] = useState(suggestedEmail);
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dueToday = checkout.total.total;
  const needsCard = dueToday.minorUnitsAmount > 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    setPaying(true);
    setProblem(null);
    const failure = await pay(checkout, code, email.trim()).catch(() => "The payment didn't go through. Check your connection and try again.");
    if (failure) {
      setProblem(failure);
      setPaying(false);
    }
  };

  return (
    <Card className="p-6 sm:p-8">
      <form onSubmit={submit} className="flex flex-col gap-6">
        <TextField
          label="Email for your account"
          name="accountEmail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          hint="You'll sign in to your portal with this email. It's also where we'll write to you."
        />
        {needsCard && <PaymentElement options={{ layout: "tabs" }} />}
        <PromoCode checkout={checkout} />
        <label className="flex items-start gap-3 text-base">
          <input type="checkbox" name="terms" required className="accent-ink mt-0.5 size-5 shrink-0" />
          <span>
            I agree to the{" "}
            <a href="/terms" target="_blank" rel="noopener" className="decoration-ink/30 hover:decoration-ink underline underline-offset-4">
              Terms of Service
            </a>
            .
          </span>
        </label>
        {problem && <Notice tone="bad">{problem}</Notice>}
        <PayButton paying={paying} amount={needsCard ? dueToday.amount : null} />
      </form>
    </Card>
  );
}

function PayButton({ paying, amount }: { paying: boolean; amount: string | null }) {
  const label = amount ? `Pay ${amount} and start my plan` : "Start my plan";
  const icon = paying ? (
    <CircleNotch size={18} weight="bold" aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
  ) : (
    <Lock size={18} weight="bold" aria-hidden="true" />
  );
  return (
    <Button type="submit" variant="solid" disabled={paying} icon={icon} className="w-full">
      {label}
    </Button>
  );
}
