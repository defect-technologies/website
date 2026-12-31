"use client";

import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buttonClasses } from "../../Button";
import SearchBox from "../SearchBox";

/** Search on a page whose top has no room for the box, and on a phone, where no sidebar holds it. The box opens over the top of the page. */
export default function SearchButton({ className = "", variant = "soft", size = "icon" }: { className?: string; variant?: "soft" | "plain"; size?: "icon" | "icon-lg" }) {
  const [searching, setSearching] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setSearching(false);
    opener.current?.focus();
  };
  return (
    <>
      <button ref={opener} type="button" onClick={() => setSearching(true)} aria-expanded={searching} className={buttonClasses(variant, size, className)}>
        <MagnifyingGlass size={18} aria-hidden="true" />
        <span className="sr-only">Search businesses and inbox</span>
      </button>
      {searching &&
        createPortal(
          <div role="dialog" aria-label="Search" className="bg-paper shadow-lifted fixed inset-x-0 top-0 z-50 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
            <div className="mx-auto flex max-w-xl items-center gap-2">
              <div className="min-w-0 flex-1">
                <SearchBox autoFocus onLeave={close} />
              </div>
              <button type="button" onClick={close} className={buttonClasses("soft", "icon-lg")}>
                <X size={18} aria-hidden="true" />
                <span className="sr-only">Close search</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
