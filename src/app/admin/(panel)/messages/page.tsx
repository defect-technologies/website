import { redirect } from "next/navigation";

/** Conversations moved to Inbox; old links to one still open it there. */
export default async function Moved({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const { b } = await searchParams;
  redirect(b ? `/admin/inbox?view=all&b=${encodeURIComponent(b)}` : "/admin/inbox");
}
