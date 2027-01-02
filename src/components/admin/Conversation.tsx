import { WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { gmailLink } from "@/lib/attachments";
import { optOutReading } from "@/lib/replyText";
import { sentByLine } from "@/lib/senders";
import { isClient } from "@/lib/stages";
import { theirLatest } from "@/lib/theirLatest";
import type { Business, Mailbox, Message } from "@/server/db/schema";
import { domainOf } from "@/server/mail/mime";
import { replyPlan } from "@/server/mail/route";
import MessageFiles from "./MessageFiles";
import { OptOutButton, ReplyBox } from "./ThreadControls";
import { ArmChip, Card, Notice, StageChip, StatusMark, When } from "./ui";

function blockTone(message: Message) {
  if (message.kind === "automatic") return "bg-paper-shade/60 text-ink-soft mr-6 sm:mr-12";
  return message.direction === "out" ? "bg-paper-shade/60 ml-6 sm:ml-12" : "bg-surface shadow-card mr-6 sm:mr-12";
}

function authorOf(message: Message, business: Business) {
  if (message.kind === "automatic") return "Automatic message";
  return message.direction === "out" ? sentByLine(message.sentBy) : business.businessName;
}

/** Where Gmail holds the email, when its inbox is still connected. */
function gmailUrlOf(message: Message, mailboxes: Mailbox[]) {
  const mailbox = mailboxes.find(({ id }) => id === message.mailboxId);
  return mailbox && message.gmailId ? gmailLink(mailbox.email, message.gmailId) : null;
}

function MessageBlock({ message, business, gmailUrl }: { message: Message; business: Business; gmailUrl: string | null }) {
  return (
    <article className={`flex flex-col gap-2 rounded-2xl p-4 ${blockTone(message)}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="flex flex-wrap items-center gap-x-3">
          <span className="font-semibold">{authorOf(message, business)}</span>
          {message.senderCheck === "unverified" && <StatusMark icon={WarningCircle} tone="warn" label="Sender not verified" detail="Google couldn't confirm this address sent it." />}
        </span>
        <span className="text-ink-faint">
          {message.direction === "out" ? `to ${message.toAddress}` : message.fromAddress}, <When date={message.at} />
        </span>
      </header>
      {message.body && <p className="leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>}
      <MessageFiles files={message.attachments} gmailUrl={gmailUrl} />
    </article>
  );
}

/** One business's emails, newest first, with the reply box on top. The heading is left out where the page already names the business. */
export default function Conversation({ business, thread, mailboxes, heading = true }: { business: Business; thread: Message[]; mailboxes: Mailbox[]; heading?: boolean }) {
  const suggestOptOut = readsLikeOptOut(business, thread);
  const { to, mailbox } = replyPlan(business, thread, mailboxes);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        {heading && (
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="heading-card">
              <Link href={`/admin/business/${business.id}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-ink">
                {business.businessName}
              </Link>
            </h2>
            <StageChip stage={business.stage} />
            <ArmChip arm={business.priceArm} />
          </div>
        )}
        {business.stage !== "opted_out" && !isClient(business) && <OptOutButton businessId={business.id} domain={domainOf(business.email)} suggested={suggestOptOut} />}
      </header>
      {suggestOptOut && <Notice tone="warn">Their last message sounds like a no. Mark them opted out?</Notice>}
      {business.stage === "opted_out" ? (
        <Notice tone="bad">They opted out, so you can&apos;t email them.</Notice>
      ) : (
        <Card className="p-4">
          <ReplyBox key={business.id} businessId={business.id} to={to} from={mailbox?.email ?? null} />
        </Card>
      )}
      <Thread business={business} thread={thread} mailboxes={mailboxes} />
    </div>
  );
}

/** The emails alone, newest first: the latest reply at the top and the first cold email at the bottom. */
export function Thread({ business, thread, mailboxes }: { business: Business; thread: Message[]; mailboxes: Mailbox[] }) {
  return (
    <ol className="flex flex-col gap-3" aria-label="Emails, newest first">
      {[...thread].reverse().map((message) => (
        <li key={message.id}>
          <MessageBlock message={message} business={business} gmailUrl={gmailUrlOf(message, mailboxes)} />
        </li>
      ))}
    </ol>
  );
}

/** Whether a prospect's last email reads like a no, so the page can offer to mark them opted out. */
export function readsLikeOptOut(business: Business, thread: Message[]): boolean {
  if (isClient(business)) return false;
  const lastIncoming = theirLatest(thread);
  return Boolean(lastIncoming && optOutReading(lastIncoming.body) !== "none") && business.stage !== "opted_out";
}
