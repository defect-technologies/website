"use client";

import { useEffect, useState } from "react";
import type { ReviewResult } from "@/server/review/verdicts";

/** The last thing the review page had to say. A passing one is about a moment, such as the preview still connecting. */
export type ReviewNotice = ReviewResult & { passing?: boolean };

const PASSING_MS = 5000;

export type NoticeEvent = "talked-or-typed" | "connected" | "waited";

/** Talking or typing moves on from any notice. Connecting and waiting only clear one about the moment. */
export function noticeAfter(notice: ReviewNotice | null, event: NoticeEvent): ReviewNotice | null {
  return notice && (event === "talked-or-typed" || notice.passing) ? null : notice;
}

/** The notice to show. `words` is whatever changes when the founder talks or types. */
export function useReviewNotice({ connected, words }: { connected: boolean; words: string }) {
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  const [seen, setSeen] = useState({ connected, words });
  if (seen.connected !== connected || seen.words !== words) {
    setSeen({ connected, words });
    if (seen.words !== words) setNotice((current) => noticeAfter(current, "talked-or-typed"));
    if (connected && !seen.connected) setNotice((current) => noticeAfter(current, "connected"));
  }
  useEffect(() => {
    if (!notice?.passing) return;
    const timer = window.setTimeout(() => setNotice((current) => noticeAfter(current, "waited")), PASSING_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice] as const;
}
