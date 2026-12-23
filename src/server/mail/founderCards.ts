import "server-only";
import type { FlagTopic } from "@/lib/flags";
import { raiseFlag } from "../bots/flags";
import type { Business } from "../db/schema";
import { env } from "../env";

type About = Pick<Business, "id" | "businessName">;

/** Short enough that a headline around it stays under the 80 characters a card allows. */
export const cardName = ({ businessName }: About) => businessName.slice(0, 30).trim();

type Ask = { headline: string; ask: string; details: string; topic?: FlagTopic; urgent?: boolean };

/** The one way a founder hears that something about a business needs a person's answer. An urgent card emails both. */
export async function askFounder(business: About, { headline, ask, details, topic = "client-waiting", urgent = true }: Ask) {
  const link = new URL(`/admin/inbox?view=all&b=${business.id}`, env.siteUrl()).toString();
  await raiseFlag("overseer", business.id, { headline, ask, details, topic, urgent, needs: "fix", options: [], fixer: "either", link });
}
