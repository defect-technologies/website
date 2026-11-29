import { THEIR_TURN } from "@/lib/designerWork";
import { FOUNDERS } from "@/lib/founders";
import { formatCents } from "@/lib/settleUp";
import type { Designer } from "@/server/db/schema";
import { ledgerOf } from "@/server/designers/pay";
import { allDesigners } from "@/server/designers/people";
import { designerBusinesses } from "@/server/designers/work";
import { AddDesignerForm } from "../designers/DesignerForms";
import Fold from "../Fold";
import DesignerDetail from "./DesignerDetail";
import FounderDetail from "./FounderDetail";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

async function designerWork(designer: Designer) {
  const businesses = await designerBusinesses(designer.id);
  return { designer, businesses, ledger: await ledgerOf(designer.id, businesses) };
}

type Work = Awaited<ReturnType<typeof designerWork>>;

/** A person's line: their name, and for a designer what they did and what they are owed. */
function Title({ name, facts }: { name: string; facts: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-ink truncate font-medium">{name}</span>
      <span className="text-ink-faint truncate text-sm font-normal">{facts}</span>
    </span>
  );
}

function designerFacts({ designer, businesses, ledger }: Work): string {
  const waiting = businesses.filter((business) => THEIR_TURN.includes(business.status)).length;
  const facts = [plural(businesses.length, "design", "designs"), plural(ledger.earned.length, "sign-up", "sign-ups"), `${formatCents(Math.max(ledger.owedCents, 0))} owed`];
  if (waiting > 0) facts.push(`${waiting} wait on them`);
  return `${designer.deactivatedAt ? "Deactivated. " : ""}${facts.join(", ")}`;
}

/**
 * The founders and the student designers. A person opens in place: a founder shows their taste lessons and notes, a
 * designer their work, what they are owed and the button that lets them in or out.
 */
export default async function Team({ signedIn }: { signedIn: string }) {
  const work = await Promise.all((await allDesigners()).map(designerWork));
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="divide-ink/8 divide-y">
        {FOUNDERS.map((founder) => (
          <Fold key={founder.email} title={<Title name={founder.name} facts="Founder" />}>
            <FounderDetail founder={founder} own={founder.email === signedIn} />
          </Fold>
        ))}
        {work.map((entry) => (
          <Fold key={entry.designer.id} title={<Title name={entry.designer.name} facts={designerFacts(entry)} />}>
            <DesignerDetail {...entry} />
          </Fold>
        ))}
      </div>
      <section aria-labelledby="add-designer" className="flex flex-col gap-3">
        <h2 id="add-designer" className="text-lg font-semibold">
          Add a designer
        </h2>
        <p className="text-ink-soft max-w-prose text-sm text-pretty">A designer signs in with Google, takes waiting designs, chooses one and reviews the build. They earn one month of the fee for each design that a business signs up for.</p>
        <AddDesignerForm />
      </section>
    </div>
  );
}
