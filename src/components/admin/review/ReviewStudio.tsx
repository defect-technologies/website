"use client";

import { ArrowSquareOut, CaretLeft, CaretRight, Check, CircleNotch, Desktop, DeviceMobile, DeviceTablet, PaperPlaneTilt, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { appendPhrase, useDictation } from "@/hooks/useDictation";
import { useHydrated } from "@/hooks/useHydrated";
import { type BridgeState, useReviewBridge } from "@/hooks/useReviewBridge";
import type { Device, NoteAnchor, ReviewNote } from "@/lib/review";
import { Button, buttonClasses } from "../../Button";
import type { CriticKind } from "@/lib/critics";
import { askAnchor, type ReviewAsk } from "@/lib/reviewAsks";
import { quickNote, quickNoteOn, sectionAnchor } from "@/lib/reviewSections";
import AskCard from "./AskCard";
import Segmented, { type Segment } from "../Segmented";
import SectionCard from "./SectionCard";
import { useSectionSteps } from "./useSectionSteps";
import { useRepairAnswer } from "./useRepairAnswer";
import { useRepairView } from "./useRepairView";
import NoteComposer from "./NoteComposer";
import NoteList from "./NoteList";
import PhoneDock, { CARD } from "./PhoneDock";
import PhoneTopBar from "./PhoneTopBar";
import { Key } from "./NoteParts";
import PreviewStage from "./PreviewStage";
import { type Draft, EMPTY_DRAFT, isTyping, noteFromDraft, readSavedNotes, saveNotes } from "./reviewDraft";
import { useProposalAnswer } from "./useProposalAnswer";
import { useShowAsk } from "./useShowAsk";
import { useStudioAsks } from "./useStudioAsks";
import { usePhoneReview } from "./usePhoneReview";
import DesignSwitch, { ADDRESS_LINK, DesignAddress, PhoneDesignBar } from "./DesignSwitch";
import { type StagePicture } from "./PreviewStage";
import { type DesignView, type StudioDesign, useDesignView } from "./useDesignView";
import { reviewHref, type StudioActions, type StudioPaths, StudioProvider, useStudio } from "./StudioContext";
import type { ReviewResult } from "@/server/review/verdicts";

export type StudioItem = { id: string; businessName: string; website: string; previewUrl: string; held: boolean; design: StudioDesign | null };

type Props = { item: StudioItem; position: number; total: number; previousId: string | null; nextId: string | null };

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const DEVICE_OPTIONS: Segment<Device>[] = [
  { value: "desktop", label: "Desktop", icon: Desktop },
  { value: "tablet", label: "Tablet", icon: DeviceTablet },
  { value: "phone", label: "Phone", icon: DeviceMobile },
];

function DeviceSwitch({ device, onChange }: { device: Device; onChange: (device: Device) => void }) {
  return <Segmented label="Preview width" options={DEVICE_OPTIONS} value={device} onChange={onChange} />;
}

function QueueSteps({ position, total, previousId, nextId }: Omit<Props, "item">) {
  const { paths } = useStudio();
  const step = (id: string | null, label: string, icon: React.ReactNode) =>
    id ? (
      <Link href={reviewHref(paths, id)} aria-label={label} className={buttonClasses("ghost", "icon")}>
        {icon}
      </Link>
    ) : (
      <span aria-hidden="true" className="size-10" />
    );
  return (
    <div className="flex items-center gap-1">
      {step(previousId, "Previous preview", <CaretLeft size={18} weight="bold" aria-hidden="true" />)}
      <span className="text-ink-soft min-w-14 text-center text-sm tabular-nums">
        {position} of {total}
      </span>
      {step(nextId, "Skip to the next preview", <CaretRight size={18} weight="bold" aria-hidden="true" />)}
    </div>
  );
}

function StudioBar({ item, ...queue }: Props) {
  const { paths } = useStudio();
  return (
    <header className="flex items-center justify-between gap-x-6 max-lg:hidden">
      <div className="flex min-w-0 items-center gap-x-4">
        <Link href={paths.close} className={buttonClasses("ghost", "icon")}>
          <X size={20} aria-hidden="true" />
          <span className="sr-only">{paths.closeLabel}</span>
        </Link>
        <h1 className="font-display min-w-0 truncate text-3xl leading-none font-black">{item.businessName}</h1>
        {item.held && <span className="text-warn text-sm font-medium">Held from outreach until approved</span>}
        {item.website && (
          <a href={item.website} target="_blank" rel="noreferrer" className="text-ink-soft hover:text-ink inline-flex items-center gap-1 text-sm underline decoration-ink/25 underline-offset-4">
            Their current site
            <ArrowSquareOut size={14} aria-hidden="true" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      <QueueSteps {...queue} />
    </header>
  );
}

type Compare = { design: StudioDesign | null; view: DesignView; onView: (view: DesignView) => void; picture: StagePicture | null };

function PreviewAddress({ previewUrl, path }: { previewUrl: string; path: string }) {
  return (
    <a href={new URL(path, previewUrl).toString()} target="_blank" rel="noreferrer" title="Open this page in a new tab" className={ADDRESS_LINK}>
      <span className="min-w-0 flex-1 truncate">
        {hostOf(previewUrl)}
        <span className="text-ink">{path === "/" ? "" : path}</span>
      </span>
      <ArrowSquareOut size={14} aria-hidden="true" className="shrink-0" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function AddressBar({ previewUrl, path, device, onDevice, compare }: { previewUrl: string; path: string; device: Device; onDevice: (device: Device) => void; compare: Compare }) {
  return (
    <div className="flex items-center gap-3">
      <DeviceSwitch device={device} onChange={onDevice} />
      <DesignSwitch design={compare.design} view={compare.view} onView={compare.onView} />
      {compare.design && compare.picture ? <DesignAddress design={compare.design} src={compare.picture.src} /> : <PreviewAddress previewUrl={previewUrl} path={path} />}
    </div>
  );
}

function Verdict({ count, pending, onSubmit }: { count: number; pending: boolean; onSubmit: () => void }) {
  const icon = pending ? <CircleNotch size={18} weight="bold" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : count ? <PaperPlaneTilt size={18} aria-hidden="true" /> : <Check size={18} weight="bold" aria-hidden="true" />;
  return (
    <Button variant="solid" className="w-full" disabled={pending} aria-busy={pending} onClick={onSubmit} icon={icon}>
      {count ? `Send ${count} ${count === 1 ? "note" : "notes"} to the builder` : "Approve as it is"}
      <span className="bg-paper/15 text-paper hidden rounded px-1 text-xs lg:inline-block">⌘↵</span>
    </Button>
  );
}

const SHORTCUT_KEYS: Record<string, "point" | "talk" | "flipDesign"> = { p: "point", m: "talk", d: "flipDesign" };

function useStudioShortcuts(actions: { point: () => void; stopPointing: () => void; talk: () => void; submit: () => void; flipDesign: () => void }) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        latest.current.submit();
        return;
      }
      if (event.key === "Escape") latest.current.stopPointing();
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const action = SHORTCUT_KEYS[event.key.toLowerCase()];
      if (action) latest.current[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function useNotes(item: StudioItem) {
  const [notes, setNotes] = useState<ReviewNote[]>(() => readSavedNotes(item.id, item.previewUrl));
  useEffect(() => saveNotes(item.id, item.previewUrl, notes), [item.id, item.previewUrl, notes]);
  const change = useCallback((id: string, change: Partial<ReviewNote>) => setNotes((all) => all.map((note) => (note.id === id ? { ...note, ...change } : note))), []);
  const remove = useCallback((id: string) => setNotes((all) => all.filter((note) => note.id !== id)), []);
  const add = useCallback((note: ReviewNote) => setNotes((all) => [...all, note]), []);
  return { notes, setNotes, change, remove, add };
}

/** What the dock shows above its buttons: the last result, or why the mic can't be used. */
function dockNotice(result: ReviewResult | null, micError: string) {
  if (result?.message) return { text: result.message, bad: !result.ok };
  return micError ? { text: micError, bad: true } : null;
}

type PointOptions = {
  addPointing: StudioActions["addPointing"];
  bridgeState: BridgeState;
  businessId: string;
  /** Notes not sent yet would be lost when the rebuild replaces this preview. */
  hasNotes: boolean;
  setPointing: (update: (on: boolean) => boolean) => void;
  setResult: (result: ReviewResult) => void;
  startTransition: (work: () => Promise<void>) => void;
  leave: () => void;
};

/** Points when the preview can; a preview built before pointing worked is rebuilt on the newest kit instead. */
function pointHandler({ addPointing, bridgeState, businessId, hasNotes, setPointing, setResult, startTransition, leave }: PointOptions) {
  return () => {
    if (bridgeState === "connected") return setPointing((on) => !on);
    if (bridgeState === "connecting") return setResult({ ok: false, message: "Still connecting to the preview. Try again in a moment." });
    if (hasNotes) return setResult({ ok: false, message: "This preview can't point yet. Send your notes: their rebuild adds pointing." });
    startTransition(async () => {
      const outcome = await addPointing(businessId);
      setResult(outcome);
      if (outcome.ok) window.setTimeout(leave, 2500);
    });
  };
}

/** What a new note points at: the element the founder picked, else the section they stepped to, else the open question's. */
function draftTarget(draft: Draft, section: NoteAnchor | null, openQuestion: ReviewAsk | null): Draft {
  if (draft.anchor) return draft;
  if (section) return { ...draft, anchor: section };
  return openQuestion ? { ...draft, anchor: askAnchor(openQuestion) } : draft;
}

function Studio({ item, ...queue }: Props) {
  const router = useRouter();
  const { actions, paths } = useStudio();
  // After a verdict: on to the next site that waits, or back to the list when this was the last one.
  const afterVerdict = queue.nextId ? reviewHref(paths, queue.nextId) : paths.done;
  const frame = useRef<HTMLIFrameElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [pointing, setPointing] = useState(false);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const { notes, change, remove, add } = useNotes(item);
  // On a phone the last answer asks whether to send; on a desktop the founder sends with the button.
  const { asks, flow, currentAsk, openQuestion, device, setDevice } = useStudioAsks({
    businessId: item.id,
    previewUrl: item.previewUrl,
    nextId: queue.nextId,
    onLastAnswer: () => window.matchMedia("(width < 64rem)").matches && setConfirming(true),
  });
  const live = useRef({ draft, pointing, device, path: "/" });

  const onPicked = useCallback(
    (anchor: NoteAnchor) => {
      const { draft: current, device: width, path } = live.current;
      setConfirming(false);
      if (current.text.trim()) add(noteFromDraft(current, width, path));
      setDraft({ text: "", anchor, pickedOn: width });
      field.current?.focus({ preventScroll: true });
    },
    [add],
  );
  const bridge = useReviewBridge(frame, item.previewUrl, { onPicked, onPickCancelled: () => setPointing(false) });
  useEffect(() => {
    live.current = { draft, pointing, device, path: bridge.path };
  });
  const { state: bridgeState, setPicking } = bridge;
  // The bridge turns pointing off after each pick, so it's turned back on after every new anchor while pointing.
  useEffect(() => {
    if (bridgeState === "connected") setPicking(pointing);
  }, [bridgeState, setPicking, pointing, draft.anchor]);

  const dictation = useDictation((phrase) => setDraft((current) => ({ ...current, text: appendPhrase(current.text, phrase) })));

  const steps = useSectionSteps(bridge, pointing);
  // Until the founder points somewhere else, a note is about the section they stepped to, or answers the open question
  // about its element. A critic's proposal is answered with Yes or No only, so a note written meanwhile stays his own.
  const target = draftTarget(draft, steps.current ? sectionAnchor(steps.current, bridge.path) : null, openQuestion);
  const toggleQuickNote = (kind: CriticKind) => {
    if (!steps.current) return;
    const on = quickNoteOn(notes, steps.current, kind);
    if (on) return remove(on.id);
    const note = quickNote(steps.current, kind, device, bridge.path, crypto.randomUUID());
    if (note) add(note);
  };

  const answerProposal = useProposalAnswer(currentAsk, flow, add);
  const answerRepair = useRepairAnswer(currentAsk, flow, add);
  const repair = useRepairView(currentAsk);
  const designView = useDesignView(item.design, device);
  useShowAsk(bridge, currentAsk);
  // While pointing at a preview that reports its sections, the card steps through them; otherwise it asks its questions.
  const askCard = (className: string) =>
    steps.current ? (
      <SectionCard steps={steps} notes={notes} onQuickNote={toggleQuickNote} className={className} />
    ) : (
      <AskCard state={asks} flow={flow} onProposal={answerProposal} repair={{ view: repair.view, onView: repair.setView, onAnswer: answerRepair }} className={className} />
    );

  const addDraft = () => {
    if (!target.text.trim()) return;
    add(noteFromDraft(target, device, bridge.path));
    setDraft({ ...EMPTY_DRAFT });
    if (openQuestion) flow.noted();
  };

  const submit = () => {
    if (pending) return;
    const all = target.text.trim() ? [...notes, noteFromDraft(target, device, bridge.path)] : notes;
    const input = { businessId: item.id, previewUrl: item.previewUrl, notes: all };
    startTransition(async () => {
      const outcome = all.length ? await actions.send(input) : await actions.approve(input);
      setResult(outcome);
      if (!outcome.ok) return;
      dictation.stop();
      saveNotes(item.id, item.previewUrl, []);
      router.replace(afterVerdict);
      router.refresh();
    });
  };

  const nextHref = queue.nextId ? reviewHref(paths, queue.nextId) : paths.review;
  const point = pointHandler({ addPointing: actions.addPointing, bridgeState: bridge.state, businessId: item.id, hasNotes: notes.length > 0 || Boolean(draft.text.trim()), setPointing, setResult, startTransition, leave: () => router.replace(nextHref) });

  useStudioShortcuts({ point, stopPointing: () => setPointing(false), talk: dictation.toggle, submit, flipDesign: designView.flip });
  const compare: Compare = { design: item.design, view: designView.view, onView: designView.setView, picture: designView.picture };
  const count = notes.length + (draft.text.trim() ? 1 : 0);
  const phone = usePhoneReview({ draft: target, setDraft, dictation, add, device, path: bridge.path, confirming, setConfirming, submit, ask: { open: Boolean(openQuestion), answered: flow.noted } });

  return (
    <div className="bg-paper fixed inset-0 z-20 flex flex-col gap-3 lg:p-4">
      <StudioBar item={item} {...queue} />
      <PhoneTopBar item={item} position={queue.position} total={queue.total} nextId={queue.nextId} notes={count} notesOpen={notesOpen} onNotes={() => setNotesOpen((open) => !open)} />
      <PhoneDesignBar design={item.design} view={designView.view} onView={designView.setView} src={designView.picture?.src ?? null} />
      <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-label="Preview" className="flex min-h-0 flex-col gap-3 max-lg:absolute max-lg:inset-0">
          <div className="max-lg:hidden">
            <AddressBar previewUrl={item.previewUrl} path={bridge.path} device={device} onDevice={setDevice} compare={compare} />
          </div>
          <PreviewStage frame={frame} previewUrl={item.previewUrl} businessName={item.businessName} device={device} pointing={pointing} onLoad={bridge.greet} picture={designView.picture ?? repair.picture} />
        </section>
        <aside
          aria-label="Notes"
          className={`bg-surface shadow-card flex min-h-0 flex-col overflow-hidden rounded-2xl ${notesOpen ? "max-lg:fixed max-lg:inset-x-3 max-lg:top-[calc(env(safe-area-inset-top)+4.5rem)] max-lg:bottom-3 max-lg:z-40 max-lg:shadow-lifted" : "max-lg:hidden"}`}
        >
          {askCard("border-ink/8 hidden border-b p-4 lg:flex")}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {notes.length ? <NoteList notes={notes} onChange={change} onRemove={remove} /> : <NoNotesYet />}
          </div>
          <div className="border-ink/8 border-t">
            <NoteComposer field={field} draft={target} path={bridge.path} bridge={bridge.state} pointing={pointing} dictation={dictation} onDraft={setDraft} onPoint={point} onAdd={addDraft} />
          </div>
          <div className="hidden flex-col gap-2 px-4 pb-4 lg:flex">
            <Verdict count={count} pending={pending} onSubmit={submit} />
            <p role="status" className={`min-h-5 text-sm ${result?.ok === false ? "text-bad font-medium" : "text-ink-faint"}`}>
              {result?.message ?? ""}
            </p>
          </div>
        </aside>
      </div>
      <PhoneDock
        pointing={pointing}
        onPoint={point}
        typing={{ text: draft.text, onChange: (text) => setDraft((current) => ({ ...current, text })), onAdd: addDraft }}
        talk={{ supported: dictation.supported, listening: dictation.listening, onToggle: phone.toggleTalk }}
        spoken={`${draft.text} ${dictation.interim}`.trim()}
        splitting={phone.splitting}
        notice={dockNotice(result, dictation.error)}
        count={count}
        pending={pending}
        confirming={confirming}
        onSubmit={phone.askToSend}
        onConfirm={phone.confirm}
        onCancel={phone.cancel}
        ask={askCard(CARD)}
      />
    </div>
  );
}

function NoNotesYet() {
  return (
    <div className="text-ink-soft flex h-full min-h-32 flex-col justify-end gap-2 p-4 text-sm text-pretty">
      <p className="hidden lg:block">
        Press <Key>P</Key> and click anything in the preview, then <Key>M</Key> and talk.
      </p>
      <p className="lg:hidden">Tap Point at it, tap the part of the preview you mean, then Talk or type.</p>
    </div>
  );
}

/**
 * Saved notes come from this browser's storage, so the studio only renders once the page is in the browser. A
 * founder's Review page and a designer's pass their own actions and links.
 */
export default function ReviewStudio({ actions, paths, ...props }: Props & { actions: StudioActions; paths: StudioPaths }) {
  const hydrated = useHydrated();
  if (!hydrated) return <div className="lg:h-[calc(100svh-4rem)]" />;
  return (
    <StudioProvider actions={actions} paths={paths}>
      <Studio {...props} />
    </StudioProvider>
  );
}
