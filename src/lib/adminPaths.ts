import { stepSlug, type Step } from "./ladder";

type Query = Record<string, string | null | undefined>;

function withQuery(path: string, query: Query): string {
  const search = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/** Pipeline with its ladder alone, or with a step open, a business open inside it, and the 30-day counts. */
export function pipelinePath(step?: Step | null, query: { b?: string | null; period?: string | null; more?: string | null; n?: string | null } = {}): string {
  return withQuery(step ? `/admin/pipeline/${stepSlug(step)}` : "/admin/pipeline", query);
}

/** The test businesses, with the form that makes one. */
export const TESTS_PATH = "/admin/pipeline/tests";

/** A business's own page, whatever step it is on. */
export const businessPath = (id: string) => `/admin/business/${id}`;

const ADMIN_PATH = /^\/admin(\/[\w-]+)*(\?[\w=&-]*)?$/;

/** The admin page a `?from=` value names, or Today when it names none. An address outside the admin is never followed. */
export const returnPath = (from?: string): string => (from && ADMIN_PATH.test(from) ? from : "/admin");

/** A site's review, which closes back to `from`. */
export const reviewPath = (id: string, from?: string) => withQuery("/admin/review", { id, from });

export const SETTINGS_SECTIONS = ["automation", "emails", "money", "team", "connections", "activity"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const SECTION_LABEL: Record<SettingsSection, string> = { automation: "Automation", emails: "Emails", money: "Money", team: "Team", connections: "Connections", activity: "Activity" };

/** A section of Settings, and in Automation the block of one step. */
export function settingsPath(section: SettingsSection = "automation", step?: Step): string {
  return `${withQuery("/admin/settings", { s: section === "automation" ? null : section })}${step ? `#${stepSlug(step)}` : ""}`;
}
