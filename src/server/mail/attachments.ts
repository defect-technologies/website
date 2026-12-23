import "server-only";
import { put } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { attachmentRecords, type Attachment } from "@/lib/attachments";
import { ownerOfStage } from "@/lib/bots";
import { brandFolder, MAX_BRAND_FILE_BYTES, MAX_BRAND_FILES } from "@/lib/brandFiles";
import { raiseFlag } from "../bots/flags";
import { ownerOf } from "../bots/ownerApproval";
import { db } from "../db/client";
import { messages, type Mailbox } from "../db/schema";
import { env } from "../env";
import { brandFileCount, saveBrandFile } from "../leads/brandFiles";
import { cardName } from "./founderCards";
import { downloadAttachment, type IncomingAttachment, type IncomingEmail } from "./gmail";
import type { Lead } from "./received";

const SITE_PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];

type Arrival = { mailbox: Mailbox; email: IncomingEmail; lead: Lead };

const isSitePhoto = (file: IncomingAttachment) => SITE_PHOTO_TYPES.includes(file.type) && file.size <= MAX_BRAND_FILE_BYTES;

async function copyToBrandFiles({ mailbox, email, lead }: Arrival, file: IncomingAttachment): Promise<string> {
  const bytes = await downloadAttachment(mailbox, email.gmailId, file.attachmentId);
  const name = file.name.replace(/[/\\]+/g, "-");
  const { url } = await put(`${brandFolder(lead.id)}${name}`, bytes, { access: "public", addRandomSuffix: true, contentType: file.type, token: env.brandFilesToken() });
  await saveBrandFile({ businessId: lead.id, url, name, contentType: file.type, size: file.size }, "mail sync");
  return url;
}

/** The address of the saved copy, or nothing when the site can't use the file or saving it failed. */
async function savedCopy(arrival: Arrival, file: IncomingAttachment): Promise<Attachment> {
  if (!isSitePhoto(file) || (await brandFileCount(arrival.lead.id)) >= MAX_BRAND_FILES) return file;
  try {
    return { ...file, savedUrl: await copyToBrandFiles(arrival, file) };
  } catch (error) {
    console.error("[mail] saving an emailed file", error);
    return file;
  }
}

async function askAboutUnsaved({ lead }: Arrival, unsaved: Attachment[]) {
  const bot = ownerOfStage(lead.stage);
  if (!bot || !unsaved.length) return;
  await raiseFlag(bot, lead.id, {
    headline: `${cardName(lead)} emailed a file the site can't use yet`,
    needs: "decision",
    ask: "Open the email. Add the file under Brand files, or say what to tell them.",
    options: ["Added, make the change", "Ask them for a JPEG or PNG"],
    fixer: "either",
    topic: "site-change",
    urgent: false,
    details: `Not saved: ${unsaved.map((file) => file.name).join(", ")}`,
    link: new URL(`/admin/inbox?view=all&b=${lead.id}`, env.siteUrl()).toString(),
  });
}

async function keepFiles(arrival: Arrival) {
  const { email } = arrival;
  const verified = email.senderCheck === "passed";
  const files: Attachment[] = [];
  for (const file of email.attachments) files.push(verified ? await savedCopy(arrival, file) : file);
  await (await db()).update(messages).set({ attachments: attachmentRecords(files) }).where(eq(messages.gmailId, email.gmailId));
  await askAboutUnsaved(arrival, files.filter((file) => !file.savedUrl));
}

/**
 * A paying owner's photos go to their brand files, where builds and the bots find them; a founder hears about
 * anything else they send. A failure here never stops the mail sync.
 */
export async function keepClientFiles(arrival: Arrival) {
  const { email, lead } = arrival;
  if (!email.attachments.length || !["paid", "live"].includes(lead.stage)) return;
  try {
    if (email.from !== (await ownerOf(lead)).trim().toLowerCase()) return;
    await keepFiles(arrival);
  } catch (error) {
    console.error("[mail] keeping a client's files", error);
  }
}
