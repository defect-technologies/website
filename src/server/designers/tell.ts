import "server-only";
import type { TurnEmail } from "@/lib/turnEmails";
import { env } from "../env";
import { deliver } from "../mail/outbox";
import { STUDIO_NAME, studioMailboxId } from "../onboarding/welcome";
import { runnerSettings } from "../runner/settings";
import { ownerOf } from "./claims";
import { designerById } from "./people";

/** The designer who took the business, while they may still sign in. */
async function claimantOf(businessId: string) {
  const designer = await designerById((await ownerOf(businessId)) ?? "");
  return designer && !designer.deactivatedAt ? designer : null;
}

/**
 * Emails the designer who took a business that it waits for them, unless the "something waits" emails are switched off.
 * It never throws: the runner's report that led here has to be kept whether or not the email goes out.
 */
export async function tellDesigner(businessId: string, compose: (siteUrl: string) => TurnEmail): Promise<void> {
  try {
    const designer = (await runnerSettings()).tellFounders ? await claimantOf(businessId) : null;
    if (!designer) return;
    const email = compose(env.siteUrl());
    await deliver((from) => ({ from: { name: STUDIO_NAME, email: from?.email ?? "outbox@dev.localhost" }, to: designer.email, ...email }), await studioMailboxId());
  } catch (error) {
    console.error("[runner] tell the designer", error);
  }
}
