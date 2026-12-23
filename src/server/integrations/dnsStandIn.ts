/** Stands in for the public DNS resolver in tests: answers from a table keyed "name TYPE", and no records for anything else. */
const TYPE_CODES = { A: 1, AAAA: 28, CNAME: 5, MX: 15, NS: 2, TXT: 16 } as const;

export type Zone = Record<string, string[]>;

export function isDnsLookup(url: URL): boolean {
  return url.host === "cloudflare-dns.com";
}

export function dnsAnswer(url: URL, zone: Zone): Response {
  const name = url.searchParams.get("name") ?? "";
  const type = url.searchParams.get("type") as keyof typeof TYPE_CODES;
  const answers = (zone[`${name} ${type}`] ?? []).map((data) => ({ name, type: TYPE_CODES[type], data }));
  return Response.json({ Status: 0, Answer: answers });
}
