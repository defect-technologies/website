import Link from "next/link";
import { env } from "@/server/env";

/** Who is selling, and what a payment can be refunded for, restating the Terms' refund section. */
export default function SellerDetails() {
  const address = env.businessStreetAddress();
  return (
    <div className="text-ink-soft flex flex-col gap-2 text-sm text-pretty">
      <p>
        Defect Technologies, a California general partnership
        {address && <span className="block">{address}</span>}
      </p>
      <p>
        Cancel anytime from your portal. Fees already paid aren&rsquo;t refunded, except where{" "}
        <Link href="/terms" className="decoration-ink/30 hover:decoration-ink underline underline-offset-4">
          our Terms
        </Link>{" "}
        or the law require it.
      </p>
    </div>
  );
}
