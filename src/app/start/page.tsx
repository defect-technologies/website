import type { Metadata } from "next";
import Link from "next/link";
import { pageAddress } from "@/lib/seo";
import PaintedHeadline from "@/components/PaintedHeadline";
import RequestForm from "@/components/RequestForm";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { CONVERSATION } from "@/content/headlines";

export const metadata: Metadata = {
  title: "Request a website",
  description: "Tell us about your business and we'll build it a new website. If you like it, it's $79 a month to keep it live. We usually make the changes you send the same business day.",
  ...pageAddress("/start"),
};

/** The home page's conversation opens with this question; here the visitor answers it. */
const QUESTION = CONVERSATION[0];

export default function StartPage() {
  return (
    <>
      <SiteNav page="start" />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 pt-32 pb-[16vh] sm:px-8">
        <PaintedHeadline as="h1" headline={QUESTION} style={{ fontSize: "clamp(min(2.5rem, 11vw), 8vw, 6.5rem)" }} />
        <RequestForm />
        <p className="text-ink-soft -mt-6 w-full self-end lg:max-w-[34rem]">
          Rather talk first?{" "}
          <Link href="/call" prefetch={false} className="text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4">
            Book a 30-minute call
          </Link>
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
