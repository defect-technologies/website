"use client";

import { Plus } from "@phosphor-icons/react";
import { useFormAction, type Typed } from "@/hooks/useFormAction";
import { NOTHING_SAVED } from "@/lib/failures";
import { addDesignerAction, type FormState } from "@/app/admin/(panel)/setup/designers/actions";
import SubmitButton from "../SubmitButton";
import { TextField } from "../fields";
import { Card, Notice, Problems } from "../ui";

const EMPTY: FormState = { problems: [] };

function Outcome({ state }: { state: FormState }) {
  if (state.problems.length) return <Problems problems={state.problems} />;
  return state.done ? <Notice tone="good">{state.done}</Notice> : null;
}

/** Adds a designer by the email of the Google account they sign in with. */
export function AddDesignerForm() {
  const [state, action] = useFormAction(addDesignerAction, EMPTY, (_previous, typed: Typed) => ({ problems: [NOTHING_SAVED], values: { name: typed.name, email: typed.email, agreement: typed.agreement ?? "" } }));
  return (
    <form action={action} className="flex flex-col gap-3">
      <Outcome state={state} />
      <Card key={state.done ?? "first"} className="grid items-end gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <TextField label="Name" name="name" defaultValue={state.values?.name} required autoComplete="off" />
        <TextField label="Google account email" name="email" type="email" defaultValue={state.values?.email} required autoComplete="off" placeholder="name@example.com" />
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" name="agreement" required defaultChecked={state.values?.agreement === "on"} className="accent-ink size-5 shrink-0" />
          They signed the designer agreement
        </label>
        <SubmitButton variant="solid" className="sm:justify-self-end" icon={<Plus size={18} weight="bold" aria-hidden="true" />}>
          Add designer
        </SubmitButton>
      </Card>
    </form>
  );
}
