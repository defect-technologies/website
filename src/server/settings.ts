import "server-only";
import { cache } from "react";
import { DEFAULT_SETTINGS, type OutreachSettings } from "@/lib/emailTemplate";
import { db } from "./db/client";
import { settings } from "./db/schema";

const OUTREACH_KEY = "outreach";

/**
 * Every stored setting. A page shows several kinds of settings, and the table is a few rows, so a page reads all of it
 * one time. Outside a page (an action, a route) nothing is kept: each call reads the table again.
 */
const storedSettings = cache(async () => (await db()).select({ key: settings.key, value: settings.value }).from(settings));

/** What is stored under one key, or nothing when it was never saved. */
export async function storedSetting<Value>(key: string): Promise<Partial<Value>> {
  const row = (await storedSettings()).find((stored) => stored.key === key);
  return (row?.value as Partial<Value>) ?? {};
}

export async function outreachSettings(): Promise<OutreachSettings> {
  return { ...DEFAULT_SETTINGS, ...(await storedSetting<OutreachSettings>(OUTREACH_KEY)) };
}

export async function saveOutreachSettings(value: OutreachSettings, updatedBy: string) {
  const now = new Date();
  await (await db())
    .insert(settings)
    .values({ key: OUTREACH_KEY, value, updatedBy, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedBy, updatedAt: now } });
}

/** Changes some of the outreach settings and keeps the rest as they are. */
export async function updateOutreachSettings(patch: Partial<OutreachSettings>, updatedBy: string): Promise<OutreachSettings> {
  const value = { ...(await outreachSettings()), ...patch };
  await saveOutreachSettings(value, updatedBy);
  return value;
}
