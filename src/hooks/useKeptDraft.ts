"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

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

/** The kept draft, when it was typed over the text that is stored now. A save or someone else's edit leaves it behind. */
export function restore<Value>(raw: string | null, stored: Value): { value: Value } | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as { base: Value; value: Value };
    return same(draft.base, stored) ? { value: draft.value } : null;
  } catch {
    return null;
  }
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
  useEffect(() => {
    if (stale) write(key, null);
  }, [key, stale]);
  const value = draft ? draft.value : stored;
  const setValue = (next: Value) => write(key, JSON.stringify({ base: stored, value: next }));
  const discard = useCallback(() => write(key, null), [key]);
  return [value, setValue, !same(value, stored), discard] as const;
}
