"use client";

import { Funnel, MagnifyingGlass, X } from "@phosphor-icons/react";
import Form from "next/form";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { buttonClasses } from "../Button";

export type FilterSelect = { name: string; label: string; value: string; options: [value: string, label: string][] };

const CONTROL =
  "bg-surface border-ink/15 min-h-9 rounded-control border px-2.5 text-sm text-ink focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ink/20";

type Control = HTMLInputElement | HTMLSelectElement;

const isToggle = (control: Control) => control.type === "checkbox" || control.type === "radio";

/** What the page last rendered for a control, or null for one that this form does not manage. */
function renderedValue(control: Control): string | null {
  if (control instanceof HTMLSelectElement) return control.dataset.rendered ?? null;
  if (control.type === "hidden") return null;
  return isToggle(control) ? String(control.defaultChecked) : control.defaultValue;
}

const currentValue = (control: Control) => (isToggle(control) ? String((control as HTMLInputElement).checked) : control.value);

function setValue(control: Control, value: string) {
  if (isToggle(control)) (control as HTMLInputElement).checked = value === "true";
  else control.value = value;
}

const controlsIn = (form: HTMLFormElement | null) => [...(form?.querySelectorAll<Control>("input, select") ?? [])];

/**
 * A link that changes the filters leaves the browser's controls as they were. So a control is set again when the page
 * renders a new value for it, except one that is being edited. `discardEdits` sets every control again.
 */
function useControlsFollowPage() {
  const form = useRef<HTMLFormElement>(null);
  const lastRendered = useRef(new WeakMap<Control, string>());

  useEffect(() => {
    for (const control of controlsIn(form.current)) {
      const rendered = renderedValue(control);
      if (rendered === null) continue;
      const before = lastRendered.current.get(control);
      lastRendered.current.set(control, rendered);
      if (before === undefined || before === rendered) continue;
      const beingEdited = control === document.activeElement && currentValue(control) !== before;
      if (!beingEdited) setValue(control, rendered);
    }
  });

  const discardEdits = () => {
    for (const control of controlsIn(form.current)) {
      const rendered = renderedValue(control);
      if (rendered !== null) setValue(control, rendered);
    }
  };
  return { form, discardEdits };
}

/**
 * Search (when it has one) and filters that live in the URL, so the page reads them on the server and a
 * filtered view can be linked to. `keep` carries other filters on the page through a
 * submit. Picking from a list applies it at once; the search applies on Enter.
 */
export default function FilterBar({
  action,
  search,
  selects,
  keep = {},
  clearHref,
  children,
}: {
  action: string;
  search?: { name: string; value: string; placeholder: string; label: string };
  selects: FilterSelect[];
  keep?: Record<string, string>;
  clearHref?: string;
  children?: ReactNode;
}) {
  const { form, discardEdits } = useControlsFollowPage();
  return (
    <Form ref={form} action={action} scroll={false} replace className="flex flex-wrap items-center gap-2">
      {Object.entries(keep)
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
      {search && (
        <label className="relative min-w-0 flex-1 basis-40">
          <span className="sr-only">{search.label}</span>
          <MagnifyingGlass size={16} className="text-ink-faint pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" aria-hidden="true" />
          <input type="search" name={search.name} defaultValue={search.value} placeholder={search.placeholder} className={`${CONTROL} w-full pl-8`} />
        </label>
      )}
      {selects.map((select) => (
        <label key={select.name}>
          <span className="sr-only">{select.label}</span>
          <select name={select.name} defaultValue={select.value} data-rendered={select.value} className={CONTROL} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
            {select.options.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {children}
      <button type="submit" title="Apply" className={buttonClasses("soft", "icon", "size-9")}>
        <Funnel size={16} aria-hidden="true" />
        <span className="sr-only">Apply the search and filters</span>
      </button>
      {clearHref && (
        <Link href={clearHref} scroll={false} replace onNavigate={discardEdits} className={buttonClasses("ghost", "sm")}>
          <X size={16} aria-hidden="true" />
          Clear
        </Link>
      )}
    </Form>
  );
}
