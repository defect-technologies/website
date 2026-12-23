import { MAX_NOTE_TEXT } from "@/lib/review";

/** Says that a note has reached its length, since a full field or a full dictation just stops taking words. */
export default function NoteLimit({ text, className = "" }: { text: string; className?: string }) {
  if (text.length < MAX_NOTE_TEXT) return null;
  return (
    <p role="status" className={`text-warn text-sm font-medium ${className}`}>
      This note is full ({MAX_NOTE_TEXT.toLocaleString("en-US")} characters).
    </p>
  );
}
