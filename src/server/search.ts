import "server-only";
import type { Step } from "@/lib/ladder";
import { pipeline, type PipelineRow } from "./pipeline";

export type SearchHit = { id: string; name: string; where: string; step: Step };

const RESULTS = 8;

const searched = ({ business }: PipelineRow) => [business.businessName, business.website, business.email, business.slug, business.ownerEmail, business.siteUrl];

/** Businesses whose name, website, email, slug or owner email contains the text, the ones changed last first. */
export async function searchSites(text: string): Promise<SearchHit[]> {
  const query = text.trim().slice(0, 100).toLowerCase();
  if (query.length < 2) return [];
  const { rows } = await pipeline();
  return rows
    .filter((row) => searched(row).some((value) => value.toLowerCase().includes(query)))
    .slice(0, RESULTS)
    .map(({ business, place }) => ({
      id: business.id,
      name: business.businessName,
      where: (business.siteUrl || business.website || business.email).replace(/^https?:\/\//, "").replace(/\/$/, ""),
      step: place.step,
    }));
}
