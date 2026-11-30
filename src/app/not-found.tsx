import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/Button";
import PaintedHeadline from "@/components/PaintedHeadline";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { NOT_FOUND } from "@/content/headlines";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <>
      <SiteNav page="other" />
      <main className="mx-auto flex min-h-[70svh] w-full max-w-6xl flex-col justify-center gap-8 px-4 pt-32 pb-[12vh] sm:px-8">
        <PaintedHeadline as="h1" headline={NOT_FOUND} style={{ fontSize: "clamp(3rem, 10vw, 8rem)" }} />
        <p className="text-ink-soft max-w-[36ch] text-lg leading-relaxed text-pretty">The link may be old or have a typo in it.</p>
        <div>
          <ButtonLink href="/" icon={<ArrowRight size={20} weight="bold" aria-hidden="true" />}>
            Go to the home page
          </ButtonLink>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
