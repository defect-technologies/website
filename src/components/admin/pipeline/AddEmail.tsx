"use client";

import { EnvelopeSimple } from "@phosphor-icons/react";
import { addEmailAction, type EmailState } from "@/app/admin/(panel)/pipeline/actions";
import { useFormAction } from "@/hooks/useFormAction";
import { NOTHING_SAVED } from "@/lib/failures";
import { TextField } from "../fields";
import SubmitButton from "../SubmitButton";

/** Where a founder types the address they found. Once it is saved, the business leaves this step's warning group. */
export default function AddEmail({ businessId }: { businessId: string }) {
  const [state, save] = useFormAction<EmailState>(addEmailAction.bind(null, businessId), {}, (_previous, typed) => ({ error: NOTHING_SAVED, typed: typed.email }));
  return (
    <form action={save} noValidate className="flex max-w-md flex-col items-start gap-3">
      <div className="w-full">
        <TextField label="Email address" id={`email-${businessId}`} name="email" type="email" autoComplete="off" required defaultValue={state.typed} error={state.error} />
      </div>
      <SubmitButton variant="solid" icon={<EnvelopeSimple size={18} aria-hidden="true" />}>
        Save email address
      </SubmitButton>
    </form>
  );
}
