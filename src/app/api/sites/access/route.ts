import { NextResponse, type NextRequest } from "next/server";
import { editorRecording } from "@/server/sites/editorRecording";
import { mayEdit } from "@/server/sites/access";
import { clientSite } from "@/server/sites/clientSites";
import { verifySiteToken } from "@/server/sites/siteKeys";

/** A client site asks whether the person signed in to its editor may still edit it, and whether we may record them there. */
export async function POST(request: NextRequest) {
  const session = await verifySiteToken(request.headers.get("authorization"), "editor-access");
  if (!session) return NextResponse.json({ allowed: false }, { status: 401 });
  const site = await clientSite(session.site);
  if (!site || !(await mayEdit(site, session.email))) return NextResponse.json({ allowed: false });
  return NextResponse.json({ allowed: true, recording: await editorRecording(site, session.email) });
}
