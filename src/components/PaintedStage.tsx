"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CONVERSATION, SPEAKER_LABEL, WORDMARK, type ConversationLine } from "@/content/headlines";
import { useHydrated } from "@/hooks/useHydrated";
import { useStillLayout } from "@/hooks/useStillLayout";
import { WORDMARK_SCRAPED_AT, lineThreshold, stageProgress } from "@/lib/choreography";
import HomePitch from "./HomePitch";
import KnifeCanvas from "./KnifeCanvas";
import PaintedHeadline from "./PaintedHeadline";
import WordmarkFlourish from "./WordmarkFlourish";

type StageState = { wordmarkShown: boolean; linesShown: number };

const AT_REST: StageState = { wordmarkShown: true, linesShown: 0 };
const EVERYTHING: StageState = { wordmarkShown: true, linesShown: CONVERSATION.length };

function stateAt(progress: number): StageState {
  return {
    wordmarkShown: progress < WORDMARK_SCRAPED_AT,
    linesShown: CONVERSATION.filter((_, index) => progress >= lineThreshold(index)).length,
  };
}

function sameState(a: StageState, b: StageState) {
  return a.wordmarkShown === b.wordmarkShown && a.linesShown === b.linesShown;
}

/**
 * Re-renders only when scrolling crosses a threshold, not on every frame. The still layout gets the whole conversation
 * at once.
 */
function useStageState(container: React.RefObject<HTMLElement | null>) {
  const [state, setState] = useState(AT_REST);
  const hydrated = useHydrated();
  const still = useStillLayout();

  useEffect(() => {
    const element = container.current;
    if (still || !element) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = stateAt(stageProgress(element));
      setState((current) => (sameState(current, next) ? current : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [container, still]);

  return hydrated && still ? EVERYTHING : state;
}

function lineStyle(line: ConversationLine): CSSProperties {
  return { fontSize: `calc(var(--line-size) * ${line.scale})` };
}

function Conversation({ linesShown }: { linesShown: number }) {
  return (
    <ol className="flex w-[min(84vw,52rem)] flex-col gap-[0.2em]">
      {CONVERSATION.map((line, index) => (
        <li key={line.id} className={line.speaker === "studio" ? "self-start" : "self-end"}>
          <span className="sr-only">{SPEAKER_LABEL[line.speaker]}: </span>
          <PaintedHeadline as="span" headline={line} shown={index < linesShown} style={lineStyle(line)} />
        </li>
      ))}
    </ol>
  );
}

/** The wordmark gives up size on a low window, so its strokes and the pitch under them both fit. */
const WORDMARK_SIZE: CSSProperties = { fontSize: "var(--wordmark-size)" };
const WORDMARK_SIZES = "[--wordmark-size:clamp(4rem,min(21vw,(100svh-18rem)/4.2),12rem)] [@media(max-height:40rem)]:[--wordmark-size:clamp(2.5rem,min(21vw,14svh),6rem)]";

/** The stage's two layers lie over each other while it is pinned, and follow each other down the page when it is still. */
const LAYER = "pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center still:static";

/** While pinned, the first screen centres between the nav bar and the scroll cue, which a low window hides. */
const CLEAR_OF_EDGES = "pt-16 pb-20 still:py-0 [@media(max-height:40rem)]:pb-0";

function ScrollCue({ visible }: { visible: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="bg-ink/15 still:hidden [@media(max-height:40rem)]:hidden absolute bottom-[2vh] left-1/2 z-20 h-10 w-px -translate-x-1/2 overflow-hidden transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <span className="animate-trickle bg-ink/70 absolute inset-x-0 top-0 block h-5" />
    </div>
  );
}

function PaintHint({ visible }: { visible: boolean }) {
  return (
    <p
      className="text-ink-soft pointer-coarse:hidden still:hidden absolute bottom-[5vh] left-1/2 z-20 -translate-x-1/2 text-sm transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0 }}
    >
      Drag to paint
    </p>
  );
}

/**
 * One page for every reader: CSS pins it and lets scrolling drive the knife, or lays it all out still (see the `still`
 * variant), so nothing is rebuilt once scripts run.
 */
export default function PaintedStage() {
  const container = useRef<HTMLDivElement>(null);
  const { wordmarkShown, linesShown } = useStageState(container);

  return (
    <div ref={container} className="h-[240vh] still:h-auto">
      <div className="sticky top-0 h-svh overflow-hidden still:static still:flex still:h-auto still:flex-col still:items-center still:gap-[14vh] still:overflow-visible still:overflow-x-clip still:pt-24 still:pb-[16vh]">
        <KnifeCanvas className="still:hidden absolute inset-0 size-full" />
        <div className={`${LAYER} ${WORDMARK_SIZES} ${CLEAR_OF_EDGES}`}>
          <WordmarkFlourish shown={wordmarkShown}>
            <PaintedHeadline as="h1" headline={WORDMARK} shown={wordmarkShown} style={WORDMARK_SIZE} />
          </WordmarkFlourish>
          <HomePitch shown={wordmarkShown} />
        </div>
        <div className={LAYER}>
          <Conversation linesShown={linesShown} />
        </div>
        <ScrollCue visible={wordmarkShown} />
        <PaintHint visible={linesShown === CONVERSATION.length} />
      </div>
    </div>
  );
}
