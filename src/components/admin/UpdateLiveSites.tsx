"use client";

import { ArrowsClockwise } from "@phosphor-icons/react";
import { createContext, use, useState, type ReactNode } from "react";
import { updateLiveSitesAction } from "@/app/admin/(panel)/sites/live/actions";
import type { Relaunch } from "@/server/runner/relaunch";
import ConfirmButton from "./ConfirmButton";
import { Card, KeyValue, SectionHeading } from "./ui";

const Outcome = createContext<[Relaunch | null, (result: Relaunch) => void]>([null, () => {}]);

/** Holds what the update did, so the button can sit at the page's top and the list below it. */
export function LiveSiteUpdate({ children }: { children: ReactNode }) {
  return <Outcome value={useState<Relaunch | null>(null)}>{children}</Outcome>;
}

export function UpdateLiveSitesButton() {
  const [result, setResult] = use(Outcome);
  if (result) return null;
  const update = async () => {
    try {
      setResult(await updateLiveSitesAction());
    } catch {
      return { error: "Couldn't update the sites. Reload the page and try again." };
    }
  };
  return (
    <ConfirmButton
      label="Update all live sites"
      icon={<ArrowsClockwise size={16} weight="bold" aria-hidden="true" />}
      variant="soft"
      warning="This launches each site again that is safe to update."
      confirmLabel="Update sites"
      onConfirm={update}
    />
  );
}

export function UpdateLiveSitesResult() {
  const [result] = use(Outcome);
  return (
    <div role="status">
      {result && (
        <Card className="grid gap-6 p-5 md:grid-cols-2">
          <section className="flex flex-col gap-3">
            <SectionHeading count={result.queued.length}>Queued to update</SectionHeading>
            <ul className="flex flex-col gap-2 text-sm">
              {result.queued.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-3">
            <SectionHeading count={result.skipped.length}>Left as they are</SectionHeading>
            <KeyValue rows={result.skipped.map(({ name, why }) => [name, why])} />
          </section>
        </Card>
      )}
    </div>
  );
}
