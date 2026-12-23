import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import Form from "next/form";
import { ACTIVITY_PAGE, searchActivity } from "@/server/overview";
import ActivitySheet from "../overview/ActivitySheet";
import Pager from "../Pager";

const pageLink = (query: string, page: number) => `/admin/settings?${new URLSearchParams({ s: "activity", ...(query && { q: query }), p: String(page) })}`;

/** Everything that anyone did, the newest first. The box keeps the entries that have its words in the person, the business or what happened. */
export default async function Activity({ query, page }: { query: string; page: number }) {
  const { rows, total } = await searchActivity({ words: query, page });
  return (
    <div className="flex flex-col gap-4">
      <Form action="/admin/settings" className="bg-surface shadow-card focus-within:ring-ink/30 flex min-h-11 w-full max-w-md items-center gap-2 rounded-xl px-3 focus-within:ring-2">
        <input type="hidden" name="s" value="activity" />
        <MagnifyingGlass size={18} className="text-ink-faint shrink-0" aria-hidden="true" />
        <label htmlFor="activity-q" className="sr-only">
          Search the activity
        </label>
        <input id="activity-q" name="q" type="search" defaultValue={query} placeholder="A person, a business or an action" className="placeholder:text-ink-faint min-w-0 flex-1 bg-transparent text-base outline-none" />
      </Form>
      <ActivitySheet rows={rows} empty={query ? "No entry matches" : "Nothing has happened yet."} />
      <Pager page={page} pages={Math.ceil(total / ACTIVITY_PAGE)} href={(next) => pageLink(query, next)} back="Newer" forward="Older" />
    </div>
  );
}
