/**
 * A domain counts as connected only when nothing on it still reaches the old website, and a move that would disturb
 * email is noticed.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { VERCEL_A, type LaunchRecord } from "@/lib/launchRecords";
import { dnsAnswer, type Zone } from "./dnsStandIn";

mock.module("server-only", { namedExports: {} });

let zone: Zone = {};
let failing = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => (failing ? new Response("", { status: 500 }) : dnsAnswer(new URL(String(input)), zone))) as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

const { connected, emailCheck, oldRecords, snapshot } = await import("./domainRecords");

const APEX: LaunchRecord = { host: "acme.com", type: "A", name: "@", value: VERCEL_A };
const OLD = "203.0.113.9";

beforeEach(() => {
  zone = {};
  failing = false;
});

test("an old address beside ours is not connected", async () => {
  zone = { "acme.com A": [VERCEL_A, OLD] };
  assert.equal(await connected([APEX]), false);
  zone = { "acme.com A": [VERCEL_A] };
  assert.equal(await connected([APEX]), true);
});

test("an AAAA address left behind is not connected", async () => {
  zone = { "acme.com A": [VERCEL_A], "acme.com AAAA": ["2001:db8::1"] };
  assert.equal(await connected([APEX]), false);
});

const atRisk: [string, Zone, string[]][] = [
  ["mail delivered to the bare domain", { "acme.com MX": ["10 acme.com."] }, []],
  ["a mail host that is an alias of the website", { "acme.com MX": ["10 mail.acme.com."], "mail.acme.com CNAME": ["acme.com."] }, []],
  ["an SPF record that trusts the website's address", { "acme.com MX": ["1 smtp.google.com."], "acme.com TXT": ['"v=spf1 +a include:_spf.google.com ~all"'] }, []],
  ["no MX record while the owner's address is on the domain", {}, ["owner@acme.com"]],
];

for (const [name, records, contacts] of atRisk) {
  test(`${name} is at risk`, async () => {
    zone = { "acme.com A": [OLD], ...records };
    const { check, reasons } = await emailCheck("acme.com", contacts);
    assert.equal(check, "at-risk");
    assert.match(reasons[0], new RegExp(OLD.replaceAll(".", "\\.")));
  });
}

test("mail kept elsewhere is safe", async () => {
  zone = { "acme.com A": [OLD], "acme.com MX": ["1 smtp.google.com."], "acme.com TXT": [`"v=spf1 a " "ip4:${OLD} ~all"`] };
  assert.equal((await emailCheck("acme.com", ["owner@acme.com"])).check, "safe");
  zone = { "acme.com A": [OLD], "acme.com MX": ["0 ."] };
  assert.equal((await emailCheck("acme.com", ["owner@acme.com"])).check, "safe");
});

test("a lookup that fails leaves the answer unknown", async () => {
  failing = true;
  assert.equal((await emailCheck("acme.com", [])).check, "unknown");
  assert.equal(await snapshot("acme.com"), null);
});

test("what still points at the old website is listed", async () => {
  zone = { "acme.com A": [OLD, VERCEL_A], "acme.com AAAA": ["2001:db8::1"], "www.acme.com CNAME": ["ghs.example.net."] };
  assert.deepEqual(await oldRecords("acme.com"), [
    { type: "A", name: "@", value: OLD },
    { type: "AAAA", name: "@", value: "2001:db8::1" },
    { type: "CNAME", name: "www", value: "ghs.example.net" },
  ]);
  zone = { "www.acme.com CNAME": ["cname.vercel-dns.com."] };
  assert.deepEqual(await oldRecords("acme.com"), []);
});

test("the snapshot keeps the records, and isn't taken once the domain points at us", async () => {
  zone = { "acme.com A": [OLD], "acme.com MX": ["10 mail.acme.com."] };
  assert.match((await snapshot("acme.com"))!, /^# acme\.com .+\nacme\.com A 203\.0\.113\.9\nacme\.com MX 10 mail\.acme\.com$/);
  zone = { "acme.com A": [VERCEL_A] };
  assert.equal(await snapshot("acme.com"), null);
});

test("an SPF record that lists the old address stays safe after the website moves to ours", async () => {
  zone = { "acme.com A": [VERCEL_A], "acme.com MX": ["1 smtp.google.com."], "acme.com TXT": [`"v=spf1 +a +mx ip4:${OLD} ~all"`] };
  assert.equal((await emailCheck("acme.com", ["owner@acme.com"])).check, "safe");
});
