"use client";

import type { ReactNode } from "react";
import { ConfirmForm } from "./ConfirmSubmit";

type Props = { action: (form: FormData) => Promise<void>; id: string; label: string; confirmLabel: string; icon?: ReactNode; warning?: string };

/** A warning needs its own lines, so it opens over the row's item and not only over the row. */
const OVERLAY = {
  row: "absolute inset-y-0 right-2 justify-center pl-2",
  warned: "shadow-card absolute -right-1 bottom-0 z-10 w-max min-w-[calc(100%+--spacing(2))] rounded-xl p-2",
};

/** A row's button (an icon, or its confirm label as text) that asks once before acting, for changes that move what's owed. */
export default function ConfirmRowButton({ action, id, label, confirmLabel, icon, warning }: Props) {
  return (
    <ConfirmForm
      action={action}
      fields={{ id }}
      trigger={icon ?? confirmLabel}
      triggerLabel={label}
      triggerVariant="ghost"
      size={icon ? "icon" : "sm"}
      variant="danger"
      cancelLabel="Keep"
      align="end"
      confirmLabel={confirmLabel}
      question={warning ?? <span className="sr-only">{label}?</span>}
      className={`bg-surface ${warning ? OVERLAY.warned : OVERLAY.row}`}
    />
  );
}
