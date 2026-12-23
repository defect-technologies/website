import "server-only";
import { takeSlots } from "../attempts";
import { db } from "../db/client";
import { inboundRequests, type InboundRequest } from "../db/schema";
import { tellFoundersOncePerDay } from "../flags/founderNotice";
import { requestLink } from "./requests";

export type HeldEntry = Pick<InboundRequest, "source" | "email" | "name" | "businessName" | "website" | "about" | "subject" | "body" | "ipHash">;

const HELD_CAP = { bucket: "held", limit: 100, minutes: 24 * 60 };

/** Keeps a form the site would not act on by itself, for a founder to look at. False when the day has no room left. */
export async function holdForReview(entry: Partial<HeldEntry> & Pick<HeldEntry, "source" | "email">, reason: string): Promise<boolean> {
  if (!(await takeSlots([HELD_CAP])).ok) return false;
  const [held] = await (await db())
    .insert(inboundRequests)
    .values({ ...entry, kind: "held", status: "open", reason })
    .returning({ id: inboundRequests.id });
  await tellFoundersOncePerDay("held", "A form was held for review", `${reason}. See it in the inbox: ${requestLink(held.id)}`);
  return true;
}
