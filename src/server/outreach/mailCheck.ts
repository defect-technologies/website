import "server-only";
import { resolveMx } from "node:dns/promises";
import { z } from "zod";
import { domainOf } from "../mail/mime";

const NO_SUCH_MAIL = new Set(["ENOTFOUND", "ENODATA"]);

/** A "null MX" record, with no server name, is how a domain says it takes no mail. */
const takesMail = ({ exchange }: { exchange: string }) => exchange !== "" && exchange !== ".";

const noMailServer = (address: string) => `${address} can't receive email. Its domain has no mail server.`;

async function addressProblem(address: string): Promise<string | null> {
  if (!z.email().safeParse(address).success) return `${address} is not a valid email address.`;
  try {
    return (await resolveMx(domainOf(address))).some(takesMail) ? null : noMailServer(address);
  } catch (error) {
    if (NO_SUCH_MAIL.has((error as NodeJS.ErrnoException).code ?? "")) return noMailServer(address);
    return `Couldn't check that ${address} can receive email. Try again.`;
  }
}

/** Why one of these addresses can't be emailed, or null when each domain has a mail server. */
export async function undeliverableReason(addresses: string[]): Promise<string | null> {
  return (await Promise.all(addresses.map(addressProblem))).find(Boolean) ?? null;
}
