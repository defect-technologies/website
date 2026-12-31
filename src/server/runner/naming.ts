import "server-only";
import { z } from "zod";
import { nameProblem } from "@/lib/businessName";
import { record } from "../activity";
import type { Business } from "../db/schema";
import { updateBusiness } from "../leads/businesses";

/**
 * The business's name as the build read it from its own site (lead/raw.json), which the runner reports with its boards
 * and its finished builds. The lead finder's first guess is often a page title, a city or a domain: the Designs page
 * listed "Los Angeles, CA", "SECRETTATTOOART.COM" and "MySite" for Life Art Creations Tattoo, Secret Tattoo Art and
 * Styling Studio (Nov 15, 2026).
 */
export const BuildName = z.string().trim().min(1).max(120).optional();

const RUNNER = "runner";

/**
 * The name a founder or the owner vouched for, or "" when nobody has. The runner builds under it, and nothing read off
 * a website replaces it.
 */
export const nameFromPerson = (lead: Pick<Business, "businessName" | "nameConfirmedBy">) => (lead.nameConfirmedBy && lead.nameConfirmedBy !== RUNNER ? lead.businessName : "");

/**
 * The lead under the name its build uses, renamed when that differs from what the lead finder guessed, and confirmed as
 * the business's name. A name a person vouched for stays: "Drs Hoja", split from drshoja.com, would have replaced the
 * "Southgate Veterinary Hospital" a founder wrote while the build ran (Dec 30, 2026). A build that read no name reports
 * a placeholder (its slug, a place), which is neither.
 */
export async function withBuildName(lead: Business, name: string | undefined): Promise<Business> {
  if (!name || nameFromPerson(lead) || nameProblem(name, lead)) return lead;
  if (name === lead.businessName && lead.nameConfirmedBy) return lead;
  await updateBusiness(lead.id, { businessName: name, nameConfirmedBy: RUNNER });
  if (name !== lead.businessName) await record("bot:runner", "renamed the lead from its build", { businessId: lead.id, detail: `${lead.businessName} → ${name}` });
  return { ...lead, businessName: name, nameConfirmedBy: RUNNER };
}
