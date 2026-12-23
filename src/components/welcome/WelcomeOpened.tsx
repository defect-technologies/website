"use client";

import { useEffect } from "react";
import { noteWelcomeOpenedAction } from "@/app/welcome/[code]/actions";

/** Tells us a browser showed the welcome page. Mail filters that only fetch the address run no script, so they don't count. */
export default function WelcomeOpened({ code }: { code: string }) {
  useEffect(() => {
    void noteWelcomeOpenedAction(code).catch(() => {});
  }, [code]);
  return null;
}
