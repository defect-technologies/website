import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import BusinessPanel from "@/components/admin/pipeline/BusinessPanel";
import PipelineColumns from "@/components/admin/pipeline/PipelineColumns";
import StepColumn from "@/components/admin/pipeline/StepColumn";
import { businessPath } from "@/lib/adminPaths";
import { STEP_LABEL, stepFromSlug, type LadderStep } from "@/lib/ladder";
import { requireFounder } from "@/server/auth/session";
import { pipeline, stepRows } from "@/server/pipeline";
import { workers } from "@/server/pipelineHealth";

type Props = { params: Promise<{ step: string }>; searchParams: Promise<{ b?: string; period?: string; more?: string; n?: string }> };

const isUuid = (value: string) => /^[0-9a-f-]{36}$/i.test(value);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const step = stepFromSlug((await params).step);
  return { title: step ? STEP_LABEL[step] : "Pipeline" };
}

/** One step of Pipeline with its businesses, and with `b` one of them open inside its row. */
export default async function StepPage({ params, searchParams }: Props) {
  await requireFounder();
  const { step: slug } = await params;
  // Old links named a business where the step is now.
  if (isUuid(slug)) redirect(businessPath(slug));
  const step = stepFromSlug(slug);
  if (!step) notFound();
  const query = await searchParams;
  const period = query.period === "30" ? "30" : null;
  const [{ rows, steps, readAt }, allWorkers] = await Promise.all([pipeline(), workers()]);
  const open = query.b ? (rows.find((row) => row.business.id === query.b) ?? null) : null;
  const onThisStep = open ? stepRows(steps[step]).includes(open) : false;

  return (
    <PipelineColumns selected={step} period={period} readAt={readAt}>
      <StepColumn
        step={step}
        groups={steps[step]}
        worker={step === "closed" ? null : allWorkers[step as LadderStep]}
        period={period}
        more={query.more ? { cause: query.more, count: query.n } : null}
        opened={open ? { id: open.business.id, panel: <BusinessPanel row={open} /> } : null}
        moved={open && !onThisStep ? open : null}
        now={readAt}
      />
    </PipelineColumns>
  );
}
