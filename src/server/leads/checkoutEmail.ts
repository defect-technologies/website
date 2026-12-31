import "server-only";
import type { Business } from "../db/schema";

type Lead = Pick<Business, "email" | "ownerEmail" | "firstSentAt" | "repliedAt" | "paidAt" | "source">;

/** Whether the lead's address is one we wrote to or its owner gave us. Until then it may be a stranger's, read off their old website. */
const addressIsTheirs = (lead: Lead) => Boolean(lead.firstSentAt || lead.repliedAt || lead.paidAt) || lead.source === "request";

/** The email filled in at the checkout, which becomes the client's sign-in: the owner's, else the one we emailed, else none. */
export function checkoutEmail(lead: Lead): string {
  // A returning client's account keeps its address, and the page is open to anyone with the link, so it isn't filled in.
  if (lead.ownerEmail && !lead.paidAt) return lead.ownerEmail;
  return addressIsTheirs(lead) ? lead.email : "";
}
