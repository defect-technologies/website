"use client";

import { X } from "@phosphor-icons/react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { businessPath } from "@/lib/adminPaths";
import { MOVED_COOKIE, MOVED_PATH } from "@/lib/moved";
import { buttonClasses } from "../../Button";
import { MOVED_LAYER } from "../layers";
import { Card } from "../ui";

function forget() {
  document.cookie = `${MOVED_COOKIE}=; path=${MOVED_PATH}; max-age=0`;
}

/** Holds the word on a business that just moved. It goes when a founder dismisses it or opens the business, where the page says the same. */
export default function MovedCard({ id, mark, children }: { id: string; mark: string; children: ReactNode }) {
  const pathname = usePathname();
  const openInPipeline = useSearchParams().get("b");
  const opened = pathname === businessPath(id) || openInPipeline === id;
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (opened) forget();
  }, [opened, mark]);
  if (opened || dismissed === mark) return null;
  const dismiss = () => {
    forget();
    setDismissed(mark);
  };
  return (
    <Card as="section" aria-label="The business you just moved" className={`flex items-start gap-3 p-4 sm:p-5 ${MOVED_LAYER}`}>
      <div role="status" className="min-w-0 flex-1">
        {children}
      </div>
      <button type="button" onClick={dismiss} className={buttonClasses("ghost", "icon")}>
        <X size={18} aria-hidden="true" />
        <span className="sr-only">Dismiss</span>
      </button>
    </Card>
  );
}
