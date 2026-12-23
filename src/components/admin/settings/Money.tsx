import { CheckCircle, DownloadSimple } from "@phosphor-icons/react/dist/ssr";
import { undoSettlementAction } from "@/app/admin/(panel)/money/actions";
import { buttonClasses } from "@/components/Button";
import { FOUNDERS, founderName } from "@/lib/founders";
import { formatCents, monthName, monthOf, todayInPacific, type MonthBalance } from "@/lib/settleUp";
import type { Expense, ExpenseFrequency } from "@/server/db/schema";
import { stripeSummary } from "@/server/integrations/stripe";
import { expenseBalances } from "@/server/today";
import AddExpenseForm from "../AddExpenseForm";
import { UndoPayment } from "../designers/PayParts";
import { MonthSheet, RecurringSheet } from "../ExpenseSheets";
import Fold from "../Fold";
import ClientsSummary from "../overview/ClientsSummary";
import SettleCard from "../SettleCard";

function MonthStatus({ balance }: { balance: MonthBalance }) {
  if (balance.owed) {
    return (
      <span className="text-ink-soft text-sm">
        {founderName(balance.owed.from)} owes {founderName(balance.owed.to)} {formatCents(balance.owed.amountCents)}
      </span>
    );
  }
  return (
    <span className="text-good inline-flex items-center gap-1.5 text-sm font-medium">
      <CheckCircle size={16} weight="fill" aria-hidden="true" />
      {balance.sent.length > 0 ? "Settled" : "Even"}
    </span>
  );
}

/** The Zelles already recorded for a month, each of which can be taken back. */
function SentList({ balance }: { balance: MonthBalance }) {
  if (balance.sent.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {balance.sent.map((transfer) => {
        const line = `${founderName(transfer.from)} sent ${founderName(transfer.to)} ${formatCents(transfer.amountCents)}`;
        return (
          <li key={transfer.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <span className="tabular-nums">{line}</span>
            <UndoPayment id={transfer.id} action={undoSettlementAction} question={`Remove the record that ${line} for ${monthName(balance.month)}? It is owed again.`} />
          </li>
        );
      })}
    </ul>
  );
}

const monthTitle = (balance: MonthBalance) => `${monthName(balance.month)}, ${formatCents(balance.totalCents)}`;

type Sheets = { frequencies: Map<string, ExpenseFrequency>; today: string };

function Month({ balance, expenses, frequencies, today }: Sheets & { balance: MonthBalance; expenses: Expense[] }) {
  return (
    <>
      <MonthStatus balance={balance} />
      <SentList balance={balance} />
      {expenses.length > 0 && <MonthSheet expenses={expenses} frequencies={frequencies} today={today} />}
    </>
  );
}

/**
 * What the business earns and spends: who owes whom, the income, a form to add an expense, this month's expenses, and
 * the charges that repeat and the older months, each opening in place.
 */
export default async function Money({ signedIn }: { signedIn: string }) {
  const [{ expenses, recurring, months }, revenue] = await Promise.all([expenseBalances(), stripeSummary()]);
  const frequencies = new Map(recurring.map((row) => [row.id, row.frequency]));
  const today = todayInPacific();
  const thisMonth = monthOf(today);
  const running = recurring.filter((row) => !row.stoppedOn);
  const inMonth = (balance: MonthBalance) => expenses.filter((expense) => monthOf(expense.spentOn) === balance.month);
  const [current, ...older] = months;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {months
        .filter((balance) => balance.owed)
        .map((balance) => (
          <SettleCard key={balance.month} balance={balance} isDue={balance.month < thisMonth} />
        ))}
      <ClientsSummary money={revenue} />
      <AddExpenseForm founders={[...FOUNDERS]} signedIn={signedIn} today={today} />
      {current && (
        <section aria-labelledby="money-this-month" className="flex flex-col gap-3">
          <h2 id="money-this-month" className="text-lg font-semibold tabular-nums">
            {monthTitle(current)}
          </h2>
          <Month balance={current} expenses={inMonth(current)} frequencies={frequencies} today={today} />
        </section>
      )}
      <div className="divide-ink/8 divide-y">
        {running.length > 0 && (
          <Fold title={running.length === 1 ? "1 charge that repeats" : `${running.length} charges that repeat`}>
            <RecurringSheet recurring={running} today={today} />
          </Fold>
        )}
        {older.map((balance) => (
          <Fold key={balance.month} title={<span className="tabular-nums">{monthTitle(balance)}</span>}>
            <Month balance={balance} expenses={inMonth(balance)} frequencies={frequencies} today={today} />
          </Fold>
        ))}
      </div>
      {expenses.length > 0 && (
        // A file to download, not a page: the rule takes the admin's not-found catch-all for one.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/admin/money/export" className={buttonClasses("soft", "sm", "w-fit")}>
          <DownloadSimple size={16} aria-hidden="true" />
          Download CSV
        </a>
      )}
    </div>
  );
}
