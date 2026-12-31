import "server-only";
import { sql, type AnyColumn } from "drizzle-orm";
import { isTest } from "@/lib/testBusiness";
import { businesses, type Business } from "../db/schema";

/** Leaves test businesses out of a query over businesses. The name is written out so it keeps its table inside any query. */
export const notTest = sql`businesses.source <> 'test'`;

export const TEST_MAIL_REFUSAL = "This is a test business, so nothing is ever emailed for it.";

/** Leaves out the rows of test businesses, for a query over another table. */
export const notForATest = (businessId: AnyColumn) => sql`${businessId} not in (select test.id from ${businesses} test where test.source = 'test')`;

/** Called right before an email for a business goes out, whatever led to it. */
export function refuseTestMail(business: Pick<Business, "source">): void {
  if (isTest(business)) throw new Error(TEST_MAIL_REFUSAL);
}
