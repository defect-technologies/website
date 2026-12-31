import { markThreadRead } from "@/server/mail/threads";
import type { PipelineRow } from "@/server/pipeline";
import { contextFor, Details, Emails, Events, Losses, SpotChecks, Switches, Warnings, Write } from "./BusinessParts";
import NextStep from "./NextStep";

/**
 * One business, opened inside a list: what it waits for and the button that moves it on, what happened lately, a box to
 * write a note or an email, and its details. `emailsOpen` shows the emails without a tap, for a business opened from
 * Inbox. The business's own page (/admin/business) is made of the same parts.
 */
export default async function BusinessPanel({ row, emailsOpen = false }: { row: PipelineRow; emailsOpen?: boolean }) {
  const { business } = row;
  const context = await contextFor(row);
  const { detail } = context;
  if (emailsOpen) await markThreadRead(business.id);

  return (
    <div className="flex flex-col gap-5">
      <Warnings business={business} detail={detail} />
      <NextStep context={context} />
      <Losses business={business} />
      <SpotChecks detail={detail} />
      <Emails business={business} detail={detail} open={emailsOpen} />
      <Events detail={detail} />
      <Write row={row} detail={detail} />
      <Switches business={business} />
      <Details business={business} detail={detail} />
    </div>
  );
}
