import "server-only";
import { sql } from "drizzle-orm";
import { isTest } from "@/lib/testBusiness";
import type { Business } from "../db/schema";

/**
 * Whether we have a way to write to a business: an address that has not bounced, a client's own address, or an owner who
 * wrote to us. Nothing is designed or built for one that we can't write to, except for a test, which nobody writes to.
 */
export const isReachable = (lead: Pick<Business, "email" | "bouncedEmail" | "ownerEmail" | "repliedAt" | "paidAt" | "source">) =>
  isTest(lead) || Boolean(lead.ownerEmail || lead.repliedAt || lead.paidAt) || (Boolean(lead.email) && lead.email.toLowerCase() !== lead.bouncedEmail);

/** isReachable, for a query over businesses. The names are written out so they keep their table inside any query. */
export const reachable = sql`(businesses.source = 'test' or businesses.owner_email <> '' or businesses.replied_at is not null or businesses.paid_at is not null
  or (businesses.email <> '' and lower(businesses.email) <> businesses.bounced_email))`;

/** A queued design or build that waits until its business has an address. Adding one lets the runner take it. */
export const jobWaitsForAddress = sql`(preview_jobs.status = 'queued' and preview_jobs.kind = 'preview'
  and exists (select 1 from businesses where businesses.id = preview_jobs.business_id and not ${reachable}))`;
