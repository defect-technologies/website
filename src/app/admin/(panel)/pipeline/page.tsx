import type { Metadata } from "next";
import PipelineColumns from "@/components/admin/pipeline/PipelineColumns";
import { requireFounder } from "@/server/auth/session";
import { pipeline } from "@/server/pipeline";

export const metadata: Metadata = { title: "Pipeline" };

/** Every business on its step: nine steps, each with a count, and a phrase where a step has a problem. */
export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requireFounder();
  const period = (await searchParams).period === "30" ? "30" : null;
  const { readAt } = await pipeline();
  return <PipelineColumns selected={null} period={period} readAt={readAt} />;
}
