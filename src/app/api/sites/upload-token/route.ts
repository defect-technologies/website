import { NextResponse, type NextRequest } from "next/server";
import { verifySiteToken } from "@/server/sites/siteKeys";
import { issueUploadToken } from "@/server/sites/uploadToken";

/** A client site passes its editor's upload request here, signed with its own key. */
export async function POST(request: NextRequest) {
  const session = await verifySiteToken(request.headers.get("authorization"), "upload");
  if (!session) return NextResponse.json({ ok: false, message: "Your sign-in has expired. Reload the editor and try again.", issues: [] }, { status: 401 });
  const reply = await issueUploadToken(session, await request.json().catch(() => null), request);
  return NextResponse.json(reply.body, { status: reply.status });
}
