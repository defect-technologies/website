"use client";

import { Check, CircleNotch } from "@phosphor-icons/react";
import { useId, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { saveSettingAction, type SettingName, type SettingResult } from "@/app/admin/(panel)/settings/actions";
import { useKeptDraft } from "@/hooks/useKeptDraft";
import { Button } from "../../Button";
import { attempt } from "@/lib/attempt";
import { controlClass } from "../fields";
import Switch from "../Switch";
import { Notice } from "../ui";

/** Saves one setting and keeps what the server said, so a refused value shows why next to its control. */
function useSetting(name: SettingName) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SettingResult | null>(null);
  const save = (value: string | boolean, { before, saved }: { before?: () => void; saved?: () => void } = {}) =>
    startTransition(async () => {
      before?.();
      const answer = await attempt(() => saveSettingAction(name, value), { ok: false, message: "Not saved. Check your connection and try again." });
      setResult(answer);
      if (answer.ok) saved?.();
    });
  return { pending, result, save };
}

function Problem({ result }: { result: SettingResult | null }) {
  if (!result || result.ok) return null;
  return (
    <Notice tone="bad" className="mt-1">
      {result.message}
    </Notice>
  );
}

/** Shows that a value is being saved, then that it was. Nothing shows for a value nobody changed. */
function Saved({ pending, result }: { pending: boolean; result: SettingResult | null }) {
  if (pending) return <CircleNotch size={16} weight="bold" className="text-ink-faint animate-spin motion-reduce:animate-none" aria-label="Saving" />;
  if (result?.ok) return <Check size={16} weight="bold" className="text-good" aria-label="Saved" />;
  return <span className="size-4" aria-hidden="true" />;
}

const ROW = "flex min-h-12 items-center justify-between gap-4";

/** A switch that saves the moment it is changed. Its label is at the left and the switch at the right, like every row of a block. */
export function SettingSwitch({ name, label, checked }: { name: SettingName; label: string; checked: boolean }) {
  const { pending, result, save } = useSetting(name);
  const [on, setOn] = useOptimistic(checked);
  // The new state is read now: by the time the save starts, React has put the box back to what it was.
  const change = (next: boolean) => save(next, { before: () => setOn(next) });
  return (
    <div>
      <div className="flex items-center gap-2">
        <Switch label={label} checked={on} onChange={(event) => change(event.target.checked)} className="min-h-12 min-w-0 flex-1 flex-row-reverse justify-between [&>span:last-child]:font-normal" />
        <Saved pending={pending} result={result} />
      </div>
      <Problem result={result} />
    </div>
  );
}

type NumberProps = { name: SettingName; label: string; value: number; min: number; max: number; step?: number; unit?: string };

/** A number that saves when the field is left or Enter is pressed, if it changed. */
export function SettingNumber({ name, label, value, min, max, step = 1, unit }: NumberProps) {
  const id = useId();
  const { pending, result, save } = useSetting(name);
  const [text, setText] = useState(String(value));
  const [saved, setSaved] = useState(String(value));
  const commit = () => {
    if (text === saved || text.trim() === "") return;
    save(text, { saved: () => setSaved(text) });
  };
  return (
    <div>
      <div className={ROW}>
        <label htmlFor={id} className="min-w-0 flex-1 text-base text-pretty">
          {label}
        </label>
        <span className="flex shrink-0 items-center gap-2">
          <Saved pending={pending} result={result} />
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), event.currentTarget.blur())}
            className={`${controlClass} h-10 w-20 py-1 text-right tabular-nums`}
          />
          {unit && <span className="text-ink-soft w-4 text-sm">{unit}</span>}
        </span>
      </div>
      <Problem result={result} />
    </div>
  );
}

type TextProps = { name: SettingName; label: ReactNode; value: string; rows?: number; placeholder?: string; inputMode?: "url" | "text" };

/** Text that shows a Save button once it differs from what is stored: a list with one item on each line, or one line. */
export function SettingText({ name, label, value, rows = 1, placeholder, inputMode = "text" }: TextProps) {
  const id = useId();
  const { pending, result, save } = useSetting(name);
  const { value: text, setValue: setText, markSent } = useKeptDraft(`setting:${name}`, value);
  // The server may tidy a text into what was already stored, so what was last sent counts as saved too.
  const [sent, setSent] = useState<string | null>(null);
  const changed = text.trim() !== value.trim() && text !== sent;
  const commit = () => {
    markSent();
    save(text, { saved: () => setSent(text) });
  };
  const edit = (next: string) => {
    setSent(null);
    setText(next);
  };
  const shared = { id, value: text, placeholder, className: `${controlClass} ${rows > 1 ? "resize-y leading-relaxed" : ""}` };
  return (
    <div className="flex flex-col gap-1.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-ink-soft text-sm font-medium">
          {label}
        </label>
        <Saved pending={pending} result={result} />
      </div>
      {rows > 1 ? (
        <textarea {...shared} rows={rows} onChange={(event) => edit(event.target.value)} />
      ) : (
        <input {...shared} type="text" inputMode={inputMode} onChange={(event) => edit(event.target.value)} onKeyDown={(event) => event.key === "Enter" && changed && (event.preventDefault(), commit())} />
      )}
      {changed && (
        <Button size="sm" variant="solid" className="w-fit" onClick={commit} disabled={pending}>
          Save
        </Button>
      )}
      <Problem result={result} />
    </div>
  );
}
