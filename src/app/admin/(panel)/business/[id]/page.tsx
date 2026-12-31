import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BusinessPortrait from "@/components/admin/business/BusinessPortrait";
import LiveRefresh from "@/components/admin/overview/LiveRefresh";
import PathBar from "@/components/admin/shell/PathBar";
import PhoneTools from "@/components/admin/shell/PhoneTools";
import { pipelinePath } from "@/lib/adminPaths";
import { requireFounder } from "@/server/auth/session";
import { pipelineRow } from "@/server/pipeline";
import { readStarted } from "@/server/requestCache";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireFounder();
  const row = await pipelineRow((await params).id);
  return { title: row?.business.businessName ?? "Business" };
}

/** One business on its own page, whatever step it is on: search, the names in lists, emails to the founders and old links open it. */
export default async function BusinessPage({ params }: Props) {
  await requireFounder();
  const row = await pipelineRow((await params).id);
  if (!row) notFound();
  return (
    <>
      <LiveRefresh renderedAt={readStarted()} silent />
      <div className="flex items-start justify-between gap-2 lg:hidden">
        <PathBar crumbs={[{ label: "Pipeline", href: pipelinePath() }]} />
        <PhoneTools settings={false} />
      </div>
      <BusinessPortrait row={row} />
    </>
  );
}
