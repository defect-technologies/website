import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { inspoFolder, INSPO_TYPE, MAX_INSPO_BYTES } from "@/lib/inspo";
import { inspoEditor } from "@/server/boards/inspo";
import { env } from "@/server/env";

/**
 * Hands the browser of a founder, or of a designer allowed on the lead, a one-time token to upload one inspo photo
 * straight to Blob, into that lead's folder.
 */
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      token: env.brandFilesToken(),
      onBeforeGenerateToken: async (pathname) => {
        const leadId = pathname.split("/")[1] ?? "";
        if (!/^[0-9a-f-]{36}$/i.test(leadId) || !pathname.startsWith(inspoFolder(leadId))) throw new Error("That upload isn't for a lead we have.");
        if (!(await inspoEditor(leadId))) throw new Error("Sign in first, as a founder or as this business's designer.");
        return { allowedContentTypes: [INSPO_TYPE], maximumSizeInBytes: MAX_INSPO_BYTES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The upload couldn't start." }, { status: 400 });
  }
}
