import "server-only";
import { takeSlots } from "../attempts";
import { db } from "../db/client";
import { inboundRequests, type InboundRequest } from "../db/schema";
import { tellFoundersOncePerDay } from "../flags/founderNotice";
import { requestLink } from "./requests";

export type HeldEntry = Pick<InboundRequest, "source" | "email" | "name" | "businessName" | "website" | "about" | "subject" | "body" | "ipHash">;

const HELD_CAP = { bucket: "held", limit: 100, minutes: 24 * 60 };

/** Spam catches share one email a day. A person over a limit was promised an answer, so each one sends its own. */
const NOTICES = {
  caught: { topic: () => "held", subject: "A form was held for review" },
  overLimit: { topic: (id: string) => `held-limit|${id}`, subject: "Someone is waiting for your answer" },
};

/** Keeps a form the site would not act on by itself, for a founder to look at. False when the day has no room left. */
export async function holdForReview(entry: Partial<HeldEntry> & Pick<HeldEntry, "source" | "email">, reason: string, cause: keyof typeof NOTICES): Promise<boolean> {
  if (!(await takeSlots([HELD_CAP])).ok) return false;
  const [held] = await (await db())
    .insert(inboundRequests)
    .values({ ...entry, kind: "held", status: "open", reason })
    .returning({ id: inboundRequests.id });
  const { topic, subject } = NOTICES[cause];
  await tellFoundersOncePerDay(topic(held.id), subject, `${reason}. See it in the inbox: ${requestLink(held.id)}`);
  return true;
}
