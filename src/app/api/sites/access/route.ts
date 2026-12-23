import { NextResponse, type NextRequest } from "next/server";
import { mayEdit } from "@/server/sites/access";
import { clientSite } from "@/server/sites/clientSites";
import { verifySiteToken } from "@/server/sites/siteKeys";

/** A client site asks whether the person signed in to its editor may still edit it. */
export async function POST(request: NextRequest) {
  const session = await verifySiteToken(request.headers.get("authorization"), "editor-access");
  if (!session) return NextResponse.json({ allowed: false }, { status: 401 });
  const site = await clientSite(session.site);
  return NextResponse.json({ allowed: Boolean(site && (await mayEdit(site, session.email))) });
}
