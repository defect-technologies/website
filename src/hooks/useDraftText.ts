import { useState } from "react";

/** The text of a box that React must not reset. It empties only when `doneAt` moves on to a later success. */
export function useDraftText(doneAt = 0) {
  const [text, setText] = useState("");
  const [clearedAt, setClearedAt] = useState(doneAt);
  if (doneAt > clearedAt) {
    setClearedAt(doneAt);
    setText("");
  }
  return [text, setText] as const;
}
