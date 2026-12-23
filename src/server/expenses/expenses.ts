import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import { FOUNDER_EMAILS } from "@/lib/founders";
import { monthlyBalances } from "@/lib/settleUp";
import { db } from "../db/client";
import { expenses, settlements, type Expense } from "../db/schema";
import { addAllDueRows } from "./recurring";

export async function allExpenses() {
  return (await db()).select().from(expenses).orderBy(desc(expenses.spentOn), desc(expenses.createdAt));
}

export async function addExpense(input: { spentOn: string; item: string; amountCents: number; paidBy: string; createdBy: string }) {
  const [row] = await (await db()).insert(expenses).values(input).returning();
  return row;
}

type ExpenseChange = Partial<Pick<Expense, "spentOn" | "item" | "amountCents" | "paidBy">>;

export async function updateExpense(id: string, change: ExpenseChange) {
  const [row] = await (await db()).update(expenses).set(change).where(eq(expenses.id, id)).returning();
  return row ?? null;
}

export async function deleteExpense(id: string) {
  const [row] = await (await db()).delete(expenses).where(eq(expenses.id, id)).returning();
  return row ?? null;
}

async function allSettlements() {
  return (await db()).select().from(settlements).orderBy(asc(settlements.sentAt));
}

type SettlementRow = typeof settlements.$inferSelect;

function balancesOf(expenseRows: Expense[], settlementRows: SettlementRow[]) {
  const sent = settlementRows.map((row) => ({ id: row.id, month: row.month, from: row.fromFounder, to: row.toFounder, amountCents: row.amountCents }));
  return monthlyBalances([FOUNDER_EMAILS[0], FOUNDER_EMAILS[1]], expenseRows, sent);
}

/** Every expense by month, with repeating expenses brought up to date first. */
export async function balances() {
  const recurring = await addAllDueRows();
  const [expenseRows, settlementRows] = await Promise.all([allExpenses(), allSettlements()]);
  return { expenses: expenseRows, recurring, months: balancesOf(expenseRows, settlementRows) };
}

/**
 * Records the Zelle that evens out a month. Returns null when nothing is owed, or the amount is no longer the one shown.
 * The amount is worked out again inside a transaction that holds a lock for the month, so a second press
 * waits, finds the month even, and records nothing.
 */
export async function settleMonth(month: string, recordedBy: string, shownCents: number) {
  await addAllDueRows();
  return (await db()).transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${`settle-month:${month}`}))`);
    const expenseRows = await transaction.select().from(expenses).orderBy(desc(expenses.spentOn), desc(expenses.createdAt));
    const settlementRows = await transaction.select().from(settlements).orderBy(asc(settlements.sentAt));
    const owed = balancesOf(expenseRows, settlementRows).find((balance) => balance.month === month)?.owed;
    if (!owed || owed.amountCents !== shownCents) return null;
    const [row] = await transaction
      .insert(settlements)
      .values({ month, fromFounder: owed.from, toFounder: owed.to, amountCents: owed.amountCents, recordedBy })
      .returning();
    return row;
  });
}

export async function undoSettlement(id: string) {
  const [row] = await (await db()).delete(settlements).where(eq(settlements.id, id)).returning();
  return row ?? null;
}
