"use client";

import ErrorScreen, { type ErrorProps } from "@/components/ErrorScreen";

export default function PortalError(props: ErrorProps) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <ErrorScreen {...props} home={{ href: "/portal", label: "Go to your account" }} />
    </div>
  );
}
