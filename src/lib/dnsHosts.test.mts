/**
 * Which company a domain's nameservers belong to, so the owner is sent to the right place to change its settings.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDED_HOSTS } from "@/content/dnsGuides";
import { dnsHostOf, namedHost } from "./dnsHosts";

test("a nameserver names its company", () => {
  const cases: [string, string][] = [
    ["ns41.domaincontrol.com", "GoDaddy"],
    ["ada.ns.cloudflare.com", "Cloudflare"],
    ["ns-1536.awsdns-00.co.uk", "Amazon Route 53"],
    ["ns1045.ui-dns.org", "IONOS"],
    ["ns1.dns-parking.com", "Hostinger"],
    ["ns1.name.com", "Name.com"],
  ];
  for (const [nameserver, host] of cases) assert.equal(dnsHostOf([nameserver], null), host);
});

test("a name that only ends like a company's isn't theirs", () => {
  assert.equal(dnsHostOf(["ns1.surname.com"], null), "ns1.surname.com");
  assert.equal(namedHost("ns1.surname.com"), null);
  assert.equal(dnsHostOf([], null), null);
});

test("NS1's nameservers are Squarespace's only when Squarespace or its reseller sold the domain", () => {
  assert.equal(dnsHostOf(["dns1.p05.nsone.net"], "Tucows Domains Inc."), "Squarespace");
  assert.equal(dnsHostOf(["dns1.p05.nsone.net"], "GoDaddy.com, LLC"), "dns1.p05.nsone.net");
  assert.equal(dnsHostOf(["dns1.p05.nsone.net"], null), "dns1.p05.nsone.net");
});

test("every company with written steps is one we can recognise", () => {
  for (const host of GUIDED_HOSTS) assert.equal(namedHost(host), host);
});
