import { ArrowClockwise } from "@phosphor-icons/react/dist/ssr";
import { buttonClasses } from "../Button";
import SectionHeading from "./SectionHeading";

/** Shown when Stripe can't yet say the payment went through. The link is a full page load, so Stripe is asked again. */
export default function ConfirmingPayment({ checkAgainHref }: { checkAgainHref: string }) {
  return (
    <section className="flex flex-col items-start gap-6">
      <SectionHeading as="h1">We&rsquo;re confirming your payment</SectionHeading>
      <p className="text-ink-soft max-w-[44ch] text-xl leading-relaxed text-pretty">Please don&rsquo;t pay again. This can take up to half an hour, and we&rsquo;ll email you once it&rsquo;s through.</p>
      <a href={checkAgainHref} className={buttonClasses("solid")}>
        <ArrowClockwise size={20} weight="bold" aria-hidden="true" />
        Check again
      </a>
      <p className="text-ink-soft text-lg text-pretty">
        Questions? Write to{" "}
        <a href="mailto:hello@defect.tech" className="text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4">
          hello@defect.tech
        </a>
        .
      </p>
    </section>
  );
}
