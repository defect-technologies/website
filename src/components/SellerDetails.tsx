import Link from "next/link";
import { MAILING_ADDRESS } from "@/lib/seo";

/** Who is selling, and what a payment can be refunded for, restating the Terms' refund section. */
export default function SellerDetails() {
  return (
    <div className="text-ink-soft flex flex-col gap-2 text-sm text-pretty">
      <p>
        Defect Technologies, a California general partnership
        <span className="block">{MAILING_ADDRESS}</span>
      </p>
      <p>
        Cancel anytime from your portal. If it&rsquo;s your first subscription, you can ask for your first payment back within 7 days of paying. Other payments aren&rsquo;t refunded unless{" "}
        <Link href="/terms" className="decoration-ink/30 hover:decoration-ink underline underline-offset-4">
          our Terms
        </Link>{" "}
        or the law require it.
      </p>
    </div>
  );
}
