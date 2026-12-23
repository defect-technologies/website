/**
 * Which replies ask us to stop.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newTextOf, optOutReading } from "./replyText";

const CASES: Record<string, string[]> = {
  opt_out: [
    "STOP",
    "Please stop",
    "Remove us",
    "Don't email me again",
    "Don’t email me again",
    "opt out",
    "No thanks.",
    "Thanks but no thanks",
    "but no thanks",
    "Please no thanks",
    "No thanks please",
    "No, thank you",
    "Not Interested",
    "Please take me off your list and do not contact me again",
    "Please unsubscribe me from the monthly report.",
    "Hi Boris,\nplease remove me.\nThanks,\nDana Smith",
    "stop\n\nSent from my iPhone",
    "no thanks\n\nOn Tue, Nov 3, 2026 at 9:00 AM Boris <boris@example.com>\nwrote:\n> Hi there",
  ],
  doubt: ["No thanks needed, you nailed it! How do I pay?", "I am not interested in the blue, can you make it green?"],
  none: [
    "Sounds great, send it.\n\nFrom: Boris\nSent: Tuesday\nSubject: your site\n\nThis is a sales email from Defect Technologies.\nReply \"no thanks\" and we won't email again.",
    "Yes please\n________________________________\nNot interested? Reply \"no thanks\" and we won't email again.",
    "How do I sign up?",
  ],
};

describe("optOutReading", () => {
  for (const [reading, bodies] of Object.entries(CASES)) {
    for (const body of bodies) {
      it(`reads ${JSON.stringify(body.slice(0, 50))} as ${reading}`, () => assert.equal(optOutReading(body), reading));
    }
  }

  it("reads a very long reply quickly", () => {
    const long = [`a${" ".repeat(200_000)}b`, "please ".repeat(50_000), "reply no thanks ".repeat(20_000)];
    const started = performance.now();
    for (const body of long) optOutReading(body);
    assert.ok(performance.now() - started < 3000);
  });

  it("reads only the sender's new words", () => {
    assert.equal(newTextOf("Yes\n\n-- \nDana\nRemove me"), "Yes");
  });
});
