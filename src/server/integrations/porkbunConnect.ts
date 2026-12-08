import "server-only";
import { SignJWT } from "jose";
import { porkbunRecords, type LaunchRecord } from "@/lib/launchRecords";

/**
 * Porkbun's DNS Connect (https://porkbun.com/llms/guides/connect-a-service-to-porkbun-dns): the records go to Porkbun in
 * a JWT signed with our client secret, the owner approves them there, and Porkbun sends them back to the callback. The
 * client ID and secret come from https://porkbun.com/dnsconnect/register once Porkbun approves the application.
 */
const AUTHORIZE_URL = "https://porkbun.com/dnsconnect/authorize";
const REQUEST_LIFETIME_SECONDS = 1800;

export const porkbunConnectReady = () => Boolean(process.env.PORKBUN_DNS_CONNECT_CLIENT_ID && process.env.PORKBUN_DNS_CONNECT_SECRET);

export async function porkbunAuthorizeUrl(domain: string, records: LaunchRecord[], redirectUri: string, state: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const request = await new SignJWT({ domain, records: porkbunRecords(records), redirect_uri: redirectUri, state })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(String(process.env.PORKBUN_DNS_CONNECT_CLIENT_ID))
    .setIssuedAt(now)
    .setExpirationTime(now + REQUEST_LIFETIME_SECONDS)
    .sign(new TextEncoder().encode(String(process.env.PORKBUN_DNS_CONNECT_SECRET)));
  return `${AUTHORIZE_URL}?request=${request}`;
}
