import assert from "node:assert/strict";
import { test } from "node:test";
import { isAutomaticMail } from "./inbound";

test("mail from a no-reply address, a mail system or a DMARC reporter is automatic", () => {
  for (const from of ["noreply@example.com", "no-reply@example.com", "workspace-noreply@example.com", "cloudplatform-noreply@example.com", "dmarcreport@example.com", "MAILER-DAEMON@example.com", "bounces+123@example.com", "donotreply@example.com"]) {
    assert.equal(isAutomaticMail({ from }), true, from);
  }
  assert.equal(isAutomaticMail({ from: "reports@example.com", subject: "[Preview] Report Domain: example.com Submitter: example.net" }), true);
  assert.equal(isAutomaticMail({ from: "reports@example.com", subject: "Report domain: example.com" }), true);
});

test("mail a person wrote is not automatic, also when their domain has such a word", () => {
  assert.equal(isAutomaticMail({ from: "dana@example.com", subject: "Can you build us a site?" }), false);
  assert.equal(isAutomaticMail({ from: "owner@noreply-bakery.example.com" }), false);
  assert.equal(isAutomaticMail({ from: "sam@example.com", subject: "Re: our report" }), false);
});
