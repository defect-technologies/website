import type { Metadata } from "next";
import { NEVER_RECORDED } from "@/lib/measuredVisit";
import { titleTemplate } from "@/lib/pageTitle";
import { Geist_Mono } from "next/font/google";

const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: { default: "Designer", template: titleTemplate("designer", "defect.tech") },
  robots: { index: false, follow: false },
};

export default function DesignerRoot({ children }: { children: React.ReactNode }) {
  return <div className={`${mono.variable} ${NEVER_RECORDED} min-h-svh`}>{children}</div>;
}
