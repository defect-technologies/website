import assert from "node:assert/strict";
import { test, mock } from "node:test";

mock.module("server-only", { namedExports: {} });

const { callEvent } = await import("./calendar");

test("the calendar invite holds no text the visitor typed, apart from their address", () => {
  const typed = "http://typed.example";
  const setup = { mailbox: {} as never, calendars: ["founder@defect.example"] };
  const event = callEvent(setup, { start: Date.UTC(2026, 10, 30, 18), email: "pat@bakery.example", name: typed, business: typed, note: typed });
  assert.ok(!JSON.stringify(event).includes(typed));
  assert.deepEqual(event.attendees, [{ email: "pat@bakery.example" }, { email: "founder@defect.example" }]);
});
