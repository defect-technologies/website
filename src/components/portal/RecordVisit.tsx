"use client";

import { useEffect } from "react";
import { setRecording } from "@/lib/analytics";

/** Records the signed-in pages, and stops when the owner leaves or signs out. */
export default function RecordVisit() {
  useEffect(() => {
    setRecording(true);
    return () => setRecording(false);
  }, []);
  return null;
}
