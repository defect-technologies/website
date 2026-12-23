"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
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
  /** "end" when the trigger sits at the right end of its row, so the way out opens there. */
  align?: "start" | "end";
};

const ALIGNMENTS = {
  start: { group: "items-start", buttons: "flex-wrap" },
  // One line: a wrapped line would stack the confirm button onto the place the trigger was.
  end: { group: "items-end", buttons: "flex-row-reverse" },
};

/** Stays off while the confirmed submit runs, because it can no longer call it back. */
function CancelButton(props: ButtonProps) {
  const { pending } = useFormStatus();
  return <Button variant="ghost" autoFocus disabled={pending} {...props} />;
}

/** The asked state. The way out covers the whole width of the trigger, so a second press in the same place cannot confirm. */
export function ConfirmQuestion({ trigger, question, confirmLabel, cancelLabel = "Not yet", formAction, variant = "solid", size, icon, className = "", align = "start", onCancel }: ConfirmProps & { onCancel: () => void }) {
  const questionId = useId();
  const buttonSize = size === "icon" ? "sm" : size;
  return (
    <div role="group" aria-labelledby={questionId} className={`flex flex-col gap-2 ${ALIGNMENTS[align].group} ${className}`}>
      <p id={questionId} className="text-ink w-0 min-w-full max-w-prose text-sm font-medium text-pretty">
        {question}
      </p>
      <div className={`flex items-center gap-2 ${ALIGNMENTS[align].buttons}`}>
        <CancelButton size={buttonSize} aria-describedby={questionId} onClick={onCancel}>
          <span className="grid justify-items-center">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1 flex items-center gap-2">
              {icon}
              {trigger}
            </span>
            <span className="col-start-1 row-start-1">{cancelLabel}</span>
          </span>
        </CancelButton>
        <SubmitButton variant={variant} size={buttonSize} formAction={formAction}>
          {confirmLabel}
        </SubmitButton>
      </div>
    </div>
  );
}

/** A submit button, placed inside a form, that asks once before it submits. */
export default function ConfirmSubmit(props: ConfirmProps) {
  const { trigger, variant = "solid", triggerVariant = variant, size, icon, triggerLabel, disabled } = props;
  const [step, setStep] = useState<"idle" | "asking" | "declined">("idle");

  if (step === "asking") return <ConfirmQuestion {...props} onCancel={() => setStep("declined")} />;
  return (
    <Button variant={triggerVariant} size={size} icon={icon} disabled={disabled} autoFocus={step === "declined"} aria-label={triggerLabel} onClick={() => setStep("asking")}>
      {trigger}
    </Button>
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
