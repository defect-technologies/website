import { ArrowCounterClockwise, ArrowRight, CaretRight, Minus, Plus, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { retryFailedBuildsAction } from "@/app/admin/(panel)/pipeline/actions";
import { buttonClasses } from "@/components/Button";
import { businessPath, pipelinePath, reviewPath, settingsPath } from "@/lib/adminPaths";
import { partsOf } from "@/lib/buildStatus";
import { causeSpec, STEP_LABEL, stepNumber, type Cause, type Step } from "@/lib/ladder";
import { MORE_ROWS, shownCount, visibleRows } from "@/lib/paging";
import type { PipelineRow, StepGroup } from "@/server/pipeline";
import type { Worker } from "@/server/pipelineHealth";
import AdminLink, { LinkArrow } from "../shell/AdminLink";
import PathBar, { type PagerLinks } from "../shell/PathBar";
import SubmitButton from "../SubmitButton";
import { timeAgo } from "../ui";
import WorkingDot from "../overview/WorkingDot";
import OpenRowFocus from "./OpenRowFocus";

/** How many rows of a group show before "Show more". */
const ROWS_SHOWN = 5;

const WORKER_TONE = { quiet: "text-ink-soft", warn: "text-warn", bad: "text-bad" };

type Opened = { id: string; panel: ReactNode } | null;
/** The one group that shows more than its first rows, and how many the address asks for. */
type More = { cause: string; count?: string } | null;
type Shared = { step: Step; period: string | null; more: More; opened: Opened; now: number };

/** This step's address, with the group that was shown in full still in full. */
const stepPath = ({ step, period, more }: Shared, b?: string) => pipelinePath(step, { b, period, more: more?.cause, n: more?.count });

/** The one short phrase beside a name: what the bot asks, what stops the email, where the build is, or how long it has been here. */
function phraseOf(row: PipelineRow, now: number): string {
  const { cause } = row.place;
  if (cause === "asks_you") return row.flags[0]?.flag.headline ?? "";
  if (cause === "send_blocked") return row.sendBlockers[0] ?? "";
  if (row.working) return partsOf(row.job?.step ?? "", cause === "design_drawing").words;
  if (cause === "design_queued" || cause === "build_queued") return row.since ? `Queued ${timeAgo(row.since, now)}` : "Queued";
  if (["found_waiting", "found_no_email", "found_no_website"].includes(cause)) return [row.business.niche, row.business.area].filter(Boolean).join(", ");
  return row.since ? timeAgo(row.since, now) : "";
}

const ROW = "focus-visible:outline-ink flex min-h-12 items-center gap-3 rounded-control py-2 focus-visible:outline-2";

function ClosedRow({ row, shared }: { row: PipelineRow; shared: Shared }) {
  const phrase = phraseOf(row, shared.now);
  return (
    <AdminLink href={stepPath(shared, row.business.id)} scroll={false} aria-expanded="false" className={`${ROW} hover:bg-paper-shade/60 -mx-2 px-2`}>
      <span className="min-w-0 flex-1 truncate font-medium">{row.business.businessName}</span>
      {row.working && <WorkingDot />}
      {phrase && <span className="text-ink-faint max-w-[45%] shrink-0 truncate text-sm">{phrase}</span>}
      <LinkArrow className="text-ink-soft max-lg:hidden">
        <Plus size={18} weight="bold" aria-hidden="true" />
      </LinkArrow>
      <LinkArrow className="text-ink-faint lg:hidden">
        <CaretRight size={16} weight="bold" aria-hidden="true" />
      </LinkArrow>
    </AdminLink>
  );
}

/**
 * The open business. On a laptop it stays inside its row, under a line that closes it. On a phone it is a screen of its
 * own: the path with Back, the arrows to the business before and after, and its name.
 */
function OpenRow({ row, shared, pager, panel }: { row: PipelineRow; shared: Shared; pager: PagerLinks | null; panel: ReactNode }) {
  const back = stepPath(shared);
  const number = stepNumber(row.place.step);
  return (
    <div className="flex scroll-my-6 flex-col gap-4 pb-6 max-lg:gap-5">
      <OpenRowFocus id={row.business.id} />
      <PathBar crumbs={[{ label: "Pipeline", href: pipelinePath(null, { period: shared.period }) }, { label: STEP_LABEL[shared.step], href: back }]} pager={pager} />
      <AdminLink href={back} scroll={false} aria-expanded="true" className={`${ROW} hover:bg-paper-shade/60 -mx-2 px-2 max-lg:hidden`}>
        <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{row.business.businessName}</h3>
        <LinkArrow className="text-ink-soft">
          <Minus size={18} weight="bold" aria-hidden="true" />
        </LinkArrow>
      </AdminLink>
      <div className="flex flex-col gap-1 lg:hidden">
        <h2 className="heading-page break-words">{row.business.businessName}</h2>
        <p className="text-ink-soft">{number ? `Step ${number} of 9: ${STEP_LABEL[row.place.step]}` : "Closed"}</p>
      </div>
      <AdminLink href={businessPath(row.business.id)} className={buttonClasses("ghost", "sm", "-ml-3.5 w-fit")}>
        Open full page
        <ArrowRight size={16} aria-hidden="true" />
      </AdminLink>
      {panel}
    </div>
  );
}

function pagerFor(rows: PipelineRow[], index: number, shared: Shared): PagerLinks {
  const to = (row: PipelineRow | undefined) => (row ? stepPath(shared, row.business.id) : null);
  return { at: index + 1, of: rows.length, previous: to(rows[index - 1]), next: to(rows[index + 1]) };
}

/** What a group's businesses share is done for all of them here: the first design to choose, the first site to check, every failed build. */
function GroupAction({ group, step }: { group: StepGroup; step: Step }) {
  const first = group.rows[0];
  if (group.cause === "design_choose" && first.boardId) {
    return (
      <AdminLink href={`/admin/designs/${first.boardId}`} className={buttonClasses("soft", "sm")}>
        Choose
        <ArrowRight size={16} aria-hidden="true" />
      </AdminLink>
    );
  }
  if ((["check_repair", "check_held", "check_waiting"] as Cause[]).includes(group.cause)) {
    return (
      <AdminLink href={reviewPath(first.business.id, pipelinePath(step))} className={buttonClasses("soft", "sm")}>
        Check
        <ArrowRight size={16} aria-hidden="true" />
      </AdminLink>
    );
  }
  if (group.cause === "build_failed" && group.rows.length > 1) {
    return (
      <form action={retryFailedBuildsAction}>
        <SubmitButton size="sm" variant="soft" icon={<ArrowCounterClockwise size={16} aria-hidden="true" />}>
          Retry all
        </SubmitButton>
      </form>
    );
  }
  return null;
}

function Rows({ rows, all, shared }: { rows: { row: PipelineRow; at: number }[]; all: PipelineRow[]; shared: Shared }) {
  return (
    <ul className={`divide-ink/8 divide-y ${shared.opened ? "max-lg:divide-y-0" : ""}`}>
      {rows.map(({ row, at }) => {
        const open = shared.opened?.id === row.business.id;
        const hiddenOnPhone = shared.opened && !open ? "max-lg:hidden" : "";
        return (
          <li key={row.business.id} className={hiddenOnPhone}>
            {open ? <OpenRow row={row} shared={shared} pager={pagerFor(all, at, shared)} panel={shared.opened!.panel} /> : <ClosedRow row={row} shared={shared} />}
          </li>
        );
      })}
    </ul>
  );
}

const MORE_LINK = buttonClasses("ghost", "sm", "-ml-3.5");

/** Shows a long group 50 rows further at each tap, and folds it back to its first rows. */
function Paging({ group, count, shared }: { group: StepGroup; count: number; shared: Shared }) {
  const rest = group.rows.length - count;
  const opened = shared.opened?.id;
  const to = (more: string | null, n: string | null) => pipelinePath(shared.step, { b: opened, period: shared.period, more, n });
  return (
    <div className={`mt-1 flex flex-wrap gap-4 ${opened ? "max-lg:hidden" : ""}`}>
      {rest > 0 && (
        <AdminLink href={to(group.cause, String(count + MORE_ROWS))} scroll={false} className={MORE_LINK}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          Show {Math.min(rest, MORE_ROWS)} more
        </AdminLink>
      )}
      {count > ROWS_SHOWN && (
        <AdminLink href={to(null, null)} scroll={false} className={MORE_LINK}>
          <Minus size={16} weight="bold" aria-hidden="true" />
          Show fewer
        </AdminLink>
      )}
    </div>
  );
}

function Group({ group, shared }: { group: StepGroup; shared: Shared }) {
  const count = shared.more?.cause === group.cause ? shownCount(shared.more.count, ROWS_SHOWN) : ROWS_SHOWN;
  const rows = visibleRows(group.rows, count, shared.opened?.id ?? null, (row) => row.business.id);
  const warn = causeSpec(group.cause).warn;
  const holdsOpen = group.rows.some((row) => row.business.id === shared.opened?.id);
  return (
    <section aria-label={causeSpec(group.cause).label} className={`flex flex-col gap-1 ${shared.opened && !holdsOpen ? "max-lg:hidden" : ""}`}>
      <div className={`flex min-h-9 flex-wrap items-center justify-between gap-3 ${shared.opened ? "max-lg:hidden" : ""}`}>
        <h3 className={`flex items-center gap-2 text-sm font-medium ${warn ? "text-warn" : "text-ink-soft"}`}>
          {warn && <WarningCircle size={16} weight="fill" aria-hidden="true" />}
          {causeSpec(group.cause).label}
          <span className="text-ink-faint font-normal tabular-nums">{group.rows.length}</span>
        </h3>
        <GroupAction group={group} step={shared.step} />
      </div>
      <Rows rows={rows} all={group.rows} shared={shared} />
      {group.rows.length > ROWS_SHOWN && <Paging group={group} count={count} shared={shared} />}
    </section>
  );
}

/** Who does the step's work, shown only when something is wrong with it. */
function WorkerLine({ step, worker }: { step: Step; worker: Worker }) {
  return (
    <AdminLink href={settingsPath("automation", step)} className="bg-paper-shade/60 hover:bg-paper-shade focus-visible:outline-ink flex min-h-12 items-center gap-3 rounded-xl px-4 py-2.5 focus-visible:outline-2">
      <span className="min-w-0 flex-1 text-sm text-pretty">
        <span className="font-semibold">{worker.name}.</span> <span className={WORKER_TONE[worker.tone]}>{worker.state}</span>
      </span>
      <span className="text-ink-soft inline-flex shrink-0 items-center gap-1 text-sm font-medium">
        Settings
        <CaretRight size={14} weight="bold" aria-hidden="true" />
      </span>
    </AdminLink>
  );
}

/** The pages that list everything a step ever made, past the businesses that are on it now. */
const MORE: Partial<Record<Step, { href: string; label: string }[]>> = {
  found: [{ href: "/admin/sites/prospects", label: "All searched businesses" }],
  design: [{ href: "/admin/designs", label: "All designs" }],
  build: [{ href: "/admin/builds", label: "All builds" }],
  check: [{ href: "/admin/sites/previews", label: "All previews" }],
  live: [
    { href: "/admin/sites/changes", label: "Changes to client sites" },
    { href: "/admin/sites/new", label: "Add a live site by hand" },
  ],
};

type Props = {
  step: Step;
  groups: StepGroup[];
  worker: Worker | null;
  period: string | null;
  more: More;
  opened: Opened;
  /** The open business when it is no longer on this step: an action just moved it on. */
  moved: PipelineRow | null;
  now: number;
};

/** The businesses of one step, in groups by what they wait for. A business opens inside its row. */
export default function StepColumn({ step, groups, worker, period, more, opened, moved, now }: Props) {
  const shared: Shared = { step, period, more, opened, now };
  const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const quiet = opened ? "max-lg:hidden" : "";
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className={`flex flex-col gap-5 ${quiet}`}>
        <PathBar crumbs={[{ label: "Pipeline", href: pipelinePath(null, { period }) }]} />
        <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="heading-page">{STEP_LABEL[step]}</h2>
          <span className="text-ink-soft tabular-nums">{total === 1 ? "1 business" : `${total} businesses`}</span>
        </header>
        {worker && worker.tone !== "quiet" && <WorkerLine step={step} worker={worker} />}
        {total === 0 && !moved && <p className="text-ink-faint">No businesses here</p>}
      </div>
      {moved && opened && (
        <section aria-label="Moved" className="flex flex-col gap-1">
          <p className="text-ink-soft flex min-h-9 items-center gap-2 text-sm font-medium max-lg:hidden">
            Now on
            <AdminLink href={pipelinePath(moved.place.step, { b: moved.business.id, period })} className="text-ink underline underline-offset-4">
              {STEP_LABEL[moved.place.step]}
            </AdminLink>
          </p>
          <OpenRow row={moved} shared={shared} pager={null} panel={opened.panel} />
        </section>
      )}
      {groups.map((group) => (
        <Group key={group.cause} group={group} shared={shared} />
      ))}
      {(MORE[step] ?? []).length > 0 && (
        <ul className={`divide-ink/8 divide-y ${quiet}`}>
          {(MORE[step] ?? []).map((page) => (
            <li key={page.href}>
              <AdminLink href={page.href} className="text-ink-soft hover:text-ink focus-visible:outline-ink flex min-h-12 items-center justify-between gap-3 rounded-control text-sm font-medium focus-visible:outline-2">
                {page.label}
                <CaretRight size={14} weight="bold" className="shrink-0" aria-hidden="true" />
              </AdminLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
