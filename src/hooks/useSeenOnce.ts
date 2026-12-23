import { useEffect, useState, type RefObject } from "react";

/** "unknown" until the browser has looked, then "away" until the element is mostly on screen. */
type Sighting = "unknown" | "away" | "seen";

/** Settles on "seen" the first time the element is mostly on screen. */
export function useSighting(target: RefObject<Element | null>, enabled: boolean, threshold = 0.45) {
  const [sighting, setSighting] = useState<Sighting>("unknown");
  const seen = sighting === "seen";

  useEffect(() => {
    const element = target.current;
    if (!enabled || !element || seen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setSighting(entries.some((entry) => entry.isIntersecting) ? "seen" : "away");
      },
      { threshold },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [target, enabled, seen, threshold]);

  return sighting;
}

/** Turns true the first time the element is mostly on screen, and stays true. */
export function useSeenOnce(target: RefObject<Element | null>, enabled: boolean, threshold = 0.45) {
  return useSighting(target, enabled, threshold) === "seen";
}
