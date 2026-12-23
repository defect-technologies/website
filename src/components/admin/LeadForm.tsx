"use client";

import { ArrowsClockwise, CaretRight, FloppyDisk } from "@phosphor-icons/react";
import { useFormAction, type Typed } from "@/hooks/useFormAction";
import { NOTHING_SAVED } from "@/lib/failures";
import { changePriceAndRebuildAction, saveLeadAction, type FormResult } from "@/app/admin/(panel)/sites/actions";
import { PRICE_ARMS, STAGE_LABEL, STAGES } from "@/lib/stages";
import type { Business } from "@/server/db/schema";
import { SelectField, TextAreaField, TextField } from "./fields";
import SubmitButton from "./SubmitButton";
import Switch from "./Switch";
import { Notice } from "./ui";

/** The price is set before the first build. Once a preview shows it, it changes only with a rebuild (PriceRebuild). */
function PriceField({ business }: { business: Business }) {
  const arm = business.priceArm ? String(business.priceArm) : "";
  const locked = Boolean(business.previewUrl || business.paidAt);
  return (
    <>
      {locked && <input type="hidden" name="priceArm" value={arm} />}
      <SelectField label="Price" name={locked ? undefined : "priceArm"} defaultValue={arm} disabled={locked} hint={locked ? "The preview shows this price." : undefined}>
        <option value="">Set at the first build</option>
        <option value="59">$59 a month</option>
        <option value="79">$79 a month</option>
      </SelectField>
    </>
  );
}

/** Builds the preview again at the other price, for a lead whose owner hasn't been emailed or paid. */
function PriceRebuild({ business }: { business: Business }) {
  if (!business.previewUrl || !business.priceArm || business.paidAt || business.firstSentAt) return null;
  const other = PRICE_ARMS.find((arm) => arm !== business.priceArm);
  return (
    <form action={changePriceAndRebuildAction}>
      <input type="hidden" name="id" value={business.id} />
      <input type="hidden" name="priceArm" value={other} />
      <SubmitButton variant="soft" size="sm" icon={<ArrowsClockwise size={16} aria-hidden="true" />}>
        Rebuild at ${other} a month
      </SubmitButton>
    </form>
  );
}

export default function LeadForm({ business }: { business: Business }) {
  const [state, action] = useFormAction<FormResult & { typed?: Typed }>(saveLeadAction.bind(null, business.id), { ok: false, message: "" }, (_previous, typed) => ({ ok: false, message: NOTHING_SAVED, typed }));
  // A save that did not get through keeps what was typed: React puts every field back to its default.
  const shown = { ...business, ...(state.typed as Partial<Business>) };
  return (
    <>
      <form action={action} className="flex flex-col gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Outreach</legend>
          <div className="flex flex-col gap-1">
            <TextField label="Business name" name="businessName" defaultValue={shown.businessName} required />
            {!business.nameConfirmedBy && <Switch name="confirmName" label="This is the business's real name" />}
          </div>
          <TextField label="Owner's first name" name="ownerFirstName" defaultValue={shown.ownerFirstName} placeholder="Hi there" />
          <TextField label="Email" name="email" type="email" defaultValue={shown.email} />
          <PriceField business={business} />
          <SelectField label="Stage" name="stage" defaultValue={business.stage}>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABEL[stage]}
              </option>
            ))}
          </SelectField>
          <TextField label="Preview link" name="previewUrl" type="url" defaultValue={shown.previewUrl} />
          {business.source === "request" ? (
            <input type="hidden" name="emailProblem" value={business.emailProblem} />
          ) : (
            <div className="sm:col-span-2">
              <TextField
                label="Problem line"
                name="emailProblem"
                defaultValue={shown.emailProblem}
                placeholder={business.problemSummary}
              />
            </div>
          )}
        </fieldset>
        <details open={Boolean(business.paidAt)} className="group/paid">
          <summary className="text-ink-soft hover:text-ink flex w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <CaretRight size={14} weight="bold" className="transition-transform duration-150 group-open/paid:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
            After they pay
          </summary>
          <fieldset className="mt-3 grid gap-4 sm:grid-cols-2">
            <legend className="sr-only">After they pay</legend>
            <TextField label="Owner email for change requests" name="ownerEmail" type="email" defaultValue={shown.ownerEmail} />
            <TextField label="Live site" name="siteUrl" type="url" defaultValue={shown.siteUrl} />
            <TextField label="Vercel project ID" name="vercelProjectId" defaultValue={shown.vercelProjectId} className="font-mono" />
          </fieldset>
        </details>
        <TextAreaField label="Notes" name="note" defaultValue={shown.note} rows={4} />
        {state.message && <Notice tone={state.ok ? "good" : "bad"}>{state.message}</Notice>}
        <div>
          <SubmitButton variant="solid" icon={<FloppyDisk size={18} aria-hidden="true" />}>
            Save details
          </SubmitButton>
        </div>
      </form>
      <PriceRebuild business={business} />
    </>
  );
}
