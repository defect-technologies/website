import { Moon } from "@phosphor-icons/react/dist/ssr";
import { businessPath } from "@/lib/adminPaths";
import type { Cause } from "@/lib/ladder";
import { pipeline } from "@/server/pipeline";
import { workers } from "@/server/pipelineHealth";
import { runnerStatus, type CurrentBuild, type QueuedBuild } from "@/server/runner/status";
import BuildProgress, { clockTime } from "../BuildProgress";
import WorkingDot from "../overview/WorkingDot";
import AdminLink from "../shell/AdminLink";
import { Card } from "../ui";

/** What the runner makes for a business, by where the business is. */
const MAKES: Partial<Record<Cause, string>> = { design_drawing: "Drawing three designs", building: "Building the site", setup_launching: "Launching the site" };

function Working({ job, cause, now }: { job: CurrentBuild; cause: Cause | undefined; now: number }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <WorkingDot />
        <AdminLink href={businessPath(job.businessId)} className="focus-visible:outline-ink rounded-control text-lg font-semibold underline-offset-4 hover:underline focus-visible:outline-2">
          {job.businessName}
        </AdminLink>
        <span className="text-ink-soft">{(cause && MAKES[cause]) ?? "In work now"}</span>
      </div>
      <BuildProgress step={job.step} eta={job.eta} now={now} drawing={cause === "design_drawing"} />
    </Card>
  );
}

/** Why nothing is being built: the next job hasn't started, or the runner is held, or there is nothing to do. */
async function idleReason(next: QueuedBuild | undefined, now: number): Promise<string> {
  const { build, design } = await workers();
  if (build.problem) return build.state;
  if (next) return `${next.businessName} is next, around ${clockTime(next.startsAt, now)}.`;
  return design.problem ? design.state : "Nothing is in the queue.";
}

async function Idle({ next, now }: { next: QueuedBuild | undefined; now: number }) {
  return (
    <Card className="flex items-start gap-3 p-5">
      <Moon size={20} className="text-ink-faint mt-0.5 shrink-0" aria-hidden="true" />
      <p className="text-pretty">
        <span className="font-semibold">Nothing is being built.</span> <span className="text-ink-soft">{await idleReason(next, now)}</span>
      </p>
    </Card>
  );
}

/** What the runner works on at this moment, above every step, or that it works on nothing and why. */
export default async function NowBuilding() {
  const [{ current, queue, now }, { rows, tests }] = await Promise.all([runnerStatus(), pipeline()]);
  if (current.length === 0) return <Idle next={queue[0]} now={now} />;
  const causes = new Map([...rows, ...tests].map((row) => [row.business.id, row.place.cause]));
  return (
    <section aria-label="Being built now" className="flex flex-col gap-3">
      {current.map((job) => (
        <Working key={job.id} job={job} cause={causes.get(job.businessId)} now={now} />
      ))}
    </section>
  );
}
