"use client";

import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { attempt } from "@/lib/attempt";
import { Button } from "../Button";
import { Notice } from "./ui";

type Props = {
  label: string;
  icon: ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  /** What happens on confirming, in one sentence. */
  warning: string;
  confirmLabel: string;
  /** Resolves to an error to show, or to nothing when it worked. */
  onConfirm: () => Promise<{ error?: string } | void>;
};

/** A button that says what it will do and asks once more before doing it. */
export default function ConfirmButton({ label, icon, variant = "ghost", warning, confirmLabel, onConfirm }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const confirm = () =>
    startTransition(async () => {
      const lost = { error: "That didn't finish. Check your connection and try again." };
      const failure = (await attempt(onConfirm, lost))?.error ?? "";
      setError(failure);
      if (failure) setConfirming(false);
    });

  if (!confirming) {
    return (
      <>
        <Button size="sm" variant={variant} onClick={() => setConfirming(true)} icon={icon}>
          {label}
        </Button>
        {error && <Notice tone="bad" className="basis-full">{error}</Notice>}
      </>
    );
  }
  return (
    <div role="group" aria-label={`Confirm: ${label}`} className="bg-bad/10 flex flex-wrap items-center gap-2 rounded-control py-1 pr-1 pl-4">
      <span className="text-bad text-sm">{warning}</span>
      <Button size="sm" variant="danger" disabled={pending} aria-busy={pending} onClick={confirm}>
        {confirmLabel}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </div>
  );
}
