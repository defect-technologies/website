/** Where a domain's records are edited, from a part of its nameservers' names. Whole labels, so ns1.surname.com isn't Name.com. */
const DNS_HOSTS: [part: string, name: string][] = [
  [".ns.cloudflare.com.", "Cloudflare"],
  [".domaincontrol.com.", "GoDaddy"],
  [".squarespacedns.com.", "Squarespace"],
  [".googledomains.com.", "Squarespace (formerly Google Domains)"],
  [".wixdns.net.", "Wix"],
  [".wix.com.", "Wix"],
  [".registrar-servers.com.", "Namecheap"],
  [".awsdns-", "Amazon Route 53"],
  [".vercel-dns.com.", "Vercel"],
  [".name.com.", "Name.com"],
  [".hostgator.com.", "HostGator"],
  [".bluehost.com.", "Bluehost"],
  [".dreamhost.com.", "DreamHost"],
  [".ionos.com.", "IONOS"],
  [".ui-dns.", "IONOS"],
  [".1and1.com.", "IONOS"],
  [".1and1-dns.", "IONOS"],
  [".networksolutions.com.", "Network Solutions"],
  [".worldnic.com.", "Network Solutions"],
  [".register.com.", "Register.com"],
  [".siteground.net.", "SiteGround"],
  [".dns-parking.com.", "Hostinger"],
  [".hover.com.", "Hover"],
  [".porkbun.com.", "Porkbun"],
  [".weebly.com.", "Weebly"],
];

const KNOWN = new Set(DNS_HOSTS.map(([, name]) => name));

/** Squarespace and Netlify both use NS1's nameservers. Squarespace sells its domains itself or through Tucows. */
const isSquarespaceOnNs1 = (nameserver: string, registrar: string | null) => nameserver.endsWith(".nsone.net") && /squarespace|tucows/i.test(registrar ?? "");

/** The company whose dashboard holds a domain's records, or its first nameserver when we don't know whose that is. */
export function dnsHostOf(nameservers: string[], registrar: string | null): string | null {
  const [first] = nameservers;
  if (!first) return null;
  if (isSquarespaceOnNs1(first, registrar)) return "Squarespace";
  return DNS_HOSTS.find(([part]) => `.${first}.`.includes(part))?.[1] ?? first;
}

/** The company's name, or null when dnsHostOf could only give a nameserver. */
export const namedHost = (dnsHost: string | null) => (dnsHost && KNOWN.has(dnsHost) ? dnsHost : null);
