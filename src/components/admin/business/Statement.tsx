import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { settingsPath } from "@/lib/adminPaths";
import { actorLabel } from "@/lib/bots";
import { causeSpec } from "@/lib/ladder";
import type { Standing } from "@/lib/standing";
import type { PipelineRow } from "@/server/pipeline";
import type { Worker } from "@/server/pipelineHealth";
import FlagCard, { FlagAnswer, headlineOf } from "../FlagCard";
import Fold from "../Fold";
import WorkingDot from "../overview/WorkingDot";
import { stepCard, type CardParts, type StepContext } from "../pipeline/NextStep";
import AdminLink from "../shell/AdminLink";
import { When } from "../ui";
import HolderMark, { type Mover } from "./HolderMark";

type Turn = { mover: Mover; words: string; working: boolean; trouble: string };

/** "Outreach bot" and "Runner" take an article; Auto-send is a name. */
const named = (worker: Worker | null) => (!worker ? "The runner" : worker.name === "Auto-send" ? worker.name : `The ${worker.name.replace("Runner", "runner")}`);

const WORDS: Record<Mover, (who: { owner: string; worker: Worker | null }) => string> = {
  you: () => "You have the next move",
  stuck: () => "Stuck until you act",
  machine: ({ worker }) => `${named(worker)} has the next move`,
  them: ({ owner }) => `${owner || "The owner"} has the next move`,
  nobody: () => "Nobody has to act",
  inbox: () => "It waits in Inbox",
};

/** Who the business's step waits for, as the end of a sentence that starts with the step. */
export function waitsFor({ cause, holder }: Standing, { working, business }: PipelineRow, worker: Worker | null): string {
  if (working) return "is in work now";
  if (causeSpec(cause).stuck || holder === "you") return "waits for you";
  if (holder === "them") return `waits for ${business.ownerFirstName || "the owner"}`;
  return holder === "machine" ? `waits for ${named(worker).replace(/^The/, "the")}` : "";
}

/** Who moves the business on, and what is wrong with the bot or the runner when it is one of them and it doesn't work. */
function turnOf({ cause, holder, botIsOff }: Standing, { row }: StepContext, worker: Worker | null): Turn {
  const mover: Mover = causeSpec(cause).stuck ? "stuck" : holder;
  const idle = (botIsOff || holder === "machine") && !row.working && worker !== null && worker.tone !== "quiet";
  const words = row.working ? "Nothing waits for you" : WORDS[mover]({ owner: row.business.ownerFirstName, worker });
  return { mover, words, working: row.working, trouble: idle ? worker.state.replace(/^It\b/, named(worker)) : "" };
}

function TurnRow({ turn, context }: { turn: Turn; context: StepContext }) {
  const { step } = context.row.place;
  return (
    <div className="flex items-center gap-3">
      <HolderMark mover={turn.mover} large />
      <div className="flex min-w-0 flex-col">
        <p className="flex items-center gap-2.5 font-semibold">
          {turn.words}
          {turn.working && <WorkingDot />}
        </p>
        {turn.trouble && step !== "closed" && (
          <AdminLink href={settingsPath("automation", step)} className="text-warn focus-visible:outline-ink rounded-control text-sm font-medium text-pretty underline-offset-4 hover:underline focus-visible:outline-2">
            {turn.trouble}
            <CaretRight size={12} weight="bold" className="ml-1 inline" aria-hidden="true" />
            <span className="sr-only">Open its settings</span>
          </AdminLink>
        )}
      </div>
    </div>
  );
}

/** The newest note written since the business got to its step: often the bot's own word on what it waits for. */
function LatestNote({ context: { row, detail } }: { context: StepContext }) {
  const note = detail.history.find((item) => item.kind === "note");
  if (!note || (row.since && note.at < row.since)) return null;
  return (
    <figure className="bg-paper-shade/60 flex flex-col gap-1 rounded-xl px-4 py-3">
      <blockquote className="line-clamp-4 text-pretty wrap-break-word whitespace-pre-wrap">{note.text}</blockquote>
      <figcaption className="text-ink-soft text-sm">
        {actorLabel(note.who)}, <When date={note.at} />
      </figcaption>
    </figure>
  );
}

function Actions({ card }: { card: CardParts }) {
  return (
    <>
      {card.actions && <div className="flex flex-wrap items-center gap-2 empty:hidden">{card.actions}</div>}
      {card.more && <Fold title={card.moreTitle ?? "More actions"}>{card.more}</Fold>}
    </>
  );
}

function StepStatement({ card, turn, context }: { card: CardParts; turn: ReactNode; context: StepContext }) {
  return (
    <>
      <h2 className="text-3xl leading-tight font-semibold text-balance">{card.say}</h2>
      {turn}
      {card.sub && <div className="text-ink-soft text-pretty">{card.sub}</div>}
      <LatestNote context={context} />
      {card.body}
      <Actions card={card} />
    </>
  );
}

/** A bot's question that holds the business. The step's own actions stay below it. */
function AskedStatement({ standing, card, turn }: { standing: Standing; card: CardParts; turn: ReactNode }) {
  const [first, ...others] = standing.asked;
  return (
    <>
      <h2 className="text-3xl leading-tight font-semibold text-balance">{headlineOf(first.flag)}</h2>
      {turn}
      <FlagAnswer flag={first.flag} />
      {others.map((flag) => (
        <FlagCard key={flag.flag.id} row={flag} />
      ))}
      <Fold title={card.say}>
        {card.sub && <div className="text-ink-soft text-pretty">{card.sub}</div>}
        {card.body}
        <Actions card={card} />
      </Fold>
    </>
  );
}

/** How things stand with a business in one sentence, whose move it is, and the button that makes the move. */
export default function Statement({ standing, context, worker }: { standing: Standing; context: StepContext; worker: Worker | null }) {
  const card = stepCard({ ...context, botIsOff: standing.botIsOff });
  const turn = <TurnRow turn={turnOf(standing, context, worker)} context={context} />;
  if (standing.asked.length > 0) return <AskedStatement standing={standing} card={card} turn={turn} />;
  return <StepStatement card={card} turn={turn} context={context} />;
}

/** The questions left open about a closed business, folded: they can still be answered or dismissed. */
export function MootQuestions({ rows }: { rows: Standing["moot"] }) {
  if (rows.length === 0) return null;
  return (
    <Fold title={rows.length === 1 ? "An old question is still open" : `${rows.length} old questions are still open`}>
      {rows.map((row) => (
        <FlagCard key={row.flag.id} row={row} />
      ))}
    </Fold>
  );
}
