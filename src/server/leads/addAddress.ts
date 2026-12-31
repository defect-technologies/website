import "server-only";
import { z } from "zod";
import { record } from "../activity";
import type { Business } from "../db/schema";
import { EMAILED_FOR_ANOTHER, emailedAddresses, emailedForAnother } from "../outreach/emailed";
import { blockedContacts, updateBusiness } from "./businesses";
import { isBlocked } from "./contactKeys";

const Address = z.string().trim().toLowerCase().pipe(z.email());

/** Why we could not write to this business at this address, or null when we could. */
async function addressProblem(business: Business, email: string): Promise<string | null> {
  if (email === business.bouncedEmail) return "That address bounced. Add a different one.";
  const [blocked, emailed] = await Promise.all([blockedContacts(), emailedAddresses()]);
  if (isBlocked(blocked, { ...business, email })) return "This business opted out, so it can't be emailed.";
  return emailedForAnother(email, business, emailed) ? `This address ${EMAILED_FOR_ANOTHER}` : null;
}

/** Saves the address someone found for a business, which lets its designs start. Returns what is wrong with it, or null. */
export async function addAddress(business: Business, typed: string, by: string): Promise<string | null> {
  const parsed = Address.safeParse(typed);
  if (!parsed.success) return "Enter a full email address, such as hello@example.com.";
  const problem = await addressProblem(business, parsed.data);
  if (problem) return problem;
  await updateBusiness(business.id, { email: parsed.data });
  await record(by, "added an email address", { businessId: business.id, detail: parsed.data });
  return null;
}
