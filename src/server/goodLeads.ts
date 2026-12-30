import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { SHARED_WEBSITE_HOSTS } from "@/lib/ownedDomain";
import { prospects } from "./db/schema";
import { SHARED_MAIL_DOMAINS } from "./leads/contactKeys";

/** The lead finder's mark for a business that needs a redesign and shows an email. */
export const EMAIL_READY = "email-ready";

const sharedDomains = sql.join(
  [...SHARED_MAIL_DOMAINS, ...SHARED_WEBSITE_HOSTS].map((domain) => sql`${domain}`),
  sql`, `,
);

/** The names are written out because Drizzle drops table names inside a selected field. */
const leadOptedOut = sql`exists (select 1 from businesses where businesses.id = prospects.business_id and businesses.stage = 'opted_out')`;

/** `isBlocked` for a query over prospects: a saved opt-out key is an address, a domain nobody shares, or a Google place. */
const contactBlocked = sql`exists (
  select 1 from do_not_contact
  where do_not_contact.domain in (lower(prospects.email), split_part(lower(prospects.email), '@', 2), prospects.domain, 'place:' || prospects.place_id)
    and do_not_contact.domain not in (${sharedDomains})
    and (do_not_contact.domain like '%@%' or do_not_contact.domain not like '%.rr.com')
)`;

/** A prospect worth emailing: it needs a redesign, has a name, a website and an email, and did not opt out. */
export const isGoodLead = and(
  eq(prospects.leadType, EMAIL_READY),
  ne(prospects.email, ""),
  ne(prospects.website, ""),
  ne(prospects.businessName, ""),
  sql`not ${leadOptedOut}`,
  sql`not ${contactBlocked}`,
);
