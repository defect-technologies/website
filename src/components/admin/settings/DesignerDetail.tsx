import { ArrowCounterClockwise, CheckCircle, Prohibit } from "@phosphor-icons/react/dist/ssr";
import { setDesignerActiveAction, settleDesignerAction } from "@/app/admin/(panel)/setup/designers/actions";
import { BuildVerdictList, DecisionList } from "@/components/admin/designers/Oversight";
import { BalanceCard, PaymentList } from "@/components/admin/designers/PayParts";
import WorkList from "@/components/admin/designers/WorkList";
import SubmitButton from "@/components/admin/SubmitButton";
import { businessPath } from "@/lib/adminPaths";
import { founderName } from "@/lib/founders";
import type { Designer } from "@/server/db/schema";
import { buildVerdictsBy, designDecisionsBy } from "@/server/designers/oversight";
import type { ledgerOf } from "@/server/designers/pay";
import type { DesignerBusiness } from "@/server/designers/work";

type Props = { designer: Designer; businesses: DesignerBusiness[]; ledger: Awaited<ReturnType<typeof ledgerOf>> };

function ActiveSwitch({ designer }: { designer: Designer }) {
  const active = !designer.deactivatedAt;
  return (
    <form action={setDesignerActiveAction}>
      <input type="hidden" name="id" value={designer.id} />
      <input type="hidden" name="active" value={String(!active)} />
      <SubmitButton size="sm" variant="soft" icon={active ? <Prohibit size={16} aria-hidden="true" /> : <ArrowCounterClockwise size={16} aria-hidden="true" />}>
        {active ? "Deactivate" : "Let back in"}
      </SubmitButton>
    </form>
  );
}

/** A designer in Team: what we owe them, their designs, the decisions and reviews they made, and what was paid. */
export default async function DesignerDetail({ designer, businesses, ledger }: Props) {
  const [decisions, verdicts] = await Promise.all([designDecisionsBy(designer.email), buildVerdictsBy(designer.email)]);
  return (
    <>
      <BalanceCard title={`Owed to ${designer.name}`} owedCents={ledger.owedCents}>
        <form action={settleDesignerAction}>
          <input type="hidden" name="id" value={designer.id} />
          <SubmitButton variant="solid" icon={<CheckCircle size={18} weight="bold" aria-hidden="true" />}>
            Mark sent by Zelle
          </SubmitButton>
        </form>
      </BalanceCard>
      {businesses.length > 0 && <WorkList businesses={businesses} hrefFor={(business) => businessPath(business.id)} settled={ledger.settled} />}
      <DecisionList decisions={decisions} />
      <BuildVerdictList verdicts={verdicts} />
      <PaymentList payments={ledger.payments} recorderName={founderName} />
      <ActiveSwitch designer={designer} />
    </>
  );
}
