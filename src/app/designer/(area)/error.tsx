"use client";

import ErrorScreen, { type ErrorProps } from "@/components/ErrorScreen";

export default function DesignerError(props: ErrorProps) {
  return <ErrorScreen {...props} home={{ href: "/designer", label: "Go to the designs" }} />;
}
