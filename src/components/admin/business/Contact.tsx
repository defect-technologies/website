import { isTest } from "@/lib/testBusiness";
import type { ReactNode } from "react";
import { newTextOf } from "@/lib/replyText";
import { theirLatest } from "@/lib/theirLatest";
import type { Business, Message } from "@/server/db/schema";
import { SectionHeading, When } from "../ui";

/** Our side of the last contact, in a line under theirs. */
function OurSide({ last, answered }: { last: Message; answered: boolean }) {
  if (!answered) return <p className="font-medium">Nobody has answered yet.</p>;
  return (
    <p className="text-ink-soft">
      We answered <When date={last.at} />.
    </p>
  );
}

/** The last time each side wrote, with the owner's newest words. An automatic message is nobody's contact. */
export function LastContact({ business, thread }: { business: Business; thread: Message[] }) {
  if (isTest(business)) return null;
  const theirs = theirLatest(thread);
  const last = thread.findLast((message) => message.kind !== "automatic");
  if (!last) return <SectionHeading>Nobody has written yet</SectionHeading>;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading>
        <span>
          {theirs ? business.ownerFirstName || "They" : "We"} wrote <When date={(theirs ?? last).at} />
        </span>
      </SectionHeading>
      {theirs && <blockquote className="line-clamp-5 max-w-[48ch] text-xl leading-snug text-pretty wrap-break-word whitespace-pre-wrap">{newTextOf(theirs.body) || theirs.subject}</blockquote>}
      {theirs ? <OurSide last={last} answered={last !== theirs} /> : <p className="text-ink-soft">They have not written back.</p>}
    </section>
  );
}

const LINK = "decoration-ink/30 hover:decoration-ink focus-visible:outline-ink rounded-control underline underline-offset-4 focus-visible:outline-2";

const Away = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className={`${LINK} max-lg:block max-lg:py-2.5`}>
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

const bare = (address: string) => address.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function waysToReach(business: Business, phone: string): [string, ReactNode][] {
  const ownEmail = business.ownerEmail === business.email ? "" : business.ownerEmail;
  const rows: [string, ReactNode][] = [
    ["Owner", [business.ownerFirstName, ownEmail].filter(Boolean).map((line) => <span key={line} className="block">{line}</span>)],
    ["Email", business.email || "We have no address"],
    ["Phone", phone && <a href={`tel:${phone.replace(/[^+\d]/g, "")}`} className={`${LINK} max-lg:block max-lg:py-2.5`}>{phone}</a>],
    ["Live site", business.siteUrl && <Away href={business.siteUrl}>{bare(business.siteUrl)}</Away>],
    [business.siteUrl ? "Old site" : "Website", business.website !== business.siteUrl && business.website && <Away href={business.website}>{bare(business.website)}</Away>],
    ["Instagram", business.instagram && <Away href={`https://instagram.com/${business.instagram}`}>{business.instagram}</Away>],
  ];
  return rows.filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value)));
}

/** Everything a founder can reach the business by, always in the same order. */
export function Reach({ business, phone }: { business: Business; phone: string }) {
  if (isTest(business)) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading>How to reach them</SectionHeading>
      <dl className="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2">
        {waysToReach(business, phone).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
