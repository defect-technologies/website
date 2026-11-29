import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import Form from "next/form";
import { actorLabel } from "@/lib/bots";
import { recentActivity, type ActivityRow } from "@/server/overview";
import ActivitySheet from "../overview/ActivitySheet";

const searched = (row: ActivityRow) => [row.actorName ?? actorLabel(row.actor), row.businessName ?? "", row.action, row.detail];

/** Everything that anyone did, the newest first. The box keeps the entries that have its words in the person, the business or what happened. */
export default async function Activity({ query }: { query: string }) {
  const words = query.toLowerCase();
  const rows = (await recentActivity()).filter((row) => !words || searched(row).some((value) => value.toLowerCase().includes(words)));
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
      <ActivitySheet rows={rows} />
    </div>
  );
}
