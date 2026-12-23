import { ArrowCounterClockwise, CheckCircle, Prohibit } from "@phosphor-icons/react/dist/ssr";
import { setDesignerActiveAction, settleDesignerAction, undoDesignerPaymentAction } from "@/app/admin/(panel)/setup/designers/actions";
import { BuildVerdictList, DecisionList } from "@/components/admin/designers/Oversight";
import { BalanceCard, PaymentList } from "@/components/admin/designers/PayParts";
import WorkList from "@/components/admin/designers/WorkList";
import { ConfirmForm } from "@/components/admin/ConfirmSubmit";
import SubmitButton from "@/components/admin/SubmitButton";
import { businessPath } from "@/lib/adminPaths";
import { founderName } from "@/lib/founders";
import { formatCents } from "@/lib/settleUp";
import type { Designer } from "@/server/db/schema";
import { buildVerdictsBy, designDecisionsBy } from "@/server/designers/oversight";
import type { ledgerOf } from "@/server/designers/pay";
import type { DesignerBusiness } from "@/server/designers/work";

type Props = { designer: Designer; businesses: DesignerBusiness[]; ledger: Awaited<ReturnType<typeof ledgerOf>> };

function ActiveSwitch({ designer }: { designer: Designer }) {
  if (designer.deactivatedAt) {
    return (
      <form action={setDesignerActiveAction}>
        <input type="hidden" name="id" value={designer.id} />
        <input type="hidden" name="active" value="true" />
        <SubmitButton size="sm" variant="soft" icon={<ArrowCounterClockwise size={16} aria-hidden="true" />}>
          Let back in
        </SubmitButton>
      </form>
    );
  }
  return (
    <div className="flex flex-col items-start">
      <ConfirmForm
        action={setDesignerActiveAction}
        fields={{ id: designer.id, active: "false" }}
        trigger="Deactivate"
        question={`Deactivate ${designer.name}? They are signed out. Designs with no choice yet go back to the pool. Sites they had started are yours to review.`}
        confirmLabel="Deactivate"
        variant="danger"
        triggerVariant="soft"
        size="sm"
        icon={<Prohibit size={16} aria-hidden="true" />}
      />
    </div>
  );
}

/** A designer in Team: what we owe them, their designs, the decisions and reviews they made, and what was paid. */
export default async function DesignerDetail({ designer, businesses, ledger }: Props) {
  const [decisions, verdicts] = await Promise.all([designDecisionsBy(designer.email), buildVerdictsBy(designer.email)]);
  return (
    <>
      <BalanceCard title={`Owed to ${designer.name}`} owedCents={ledger.owedCents}>
        <div className="flex flex-col items-start gap-2 sm:w-80">
          <ConfirmForm
            key={ledger.owedCents}
            action={settleDesignerAction}
            fields={{ id: designer.id, cents: String(ledger.owedCents) }}
            trigger="Mark sent by Zelle"
            question={`Record that you sent ${designer.name} ${formatCents(ledger.owedCents)} by Zelle today?`}
            confirmLabel="Record it"
            icon={<CheckCircle size={18} weight="bold" aria-hidden="true" />}
          />
        </div>
      </BalanceCard>
      {businesses.length > 0 && <WorkList businesses={businesses} hrefFor={(business) => businessPath(business.id)} settled={ledger.settled} />}
      <DecisionList decisions={decisions} />
      <BuildVerdictList verdicts={verdicts} />
      <PaymentList payments={ledger.payments} recorderName={founderName} undo={{ action: undoDesignerPaymentAction, payee: designer.name }} />
      <ActiveSwitch designer={designer} />
    </>
  );
}
