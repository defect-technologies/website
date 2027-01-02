"use client";

import { useEffect } from "react";
import { setRecordingAgreed } from "@/lib/analytics";

/** Records the signed-in pages for someone who agreed, and stops when they leave, sign out or change their mind. */
export default function RecordIfAgreed({ agreed }: { agreed: boolean }) {
  useEffect(() => {
    setRecordingAgreed(agreed);
    return () => setRecordingAgreed(false);
  }, [agreed]);
  return null;
}
