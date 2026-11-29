import { redirect } from "next/navigation";

/** A business opens on its step in Pipeline; old links to a lead still land here. */
export default async function Moved({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/business/${encodeURIComponent((await params).id)}`);
}
