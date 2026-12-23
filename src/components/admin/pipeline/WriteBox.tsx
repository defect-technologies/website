"use client";

import { NotePencil, PaperPlaneTilt } from "@phosphor-icons/react";
import { useActionState, useEffect, useId, useRef } from "react";
import { replyAction, type ReplyState } from "@/app/admin/(panel)/messages/actions";
import { addNoteAction, type NoteState } from "@/app/admin/(panel)/pipeline/actions";
import { controlClass } from "../fields";
import SubmitButton from "../SubmitButton";
import { Notice } from "../ui";

/**
 * One box to write about a business or to it: a note stays in its events, where the bots read it too, and an email
 * goes to the address given. With no address only a note can be saved.
 */
export default function WriteBox({ businessId, emailTo, emailFrom }: { businessId: string; emailTo: string | null; emailFrom: string | null }) {
  const route = emailFrom ? `${emailTo} from ${emailFrom}` : emailTo;
  const fieldId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [sent, send] = useActionState(replyAction.bind(null, businessId), { ok: false } as ReplyState);
  const [saved, save] = useActionState(addNoteAction.bind(null, businessId), { ok: false } as NoteState);
  const lastDone = Math.max(sent.sentAt ?? 0, saved.savedAt ?? 0);
  useEffect(() => {
    if (lastDone) form.current?.reset();
  }, [lastDone]);
  const error = sent.error ?? saved.error;
  const newest = (sent.sentAt ?? 0) > (saved.savedAt ?? 0) ? "Sent." : "Saved.";

  return (
    <form ref={form} id={`write-${businessId}`} className="flex scroll-mt-6 flex-col gap-3">
      <label htmlFor={fieldId} className="sr-only">
        {emailTo ? `A note, or an email to ${route}` : "A note"}
      </label>
      <textarea id={fieldId} name="body" required rows={3} className={`${controlClass} resize-y`} placeholder={emailTo ? "Write a note or an email" : "Write a note"} />
      {error && <Notice tone="bad">{error}</Notice>}
      {!error && lastDone > 0 && <Notice tone="good">{newest}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {emailTo && (
          <SubmitButton formAction={send} variant="solid" size="sm" icon={<PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />}>
            Send as email
          </SubmitButton>
        )}
        <SubmitButton formAction={save} variant="soft" size="sm" icon={<NotePencil size={16} aria-hidden="true" />}>
          Save as note
        </SubmitButton>
        {emailTo && <span className="text-ink-faint min-w-0 text-sm wrap-break-word">to {route}</span>}
      </div>
    </form>
  );
}
