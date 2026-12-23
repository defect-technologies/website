"use client";

import { EnvelopeSimple, NotePencil, PaperPlaneTilt } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { replyAction, type ReplyState } from "@/app/admin/(panel)/messages/actions";
import { addNoteAction, type NoteState } from "@/app/admin/(panel)/pipeline/actions";
import { useDraftText } from "@/hooks/useDraftText";
import { useFormAction } from "@/hooks/useFormAction";
import { MAYBE_SENT, NOTHING_SAVED } from "@/lib/failures";
import ConfirmSubmit from "../ConfirmSubmit";
import { controlClass } from "../fields";
import Segmented, { type Segment } from "../Segmented";
import SubmitButton from "../SubmitButton";
import { Notice } from "../ui";

type Mode = "note" | "email";

const MODES: Segment<Mode>[] = [
  { value: "note", label: "Note", icon: NotePencil },
  { value: "email", label: "Email", icon: EnvelopeSimple },
];

type Props = {
  businessId: string;
  emailTo: string | null;
  emailFrom: string | null;
  /** Email when their message waits for this founder's answer, so the box opens ready to write it. */
  startAs?: Mode;
};

/** The chosen mode, which goes back to Note after each email that leaves. */
function useMode(startAs: Mode, sentAt: number | undefined) {
  const [mode, setMode] = useState(startAs);
  const [seen, setSeen] = useState(sentAt);
  if (sentAt !== seen) {
    setSeen(sentAt);
    if (sentAt) setMode("note");
  }
  return [mode, setMode] as const;
}

function Outcome({ error, done }: { error?: string; done: string }) {
  if (error) return <Notice tone="bad">{error}</Notice>;
  return done ? <Notice tone="good">{done}</Notice> : null;
}

function lastOutcome(sentAt = 0, savedAt = 0) {
  if (!sentAt && !savedAt) return "";
  return sentAt > savedAt ? "Sent." : "Saved.";
}

/**
 * One box to write about a business or to it: a note stays in its events, where the bots read it too, and an email
 * goes to the address given, after one question. With no address only a note can be saved.
 */
export default function WriteBox({ businessId, emailTo, emailFrom, startAs = "note" }: Props) {
  const fieldId = useId();
  const [sent, send] = useFormAction(replyAction.bind(null, businessId), { ok: false } as ReplyState, () => ({ ok: false, error: MAYBE_SENT }));
  const [saved, save] = useFormAction(addNoteAction.bind(null, businessId), { ok: false } as NoteState, () => ({ ok: false, error: NOTHING_SAVED }));
  const [text, setText] = useDraftText(Math.max(sent.sentAt ?? 0, saved.savedAt ?? 0));
  const [chosen, setMode] = useMode(startAs, sent.sentAt);
  const mode = emailTo ? chosen : "note";
  const writing = mode === "email" ? "Write an email" : "Write a note";

  return (
    <form id={`write-${businessId}`} className="flex scroll-mt-6 flex-col gap-3">
      {emailTo && <Segmented label="Note or email" options={MODES} value={mode} onChange={setMode} />}
      {mode === "email" && (
        <p className="text-ink-soft text-sm wrap-break-word">
          To {emailTo}
          {emailFrom && ` from ${emailFrom}`}
        </p>
      )}
      <label htmlFor={fieldId} className="sr-only">
        {writing}
      </label>
      <textarea id={fieldId} name="body" required rows={3} value={text} onChange={(event) => setText(event.target.value)} className={`${controlClass} resize-y`} placeholder={writing} />
      <Outcome error={mode === "email" ? sent.error : saved.error} done={lastOutcome(sent.sentAt, saved.savedAt)} />
      <div className="flex flex-wrap items-start gap-2">
        {mode === "email" ? (
          <ConfirmSubmit
            key={sent.sentAt ?? 0}
            trigger="Send email"
            question={`Send this to ${emailTo}?`}
            confirmLabel="Send"
            formAction={send}
            size="sm"
            icon={<PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />}
          />
        ) : (
          <SubmitButton formAction={save} variant="solid" size="sm" icon={<NotePencil size={16} aria-hidden="true" />}>
            Save note
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
