import "server-only";
import { del } from "@vercel/blob";
import { and, asc, count, eq } from "drizzle-orm";
import { inspoFolder, MAX_INSPO_PHOTOS } from "@/lib/inspo";
import { record } from "../activity";
import { currentDesigner } from "../auth/designerSession";
import { currentFounder } from "../auth/session";
import { db } from "../db/client";
import { inspoPhotos, type InspoPhoto } from "../db/schema";
import { ownerOf } from "../designers/claims";
import { deciders } from "../designers/people";
import { env } from "../env";
import { inOurStore } from "./pictures";
import { waitingBoardFor } from "./store";

export async function inspoFor(businessId: string): Promise<InspoPhoto[]> {
  return (await db()).select().from(inspoPhotos).where(eq(inspoPhotos.businessId, businessId)).orderBy(asc(inspoPhotos.createdAt));
}

/** The photos as the runner gets them, in the order they were added, with who added each one by name. */
export async function inspoForRunner(businessId: string): Promise<{ url: string; note: string; by: string }[]> {
  const [photos, nameOf] = await Promise.all([inspoFor(businessId), deciders()]);
  return photos.map((photo) => ({ url: photo.url, note: photo.note, by: nameOf(photo.addedBy).name }));
}

/**
 * Who may add and remove a lead's inspo photos: a founder on any lead, and a designer on a lead that is theirs, or
 * one whose designs wait and that no designer has taken. Returns their email, or null.
 */
export async function inspoEditor(businessId: string): Promise<string | null> {
  const founder = await currentFounder();
  if (founder) return founder.email;
  const designer = await currentDesigner();
  if (!designer) return null;
  const owner = await ownerOf(businessId);
  if (owner) return owner === designer.id ? designer.email : null;
  return (await waitingBoardFor(businessId)) ? designer.email : null;
}

export function isInspoUpload(url: string, businessId: string): boolean {
  return inOurStore(url, inspoFolder(businessId));
}

export async function saveInspo(photo: { businessId: string; url: string; size: number }, by: string): Promise<void> {
  const [row] = await (await db()).select({ total: count() }).from(inspoPhotos).where(eq(inspoPhotos.businessId, photo.businessId));
  if ((row?.total ?? 0) >= MAX_INSPO_PHOTOS) {
    await del(photo.url, { token: env.brandFilesToken() });
    throw new Error(`A lead can have ${MAX_INSPO_PHOTOS} inspo photos. Remove one first.`);
  }
  await (await db()).insert(inspoPhotos).values({ ...photo, addedBy: by });
  await record(by, "added an inspo photo", { businessId: photo.businessId });
}

export async function noteInspo(id: string, businessId: string, note: string): Promise<void> {
  await (await db()).update(inspoPhotos).set({ note }).where(and(eq(inspoPhotos.id, id), eq(inspoPhotos.businessId, businessId)));
}

export async function removeInspo(id: string, businessId: string, by: string): Promise<void> {
  const [removed] = await (await db())
    .delete(inspoPhotos)
    .where(and(eq(inspoPhotos.id, id), eq(inspoPhotos.businessId, businessId)))
    .returning();
  if (!removed) return;
  await del(removed.url, { token: env.brandFilesToken() });
  await record(by, "removed an inspo photo", { businessId, detail: removed.note });
}
