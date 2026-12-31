import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import LiveRefresh from "@/components/admin/overview/LiveRefresh";
import WorkingDot from "@/components/admin/overview/WorkingDot";
import NewTestForm from "@/components/admin/pipeline/NewTestForm";
import AdminLink, { LinkArrow } from "@/components/admin/shell/AdminLink";
import PathBar from "@/components/admin/shell/PathBar";
import { Section } from "@/components/admin/ui";
import { businessPath, pipelinePath } from "@/lib/adminPaths";
import { STEP_LABEL } from "@/lib/ladder";
import { requireFounder } from "@/server/auth/session";
import { pipeline, type PipelineRow } from "@/server/pipeline";

export const metadata: Metadata = { title: "Test businesses" };

function TestRow({ row }: { row: PipelineRow }) {
  return (
    <AdminLink href={businessPath(row.business.id)} className="focus-visible:outline-ink hover:bg-paper-shade/60 -mx-2 flex min-h-12 items-center gap-3 rounded-control px-2 py-2 focus-visible:outline-2">
      <span className="min-w-0 flex-1 truncate font-medium">{row.business.businessName}</span>
      {row.working && <WorkingDot />}
      <span className="text-ink-soft shrink-0 text-sm">{STEP_LABEL[row.place.step]}</span>
      <LinkArrow className="text-ink-faint">
        <CaretRight size={16} weight="bold" aria-hidden="true" />
      </LinkArrow>
    </AdminLink>
  );
}

/** Where a founder makes a test business and finds the ones made before. Pipeline and its counts leave them out. */
export default async function TestsPage() {
  await requireFounder();
  const { tests, readAt } = await pipeline();
  return (
    <>
      <PathBar crumbs={[{ label: "Pipeline", href: pipelinePath() }]} always />
      <div className="flex max-w-2xl flex-col gap-10">
        <header className="flex flex-col gap-3">
          <h1 className="heading-page text-balance">New test business</h1>
          <p className="text-ink-soft text-pretty">Try everything from the build to a live site. A test takes no payment, sends no email and counts in no total. Its build uses one of today&rsquo;s builds.</p>
          <LiveRefresh renderedAt={readAt} silent />
        </header>
        <NewTestForm />
        {tests.length > 0 && (
          <Section title="Tests" count={tests.length}>
            <ul className="divide-ink/8 divide-y">
              {tests.map((row) => (
                <li key={row.business.id}>
                  <TestRow row={row} />
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
