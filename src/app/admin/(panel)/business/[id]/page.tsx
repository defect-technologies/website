import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BusinessPortrait from "@/components/admin/business/BusinessPortrait";
import LiveRefresh from "@/components/admin/overview/LiveRefresh";
import PathBar from "@/components/admin/shell/PathBar";
import { pipelinePath, TESTS_PATH } from "@/lib/adminPaths";
import { isTest } from "@/lib/testBusiness";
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
      <PathBar crumbs={[{ label: "Pipeline", href: pipelinePath() }, ...(isTest(row.business) ? [{ label: "Tests", href: TESTS_PATH }] : [])]} />
      <BusinessPortrait row={row} />
    </>
  );
}
