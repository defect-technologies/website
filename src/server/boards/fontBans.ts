import "server-only";
import { asc } from "drizzle-orm";
import type { NoteReading } from "@/lib/noteReading";
import { db } from "../db/client";
import { fontBans } from "../db/schema";

/** A ban as site-kit reads it from lead/font-bans.json. */
export type FontBanFile = { family: string; role: "heading" | "body" | null; why: string };

/** Records the fonts a note banned. A font already banned in that role keeps its first ban. Returns the families banned. */
export async function banFontsIn(reading: NoteReading | null, by: string, boardId: string): Promise<string[]> {
  const banned = (reading?.items ?? []).flatMap((item) => (item.kind === "ban" && item.font ? [{ ...item.font, words: item.words }] : []));
  if (!banned.length) return [];
  await (await db())
    .insert(fontBans)
    .values(banned.map((ban) => ({ family: ban.family, role: ban.role, words: ban.words, by, boardId })))
    .onConflictDoNothing();
  return banned.map((ban) => ban.family);
}

/** Every ban, oldest first, in the shape site-kit reads. `nameOf` turns the email that banned it into a name. */
export async function fontBanFile(nameOf: (email: string) => string): Promise<FontBanFile[]> {
  const rows = await (await db()).select().from(fontBans).orderBy(asc(fontBans.createdAt));
  return rows.map((row) => ({ family: row.family, role: row.role ?? null, why: `${nameOf(row.by)}: "${row.words}"` }));
}
