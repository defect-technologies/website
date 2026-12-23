"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "../Button";
import SubmitButton from "./SubmitButton";

type ButtonProps = ComponentProps<typeof Button>;

export type ConfirmProps = {
  trigger: ReactNode;
  /** What happens on confirming, naming the amount, the address or the effect. */
  question: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  formAction?: ComponentProps<"button">["formAction"];
  variant?: ButtonProps["variant"];
  triggerVariant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  icon?: ReactNode;
  /** The trigger's name for screen readers, when the trigger is only an icon. */
  triggerLabel?: string;
  disabled?: boolean;
  /** Where the question opens, when it has to lie over something. */
  className?: string;
};

/** A submit button, placed inside a form, that asks once before it submits. */
export default function ConfirmSubmit({ trigger, question, confirmLabel, cancelLabel = "Not yet", formAction, variant = "solid", triggerVariant = variant, size, icon, triggerLabel, disabled, className = "" }: ConfirmProps) {
  const [step, setStep] = useState<"idle" | "asking" | "declined">("idle");
  const questionId = useId();

  if (step !== "asking") {
    return (
      <Button variant={triggerVariant} size={size} icon={icon} disabled={disabled} autoFocus={step === "declined"} aria-label={triggerLabel} onClick={() => setStep("asking")}>
        {trigger}
      </Button>
    );
  }
  // The way out comes first, where the trigger was, so a second press in the same place cannot confirm.
  return (
    <div role="group" aria-labelledby={questionId} className={`flex flex-col items-start gap-2 ${className}`}>
      <p id={questionId} className="text-ink max-w-prose text-sm font-medium text-pretty">
        {question}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size={size === "icon" ? "sm" : size} autoFocus aria-describedby={questionId} onClick={() => setStep("declined")}>
          {cancelLabel}
        </Button>
        <SubmitButton variant={variant} size={size === "icon" ? "sm" : size} formAction={formAction}>
          {confirmLabel}
        </SubmitButton>
      </div>
    </div>
  );
}

type FormProps = ConfirmProps & { action: (form: FormData) => void | Promise<void>; fields: Record<string, string> };

/** A one-button form that asks once. */
export function ConfirmForm({ action, fields, ...confirm }: FormProps) {
  return (
    <form action={action} className="contents">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ConfirmSubmit {...confirm} />
    </form>
  );
}
