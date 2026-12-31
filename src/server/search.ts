import "server-only";
import { businessPath } from "@/lib/adminPaths";
import { causeSpec, STEP_LABEL, type Holder, type Step } from "@/lib/ladder";
import { payOf } from "@/lib/pay";
import { standingWords } from "@/lib/standing";
import type { InboundRequest } from "./db/schema";
import { openFromPeople } from "./inbound/requests";
import { pipeline, type PipelineRow } from "./pipeline";
import { standingNow } from "./pipelineHealth";

/**
 * Something the search found, with enough to know how it stands without opening it. `label` says where it is, `words`
 * why it is there, `mover` whose move it is, and `pays` what a client pays. `matched` is the address that the search
 * met, when the name isn't what matched. Mail in Inbox has no step.
 */
export type SearchHit = { id: string; name: string; label: string; step: Step | null; words: string; mover: Holder | "stuck" | "inbox"; pays: string; matched: string; href: string };

const RESULTS = 8;

const contains = (query: string) => (values: string[]) => values.some((value) => value.toLowerCase().includes(query));

const searchedBusiness = ({ business }: PipelineRow) => [business.businessName, business.website, business.email, business.slug, business.ownerEmail, business.siteUrl];

const searchedRequest = (request: InboundRequest) => [request.name, request.businessName, request.email, request.website, request.subject];

/** What to look for: an address pasted from a browser is found by its domain, however we wrote it down. */
function queryOf(text: string): string {
  const typed = text.trim().slice(0, 300).toLowerCase();
  const site = /^(?:https?:\/\/|www\.)(?:www\.)?([^/?#\s]+)/.exec(typed);
  return site ? site[1] : typed;
}

/** The first searched value with the text in it, or nothing when the name itself has it. */
function matchedBy(query: string, name: string, values: string[]): string {
  if (name.toLowerCase().includes(query)) return "";
  const value = values.find((text) => text.toLowerCase().includes(query)) ?? "";
  return value.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

async function businessHit(row: PipelineRow, query: string): Promise<SearchHit> {
  const { business, place } = row;
  const standing = await standingNow(row);
  const pay = payOf(business);
  return {
    id: business.id,
    name: business.businessName,
    label: STEP_LABEL[place.step],
    step: place.step,
    words: standingWords(standing),
    mover: causeSpec(standing.cause).stuck ? "stuck" : standing.holder,
    pays: pay.pays ? `${pay.amount} ${pay.per}`.trim() : "",
    matched: matchedBy(query, business.businessName, searchedBusiness(row)),
    href: businessPath(business.id),
  };
}

function requestHit(request: InboundRequest, query: string): SearchHit {
  const name = request.businessName || request.name || request.email;
  return {
    id: request.id,
    name,
    label: "Inbox",
    step: null,
    words: request.subject || "They asked us for a website",
    mover: "inbox",
    pays: "",
    matched: matchedBy(query, name, searchedRequest(request)),
    href: `/admin/inbox?r=${request.id}`,
  };
}

/**
 * Businesses whose name, website, email, slug or owner email contains the text, the ones changed last first, then open
 * mail in Inbox from someone whose name, email, website or subject does.
 */
export async function searchSites(text: string): Promise<SearchHit[]> {
  const query = queryOf(text);
  if (query.length < 2) return [];
  const matches = contains(query);
  const [{ rows, tests }, open] = await Promise.all([pipeline(), openFromPeople(["request", "founder", "unsorted", "bot"])]);
  const found = [...rows, ...tests].filter((row) => matches(searchedBusiness(row))).slice(0, RESULTS);
  const businesses = await Promise.all(found.map((row) => businessHit(row, query)));
  const requests = open.filter((request) => matches(searchedRequest(request))).map((request) => requestHit(request, query));
  return [...businesses, ...requests].slice(0, RESULTS);
}
