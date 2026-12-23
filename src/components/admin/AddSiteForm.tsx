"use client";

import { Plus } from "@phosphor-icons/react";
import { useFormAction } from "@/hooks/useFormAction";
import { NOTHING_SAVED } from "@/lib/failures";
import { addSiteAction, type AddSiteResult } from "@/app/admin/(panel)/sites/live/actions";
import SubmitButton from "./SubmitButton";
import { SelectField, TextField } from "./fields";
import { Card, Notice } from "./ui";

export type ClientOption = { id: string; name: string };

const EMPTY: AddSiteResult = { problems: [], values: { slug: "", ownerEmail: "", url: "", businessId: "" } };

function Problems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  if (problems.length === 1) return <Notice tone="bad">{problems[0]}</Notice>;
  return (
    <Notice tone="bad">
      <p>Fix these, then add the site again:</p>
      <ul className="mt-1 list-disc pl-5">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </Notice>
  );
}

export default function AddSiteForm({ clients }: { clients: ClientOption[] }) {
  const [state, action] = useFormAction(addSiteAction, EMPTY, (previous, typed) => ({ problems: [NOTHING_SAVED], values: { ...previous.values, ...typed } }));
  const { values } = state;
  return (
    <form action={action} className="flex flex-col gap-6">
      <Problems problems={state.problems} />
      <Card className="grid gap-5 p-6 sm:grid-cols-2">
        <TextField
          label="Slug"
          name="slug"
          required
          defaultValue={values.slug}
          placeholder="sunrise-florist"
          autoCapitalize="none"
          spellCheck={false}
        />
        <TextField label="Owner's email" name="ownerEmail" type="email" required defaultValue={values.ownerEmail} autoComplete="off" />
        <TextField label="Site's address" name="url" type="url" required defaultValue={values.url} placeholder="https://sunriseflorist.com" />
        {clients.length > 0 && (
          <SelectField label="Client" name="businessId" defaultValue={values.businessId}>
            <option value="">Not linked</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </SelectField>
        )}
      </Card>
      <SubmitButton variant="solid" className="w-fit" icon={<Plus size={18} weight="bold" aria-hidden="true" />}>
        Add site
      </SubmitButton>
    </form>
  );
}
