import type { ReactNode } from "react";
import PhoneTools from "./PhoneTools";

/** The top of a tab's page: its name, what belongs beside it, and on a phone the Search and Settings buttons. */
export default function PageTop({ title, children, settings = true }: { title: string; children?: ReactNode; settings?: boolean }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <h1 className="font-display text-4xl leading-none font-black sm:text-5xl">{title}</h1>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {children}
        <PhoneTools settings={settings} />
      </div>
    </header>
  );
}
