"use client";

import { ArrowClockwise } from "@phosphor-icons/react";
import { useEffect } from "react";
import { reportBrowserError } from "@/lib/browserErrors";
import { Button, ButtonLink } from "./Button";
import EmptyState from "./admin/EmptyState";

export type ErrorProps = { error: unknown; retry: () => void };

type Props = ErrorProps & { home: { href: string; label: string } };

/** What a page shows when it throws. It never prints the error's own words. */
export default function ErrorScreen({ error, retry, home }: Props) {
  useEffect(() => {
    console.error(error);
    reportBrowserError(error);
  }, [error]);
  return (
    <div role="alert">
      <EmptyState
        heading
        title="This page didn't load"
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="solid" onClick={retry} icon={<ArrowClockwise size={18} weight="bold" aria-hidden="true" />}>
              Try again
            </Button>
            <ButtonLink href={home.href} variant="soft">
              {home.label}
            </ButtonLink>
          </div>
        }
      >
        What you did may not be saved. Try again, or email hello@defect.tech.
      </EmptyState>
    </div>
  );
}
