import type { ReactNode } from "react";

export default function SectionHeading({ children, id, as: Heading = "h2" }: { children: ReactNode; id?: string; as?: "h1" | "h2" }) {
  return (
    <Heading id={id} className="font-display text-ink text-5xl leading-[0.95] font-black text-balance sm:text-6xl">
      {children}
    </Heading>
  );
}
