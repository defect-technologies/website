import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { OPENING_END, OPENING_ENDERS, OPENING_LIMIT_MS, OPENING_PATIENCE_MS, OPENING_SEEN_KEY, SHORTEST_OPENING_MS, openingGateScript, openingPace } from "./openingGate";

interface Visit {
  hash?: string;
  scrollY?: number;
  arrival?: string;
  reducedMotion?: boolean;
  seen?: boolean;
  storageBlocked?: boolean;
}

function visit({ hash = "", scrollY = 0, arrival = "navigate", reducedMotion = false, seen = false, storageBlocked = false }: Visit = {}) {
  const hero = Object.assign(new EventTarget(), { dataset: {} as { opening?: string; openingDeadline?: string } });
  const stored = new Map<string, string>(seen ? [[OPENING_SEEN_KEY, "1"]] : []);
  const timers = new Map<number, () => void>();
  const listeners = new Map<string, (event: { type: string }) => void>();
  const fetched: string[] = [];
  runInNewContext(openingGateScript(["/a.webp"]), {
    location: { hash },
    scrollY,
    Event,
    performance: { now: () => 100, getEntriesByType: () => [{ type: arrival }] },
    matchMedia: () => ({ matches: reducedMotion }),
    sessionStorage: {
      getItem(key: string) {
        if (storageBlocked) throw new Error("blocked");
        return stored.get(key) ?? null;
      },
      setItem: (key: string, value: string) => stored.set(key, value),
    },
    Image: class {
      set src(value: string) {
        fetched.push(value);
      }
    },
    setTimeout: (run: () => void, after: number) => {
      timers.set(after, run);
      return after;
    },
    clearTimeout: (timer: number) => timers.delete(timer),
    addEventListener: (type: string, listener: (event: { type: string }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string, listener: (event: { type: string }) => void) => listeners.get(type) === listener && listeners.delete(type),
    document: { currentScript: { parentElement: hero } },
  });
  return { hero, stored, timers, listeners, fetched };
}

test("a first visit holds the hero back, fetches the paint and is remembered", () => {
  const { hero, stored, fetched } = visit();
  assert.equal(hero.dataset.opening, "waiting");
  assert.equal(stored.get(OPENING_SEEN_KEY), "1");
  assert.deepEqual(fetched, ["/a.webp"]);
});

for (const [name, details] of Object.entries<Visit>({
  "a checkout link": { hash: "#checkout" },
  "a restored scroll position": { scrollY: 400 },
  "a reload": { arrival: "reload" },
  "going back": { arrival: "back_forward" },
  "reduced motion": { reducedMotion: true },
  "a second visit in the session": { seen: true },
  "blocked storage": { storageBlocked: true },
})) {
  test(`${name} shows the finished hero and fetches nothing`, () => {
    const { hero, fetched } = visit(details);
    assert.equal(hero.dataset.opening, undefined);
    assert.deepEqual(fetched, []);
  });
}

test("a hero whose opening has not started in time shows itself", () => {
  const { hero, timers } = visit();
  timers.get(OPENING_PATIENCE_MS)?.();
  assert.equal(hero.dataset.opening, undefined);
});

for (const phase of ["painting", "settling", "landed"]) {
  test(`an opening stuck at ${phase} is finished at the limit, but not before`, () => {
    const { hero, timers } = visit();
    hero.dataset.opening = phase;
    timers.get(OPENING_PATIENCE_MS)?.();
    assert.equal(hero.dataset.opening, phase);
    timers.get(OPENING_LIMIT_MS)?.();
    assert.equal(hero.dataset.opening, "done");
  });
}

test("everything a visitor does ends the opening, waiting or playing, except the resize phones send while loading", () => {
  for (const type of OPENING_ENDERS) {
    const waiting = visit();
    waiting.listeners.get(type)?.({ type });
    assert.equal(waiting.hero.dataset.opening, type === "resize" ? "waiting" : undefined, type);

    const playing = visit();
    playing.hero.dataset.opening = "painting";
    playing.listeners.get(type)?.({ type });
    assert.equal(playing.hero.dataset.opening, "done", type);
  }
});

test("ending leaves no timers, listeners or deadline behind", () => {
  const { hero, timers, listeners } = visit();
  assert.equal(Number(hero.dataset.openingDeadline), 100 + OPENING_LIMIT_MS);
  assert.equal(timers.size, 2);
  assert.equal(listeners.size, OPENING_ENDERS.length);
  hero.dispatchEvent(new Event(OPENING_END));
  assert.equal(timers.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(hero.dataset.openingDeadline, undefined);
});

test("a late opening plays faster to end on time, and a very late one does not play", () => {
  assert.equal(openingPace(2500, 2400), 1);
  assert.equal(openingPace(2000, 2400), 1.2);
  assert.notEqual(openingPace(SHORTEST_OPENING_MS, 2400), null);
  assert.equal(openingPace(SHORTEST_OPENING_MS - 1, 2400), null);
  assert.equal(openingPace(Number(undefined), 2400), null);
});
