import "server-only";
import { businessPath } from "@/lib/adminPaths";
import { STEP_LABEL } from "@/lib/ladder";
import type { InboundRequest } from "./db/schema";
import { openFromPeople } from "./inbound/requests";
import { pipeline, type PipelineRow } from "./pipeline";

/** Something the search found: `label` says where it is, and `href` opens it. */
export type SearchHit = { id: string; name: string; where: string; label: string; href: string };

const RESULTS = 8;

const contains = (query: string) => (values: string[]) => values.some((value) => value.toLowerCase().includes(query));

const searchedBusiness = ({ business }: PipelineRow) => [business.businessName, business.website, business.email, business.slug, business.ownerEmail, business.siteUrl];

const searchedRequest = (request: InboundRequest) => [request.name, request.businessName, request.email, request.website, request.subject];

const businessHit = ({ business, place }: PipelineRow): SearchHit => ({
  id: business.id,
  name: business.businessName,
  where: (business.siteUrl || business.website || business.email).replace(/^https?:\/\//, "").replace(/\/$/, ""),
  label: STEP_LABEL[place.step],
  href: businessPath(business.id),
});

const requestHit = (request: InboundRequest): SearchHit => ({
  id: request.id,
  name: request.businessName || request.name || request.email,
  where: request.email,
  label: "Inbox",
  href: `/admin/inbox?r=${request.id}`,
});

/**
 * Businesses whose name, website, email, slug or owner email contains the text, the ones changed last first, then open
 * mail in Inbox from someone whose name, email, website or subject does.
 */
export async function searchSites(text: string): Promise<SearchHit[]> {
  const query = text.trim().slice(0, 100).toLowerCase();
  if (query.length < 2) return [];
  const matches = contains(query);
  const [{ rows }, open] = await Promise.all([pipeline(), openFromPeople(["request", "founder", "unsorted", "bot"])]);
  const businesses = rows.filter((row) => matches(searchedBusiness(row))).map(businessHit);
  const requests = open.filter((request) => matches(searchedRequest(request))).map(requestHit);
  return [...businesses, ...requests].slice(0, RESULTS);
}
