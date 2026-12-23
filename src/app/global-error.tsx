"use client";

import ErrorScreen, { type ErrorProps } from "@/components/ErrorScreen";
import "./globals.css";

export default function GlobalError(props: ErrorProps) {
  return (
    <html lang="en">
      <body className="antialiased">
        <div className="mx-auto max-w-3xl px-4 py-16">
          <ErrorScreen {...props} home={{ href: "/", label: "Go to the home page" }} />
        </div>
      </body>
    </html>
  );
}
