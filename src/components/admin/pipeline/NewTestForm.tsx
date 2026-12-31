"use client";

import { Flask } from "@phosphor-icons/react";
import { createTestBusinessAction, type NewTest } from "@/app/admin/(panel)/pipeline/actions";
import { useFormAction } from "@/hooks/useFormAction";
import { NOTHING_SAVED } from "@/lib/failures";
import SubmitButton from "../SubmitButton";
import { TextAreaField, TextField } from "../fields";
import { Card, Notice } from "../ui";

const EMPTY: NewTest = { errors: {}, values: { name: "", website: "", note: "" } };

export default function NewTestForm() {
  const [{ errors, failed, values }, action] = useFormAction(createTestBusinessAction, EMPTY, (previous, typed) => ({ errors: {}, failed: NOTHING_SAVED, values: { ...previous.values, ...typed } }));
  return (
    <form action={action} className="flex flex-col gap-6">
      {failed && <Notice tone="bad">{failed}</Notice>}
      <Card className="flex flex-col gap-5 p-6">
        <TextField label="Business name" name="name" required maxLength={80} defaultValue={values.name} error={errors.name} autoComplete="off" />
        <TextField
          label="Website (optional)"
          name="website"
          inputMode="url"
          defaultValue={values.website}
          error={errors.website}
          hint="The builder reads this site and redesigns it. Without one, it works from the name and your note."
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />
        <TextAreaField label="Note for the builder (optional)" name="note" maxLength={2000} defaultValue={values.note} error={errors.note} />
      </Card>
      <SubmitButton variant="solid" className="w-fit" icon={<Flask size={18} aria-hidden="true" />}>
        Create and build
      </SubmitButton>
    </form>
  );
}
