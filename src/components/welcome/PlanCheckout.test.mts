import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

mock.module("@/app/welcome/[code]/actions", { namedExports: { recordEarlierPaymentAction: async () => false, startCheckoutAction: async () => "", acceptTermsAction: async () => {} } });
mock.module("next/navigation", { namedExports: { useRouter: () => ({ refresh: () => {} }) } });

const { default: PlanCheckout } = await import("./PlanCheckout");

test("the checkout waits for the owner to ask to pay", () => {
  const html = renderToString(createElement(PlanCheckout, { code: "abcd", publishableKey: "pk_test_stand_in", suggestedEmail: "", monthlyPrice: 59 }));
  assert.match(html, /Continue to payment/);
  assert.match(html, /Your plan renews every month at [^.]*59[^.]* until you cancel\.<\/p>/);
  assert.doesNotMatch(html, /cancel online/);
  assert.doesNotMatch(html, /Loading the payment form/);
});

test("Stripe is imported in the way that loads nothing until asked", () => {
  const source = readFileSync(new URL("./PlanCheckout.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ loadStripe \} from "@stripe\/stripe-js\/pure"/);
});
