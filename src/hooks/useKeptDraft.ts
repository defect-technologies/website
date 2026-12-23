"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { listFromLines } from "@/lib/research";

/** The drafts of this tab, for a browser that refuses session storage. */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(key: string): string | null {
  try {
    return memory.get(key) ?? window.sessionStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, raw: string | null) {
  if (raw === null) memory.delete(key);
  else memory.set(key, raw);
  try {
    if (raw === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, raw);
  } catch {
    // The draft stays in memory.
  }
  for (const listener of listeners) listener();
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** A text as a save may tidy it: each line trimmed, blank and repeated lines dropped. */
const tidy = (value: unknown) => JSON.stringify(value, (_, part) => (typeof part === "string" ? listFromLines(part).join("\n") : part));

type Draft<Value> = { base: Value; value: Value; sent?: Value };

function parse<Value>(raw: string | null): Draft<Value> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Draft<Value>;
  } catch {
    return null;
  }
}

/** Whether the stored text moved because this tab's save landed, with more typed since it was sent. */
const typedPastSave = <Value,>({ sent, value }: Draft<Value>, stored: Value) => sent !== undefined && tidy(sent) === tidy(stored) && tidy(value) !== tidy(sent);

/**
 * The kept draft, when it was typed over the text that is stored now, or typed after the save that stored it. Any other
 * change of the stored text, such as someone else's edit, leaves it behind.
 */
export function restore<Value>(raw: string | null, stored: Value): { value: Value; rebased: boolean } | null {
  const draft = parse<Value>(raw);
  if (!draft) return null;
  if (same(draft.base, stored)) return { value: draft.value, rebased: false };
  return typedPastSave(draft, stored) ? { value: draft.value, rebased: true } : null;
}

/** A value being edited over a stored one, which stays through a change of tab or a reload until it is saved or given up. */
export function useKeptDraft<Value>(key: string, stored: Value) {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const draft = restore(raw, stored);
  const stale = raw !== null && !draft;
  const value = draft ? draft.value : stored;
  const rebased = draft?.rebased ? JSON.stringify({ base: stored, value }) : null;
  useEffect(() => {
    if (stale) write(key, null);
    else if (rebased) write(key, rebased);
  }, [key, stale, rebased]);
  const setValue = (next: Value) => write(key, JSON.stringify({ base: stored, value: next, sent: parse<Value>(read(key))?.sent }));
  /** Called as a save starts, so that what is typed while it runs outlives it. */
  const markSent = () => {
    if (draft) write(key, JSON.stringify({ base: stored, value, sent: value }));
  };
  const discard = useCallback(() => write(key, null), [key]);
  return { value, setValue, changed: !same(value, stored), markSent, discard };
}
