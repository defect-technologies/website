import assert from "node:assert/strict";
import { test } from "node:test";
import { connectResultOf } from "./domainConnectResult";
import { porkbunRecords, templateCall, type LaunchRecord } from "./launchRecords";

// What site-kit's promote reports for a bare domain (packages/kit/src/ops/vercel.ts), here Black Heron Labs' domain.
const BARE: LaunchRecord[] = [
  { host: "blackheronlabs.com", type: "A", name: "@", value: "76.76.21.21" },
  { host: "www.blackheronlabs.com", type: "CNAME", name: "www", value: "cname.vercel-dns.com" },
];
// G Studio's launch of Dec 2026, at a subdomain, with the ownership check Vercel asked for.
const G_STUDIO: LaunchRecord[] = [
  { host: "g-studio.defect.tech", name: "g-studio", type: "CNAME", value: "cname.vercel-dns.com" },
  { host: "g-studio.defect.tech", name: "_vercel", type: "TXT", value: "vc-domain-verify=g-studio.defect.tech,b528bcfca357ac84702d" },
];

test("a bare domain's records are the template's site group", () => {
  assert.deepEqual(templateCall("blackheronlabs.com", BARE), { groups: ["site"], variables: {} });
});

test("an ownership check Vercel asks for is applied with its own group and token", () => {
  const check: LaunchRecord = { host: "www.blackheronlabs.com", type: "TXT", name: "_vercel", value: "vc-domain-verify=www.blackheronlabs.com,b528bcfca357ac84702d" };
  assert.deepEqual(templateCall("blackheronlabs.com", [...BARE, check]), { groups: ["site", "verify-www"], variables: { verifywww: "www.blackheronlabs.com,b528bcfca357ac84702d" } });
});

test("records the template can't make exactly leave the owner to add them by hand", () => {
  assert.equal(templateCall("g-studio.defect.tech", G_STUDIO), null);
  assert.equal(templateCall("blackheronlabs.com", BARE.slice(0, 1)), null);
  assert.equal(templateCall("blackheronlabs.com", [...BARE, { host: "blackheronlabs.com", type: "TXT", name: "@", value: "google-site-verification=x" }]), null);
});

test("Porkbun gets every record, and the bare domain's A record replaces the old website's", () => {
  assert.deepEqual(porkbunRecords(BARE), [
    { type: "A", host: "@", content: "76.76.21.21", ttl: 3600, replace: true },
    { type: "CNAME", host: "www", content: "cname.vercel-dns.com", ttl: 3600 },
  ]);
});

test("a callback reads the same from Porkbun and from Domain Connect providers", () => {
  assert.equal(connectResultOf({ status: "applied" }), "sent");
  assert.equal(connectResultOf({}), "sent");
  assert.equal(connectResultOf({ status: "partial" }), "partial");
  assert.equal(connectResultOf({ status: "denied", error: "access_denied" }), "denied");
  assert.equal(connectResultOf({ error: "access_denied" }), "denied");
  assert.equal(connectResultOf({ status: "error", error: "domain_not_in_account" }), "wrong-account");
  assert.equal(connectResultOf({ error: "server_error" }), "failed");
  assert.equal(connectResultOf({ status: "error", error: "invalid_records" }), "failed");
});
