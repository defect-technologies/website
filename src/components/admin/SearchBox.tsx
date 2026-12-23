"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { SearchHit } from "@/server/search";

const DEBOUNCE_MS = 150;

type Search = { status: "idle" | "searching" | "done" | "failed"; hits: SearchHit[] };
type Answer = { query: string; status: "done" | "failed"; hits: SearchHit[] };

/** Where the search for what is typed now stands. An answer to earlier words is never shown for these. */
export function searchFor(query: string, answer: Answer | null): Search {
  if (query.trim().length < 2) return { status: "idle", hits: [] };
  return answer?.query === query ? answer : { status: "searching", hits: [] };
}

async function fetchHits(query: string, signal: AbortSignal): Promise<SearchHit[]> {
  const response = await fetch(`/api/admin/search?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) throw new Error(`Search answered ${response.status}.`);
  return ((await response.json()) as { hits: SearchHit[] }).hits;
}

function useHits(query: string): Search {
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchHits(query, controller.signal)
        .then((hits) => setAnswer({ query, status: "done", hits }))
        .catch(() => !controller.signal.aborted && setAnswer({ query, status: "failed", hits: [] }));
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return searchFor(query, answer);
}

/** What the list says while it has nothing to choose from. */
function searchWords({ status, hits }: Search): string {
  if (status === "searching") return "Searching";
  if (status === "failed") return "Search didn't work. Try again.";
  return status === "done" && !hits.length ? "No match" : "";
}

const PANEL = "bg-surface shadow-lifted absolute inset-x-0 top-full z-30 mt-1.5 rounded-xl p-1.5 lg:w-96";

/** "/" or ⌘K jumps to the search box from anywhere in the admin, unless you're typing somewhere else. */
function useShortcut(input: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
      const slash = event.key === "/" && !typing;
      const commandK = event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
      if (!slash && !commandK) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [input]);
}

/** Finds a business, or open mail in Inbox, by name, website or email and opens it. */
export default function SearchBox({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const search = useHits(query);
  const { hits } = search;
  const open = hits.length > 0;
  const words = searchWords(search);
  useShortcut(input);

  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    setQuery("");
    input.current?.blur();
    router.push(hit.href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const moves: Record<string, () => void> = {
      ArrowDown: () => setActive((index) => Math.min(index + 1, hits.length - 1)),
      ArrowUp: () => setActive((index) => Math.max(index - 1, 0)),
      Enter: () => go(hits[active]),
      Escape: () => setQuery(""),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  return (
    <div className="relative">
      <label className="bg-surface shadow-card focus-within:ring-ink/30 flex min-h-11 items-center gap-2 rounded-xl px-3 focus-within:ring-2">
        <MagnifyingGlass size={18} className="text-ink-faint shrink-0" aria-hidden="true" />
        <span className="sr-only">Search businesses and inbox</span>
        <input
          ref={input}
          type="search"
          role="combobox"
          autoFocus={autoFocus}
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          placeholder="Search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => window.setTimeout(() => document.activeElement !== input.current && setQuery(""), 150)}
          className="placeholder:text-ink-faint min-w-0 flex-1 bg-transparent text-base outline-none"
        />
        <kbd className="text-ink-faint bg-paper-shade rounded-control hidden px-1.5 text-xs lg:inline">/</kbd>
      </label>
      {open && (
        <ul id={listId} role="listbox" aria-label="Results" className={`${PANEL} max-h-96 overflow-auto`}>
          {hits.map((hit, index) => (
            <li
              key={hit.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => go(hit)}
              onMouseEnter={() => setActive(index)}
              className={`flex cursor-pointer flex-col gap-0.5 rounded-control px-3 py-2 text-sm ${index === active ? "bg-paper-shade" : ""}`}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="truncate font-semibold">{hit.name}</span>
                <span className="text-ink-soft shrink-0">{hit.label}</span>
              </span>
              <span className="text-ink-faint truncate">{hit.where}</span>
            </li>
          ))}
        </ul>
      )}
      <div role="status">{words && <p className={`${PANEL} text-ink-soft px-4 py-3 text-sm`}>{words}</p>}</div>
    </div>
  );
}
