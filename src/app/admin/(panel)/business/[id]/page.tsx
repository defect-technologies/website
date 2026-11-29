import { notFound, redirect } from "next/navigation";
import { pipelinePath } from "@/lib/adminPaths";
import { requireFounder } from "@/server/auth/session";
import { pipelineRow } from "@/server/pipeline";

/** A business by its ID, wherever it is now: search, emails to the founders and old links land here and go on to its step. */
export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  await requireFounder();
  const row = await pipelineRow((await params).id);
  if (!row) notFound();
  redirect(pipelinePath(row.place.step, { b: row.business.id }));
}
