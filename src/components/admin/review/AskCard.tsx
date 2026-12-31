"use client";

import { AppWindow, ArrowsHorizontal, Check, CircleNotch, DeviceMobile, GlobeHemisphereWest, Image, Layout, Palette, Quotes, Shapes, SkipForward, TextAa, Wrench, X, type Icon } from "@phosphor-icons/react";
import type { CriticTarget } from "@/lib/critics";
import type { AskRepair, AskTopic, RepairView, ReviewAsk } from "@/lib/reviewAsks";
import KnifeStroke from "../KnifeStroke";
import Segmented, { type Segment } from "../Segmented";
import type { AsksState } from "./useReviewAsks";
import type { AskAnswer, AskFlow } from "./useAskFlow";
import { Button } from "../../Button";

const TOPIC_ICON: Record<AskTopic, Icon> = {
  "first-screen": AppWindow,
  type: TextAa,
  color: Palette,
  layout: Layout,
  copy: Quotes,
  imagery: Image,
  motif: Shapes,
  phone: DeviceMobile,
};

const ANSWER_MARK: Record<AskAnswer | "open" | "now", string> = {
  good: "bg-good",
  noted: "bg-vermilion",
  skipped: "bg-ink/20",
  open: "bg-ink/10",
  now: "bg-ink",
};

function Progress({ state, flow }: { state: AsksState; flow: AskFlow }) {
  return (
    <ol aria-label={`Question ${Math.min(flow.index + 1, state.asks.length)} of ${state.asks.length}`} className="flex items-center gap-1">
      {state.asks.map((ask, at) => (
        <li key={ask.id} className={`h-1.5 rounded-full transition-[width,background-color] duration-150 ${at === flow.index ? "w-5" : "w-1.5"} ${ANSWER_MARK[flow.answers[ask.id] ?? (at === flow.index ? "now" : "open")]}`} />
      ))}
    </ol>
  );
}

function Writing() {
  return (
    <p className="text-ink-soft flex items-center gap-2 text-sm">
      <CircleNotch size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Claude is reading this preview and writing questions
    </p>
  );
}

function Finished({ repairs }: { repairs: boolean }) {
  return (
    <p className="flex items-center gap-2 text-base font-medium">
      <KnifeStroke className="text-good h-3.5 w-10 shrink-0" />
      {repairs ? "That was every repair" : "That was every question"}
    </p>
  );
}

const TARGET_MARK: Partial<Record<CriticTarget, { icon: Icon; label: string }>> = {
  system: { icon: GlobeHemisphereWest, label: "Every section" },
  seam: { icon: ArrowsHorizontal, label: "Where the top red line is" },
};

function TargetMark({ target }: { target: CriticTarget }) {
  const mark = TARGET_MARK[target];
  if (!mark) return null;
  return (
    <span className="text-ink-soft inline-flex items-center gap-1 text-sm">
      <mark.icon size={14} aria-hidden="true" />
      {mark.label}
    </span>
  );
}

/** How a repaired note is looked at and answered: which view the stage shows, and whether the repair fixed it. */
export type RepairControls = { view: RepairView; onView: (view: RepairView) => void; onAnswer: (fixed: boolean) => void };

type Props = { state: AsksState; flow: AskFlow; onProposal: (accepted: boolean) => void; repair: RepairControls; className?: string };

const REPAIR_VIEWS: Segment<RepairView>[] = [
  { value: "before", label: "Before" },
  { value: "after", label: "After" },
  { value: "live", label: "Live site" },
];

/** The stage's views for a repaired note. A note whose spot could not be pictured before the repair has no Before. */
function RepairViews({ repair, controls }: { repair: AskRepair; controls: RepairControls }) {
  const options = REPAIR_VIEWS.filter((option) => option.value !== "before" || repair.before);
  return <Segmented label="What the preview shows" options={options} value={controls.view} onChange={controls.onView} />;
}

function RepairChoices({ onAnswer }: { onAnswer: (fixed: boolean) => void }) {
  return (
    <>
      <Button onClick={() => onAnswer(true)} variant="solid" size="chip">
        <Check size={16} weight="bold" aria-hidden="true" />
        Fixed
      </Button>
      <Button onClick={() => onAnswer(false)} size="chip">
        <X size={16} weight="bold" aria-hidden="true" />
        Still wrong
      </Button>
    </>
  );
}

function QuestionChoices({ flow }: { flow: AskFlow }) {
  return (
    <>
      <Button onClick={flow.good} size="chip">
        <Check size={16} weight="bold" aria-hidden="true" />
        Good
      </Button>
      <Button onClick={flow.skip} variant="ghost" size="chip">
        <SkipForward size={16} aria-hidden="true" />
        Skip
      </Button>
    </>
  );
}

function ProposalChoices({ onAnswer }: { onAnswer: (accepted: boolean) => void }) {
  return (
    <>
      <Button onClick={() => onAnswer(true)} variant="solid" size="chip">
        <Check size={16} weight="bold" aria-hidden="true" />
        Fix it
      </Button>
      <Button onClick={() => onAnswer(false)} size="chip">
        <X size={16} weight="bold" aria-hidden="true" />
        Leave it
      </Button>
    </>
  );
}

function Choices({ ask, flow, onProposal, repair }: { ask: NonNullable<AskFlow["current"]>; flow: AskFlow; onProposal: (accepted: boolean) => void; repair: RepairControls }) {
  if (ask.repair) return <RepairChoices onAnswer={repair.onAnswer} />;
  if (ask.proposal) return <ProposalChoices onAnswer={onProposal} />;
  return <QuestionChoices flow={flow} />;
}

/** The whole question, never cut. The card scrolls a very long one, so the answers under it stay on the screen. */
function Question({ ask }: { ask: ReviewAsk }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 wrap-anywhere text-pretty">
      <p className="text-lg font-semibold">{ask.question}</p>
      {ask.detail && <p className="text-ink-soft text-base">{ask.detail}</p>}
    </div>
  );
}

/**
 * One specific question about one part of the preview. Good and Skip move on; talking or typing answers it, and the
 * answer becomes a note on the element the question is about. After a repair the question is the founder's own note,
 * with its spot before and after on the stage: Fixed moves on, and Still wrong keeps the note for the next repair.
 */
export default function AskCard({ state, flow, onProposal, repair, className = "" }: Props) {
  if (state.status === "none") return null;
  const ask = flow.current;
  const TopicIcon = ask?.repair ? Wrench : ask ? TOPIC_ICON[ask.topic] : AppWindow;
  return (
    <section aria-label="Question about this preview" aria-live="polite" className={`flex min-h-0 flex-col gap-2.5 ${className}`}>
      {state.status === "loading" && <Writing />}
      {state.status === "ready" && flow.finished && <Finished repairs={state.asks.some((entry) => entry.repair)} />}
      {ask && (
        <>
          <div className="scroll-fade flex max-h-[35dvh] min-h-0 items-start gap-2.5 overflow-y-auto overscroll-contain">
            <TopicIcon size={22} aria-hidden="true" className="text-ink-soft mt-0.5 shrink-0" />
            <Question ask={ask} />
          </div>
          {ask.proposal && <TargetMark target={ask.proposal.target} />}
          {ask.repair && <RepairViews repair={ask.repair} controls={repair} />}
          <div className="flex items-center gap-2">
            <Choices ask={ask} flow={flow} onProposal={onProposal} repair={repair} />
            <span className="ml-auto">
              <Progress state={state} flow={flow} />
            </span>
          </div>
        </>
      )}
    </section>
  );
}
