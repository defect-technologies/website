"use client";

import { GearSix, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useState } from "react";
import { buttonClasses, Button } from "../../Button";
import SearchBox from "../SearchBox";
import { SETTINGS_HREF } from "./tabs";
import AdminLink from "@/components/admin/shell/AdminLink";

/** Search and Settings on a phone, where no sidebar holds them. Search opens its box below the page's title. */
export default function PhoneTools({ settings = true }: { settings?: boolean }) {
  const [searching, setSearching] = useState(false);
  return (
    <div className="flex flex-col items-end gap-3 lg:hidden">
      <div className="flex items-center gap-2">
        <Button size="sm" aria-expanded={searching} onClick={() => setSearching((open) => !open)} icon={searching ? <X size={16} aria-hidden="true" /> : <MagnifyingGlass size={16} aria-hidden="true" />}>
          {searching ? "Close" : "Search"}
        </Button>
        {settings && (
          <AdminLink href={SETTINGS_HREF} className={buttonClasses("soft", "sm")}>
            <GearSix size={16} aria-hidden="true" />
            Settings
          </AdminLink>
        )}
      </div>
      {searching && (
        <div className="w-[calc(100vw-2rem)] max-w-md sm:w-96">
          <SearchBox autoFocus />
        </div>
      )}
    </div>
  );
}
