import { notFound, redirect } from "next/navigation";
import { businessPath } from "@/lib/adminPaths";
import { requireFounder } from "@/server/auth/session";
import { clientSite } from "@/server/sites/clientSites";

const isUuid = (value: string) => /^[0-9a-f-]{36}$/i.test(value);

/**
 * A business's page moved into Pipeline, where it opens on its step. Links in old emails and bot flags still land
 * here; the oldest of them named a live site by its slug.
 */
export default async function Moved({ params }: { params: Promise<{ id: string }> }) {
  await requireFounder();
  const { id } = await params;
  if (isUuid(id)) redirect(businessPath(id));
  const site = await clientSite(id);
  if (!site) notFound();
  redirect(`/admin/sites/live/${encodeURIComponent(site.slug)}`);
}
