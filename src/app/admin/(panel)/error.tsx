"use client";

import ErrorScreen, { type ErrorProps } from "@/components/ErrorScreen";

export default function AdminError(props: ErrorProps) {
  return <ErrorScreen {...props} home={{ href: "/admin", label: "Go to Today" }} />;
}
