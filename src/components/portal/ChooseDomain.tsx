import { chooseDomainAction } from "@/app/portal/actions";
import SubmitButton from "@/components/admin/SubmitButton";
import { TextField } from "@/components/admin/fields";
import type { DomainChoice } from "@/lib/ownDomain";

const PROBLEMS: Record<Exclude<DomainChoice, "saved">, string> = {
  invalid: "That doesn't look like a domain you can own. Type it like yourbusiness.com.",
  ours: "That's our domain. Type one that you own.",
  taken: "Another of our clients uses that domain. If it's yours, email hello@defect.tech.",
  busy: "We're still working on your website. Try again in a few minutes.",
  "by-hand": "We have to change this one for you. Email hello@defect.tech and tell us which domain you want.",
  "no-plan": "You need a plan before you can change the domain. You can start one in Billing.",
};

/** Lets the owner put their website on another domain than the one we found on their old website. */
export default function ChooseDomain({ slug, domain, choice }: { slug: string; domain: string | null; choice: DomainChoice | null }) {
  const problem = choice && choice !== "saved" ? PROBLEMS[choice] : undefined;
  return (
    <details open={Boolean(problem)}>
      <summary className="text-ink-soft hover:text-ink w-fit cursor-pointer text-sm">{domain ? "Use a different domain" : "Use a domain you own"}</summary>
      <form action={chooseDomainAction} className="mt-4 flex max-w-md flex-col items-start gap-4">
        <input type="hidden" name="site" value={slug} />
        <TextField label="Your domain" name="domain" error={problem} required maxLength={253} autoCapitalize="none" autoComplete="off" spellCheck={false} inputMode="url" placeholder="yourbusiness.com" />
        <SubmitButton variant="soft">Use this domain</SubmitButton>
      </form>
    </details>
  );
}
