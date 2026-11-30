"use client";

import { WarningCircle } from "@phosphor-icons/react";
import type { StripeCheckoutElementsValue } from "@stripe/react-stripe-js/checkout";
import { useState, type KeyboardEvent } from "react";
import { Button } from "../Button";
import { TextField } from "../admin/fields";

type Checkout = StripeCheckoutElementsValue;

const PROBLEM_ID = "promo-code-problem";

/** Few owners have a code, so the field stays closed behind a button until one asks for it. It sits inside the payment form, so Enter applies the code rather than paying. */
export default function PromoCode({ checkout }: { checkout: Checkout }) {
  const applied = checkout.discountAmounts?.[0];
  const [open, setOpen] = useState(false);
  if (applied) return <AppliedCode checkout={checkout} name={applied.promotionCode ?? applied.displayName} saving={applied.amount} />;
  if (!open) {
    return (
      <div>
        <Button variant="ghost" size="sm" className="-ml-3.5" onClick={() => setOpen(true)}>
          Add a promo code
        </Button>
      </div>
    );
  }
  return <CodeField checkout={checkout} />;
}

function AppliedCode({ checkout, name, saving }: { checkout: Checkout; name: string; saving: string }) {
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    setRemoving(true);
    await checkout.removePromotionCode();
    setRemoving(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p>
        <span className="font-medium">{name}</span> <span className="text-ink-soft">takes {saving} off.</span>
      </p>
      <Button variant="ghost" size="sm" onClick={remove} disabled={removing}>
        Remove code
      </Button>
    </div>
  );
}

function CodeField({ checkout }: { checkout: Checkout }) {
  const [code, setCode] = useState("");
  const [applying, setApplying] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  const apply = async () => {
    if (!code.trim()) return;
    setApplying(true);
    const result = await checkout.applyPromotionCode(code.trim());
    setProblem(result.type === "error" ? result.error.message : undefined);
    setApplying(false);
  };
  const applyOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void apply();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <TextField
            label="Promo code"
            name="promoCode"
            autoFocus
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={applyOnEnter}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? PROBLEM_ID : undefined}
          />
        </div>
        <Button onClick={apply} disabled={applying}>
          Apply
        </Button>
      </div>
      {problem && (
        <p id={PROBLEM_ID} className="text-bad flex items-start gap-1.5 text-sm font-medium text-pretty">
          <WarningCircle size={18} weight="fill" className="mt-px shrink-0" aria-hidden="true" />
          {problem}
        </p>
      )}
    </div>
  );
}
