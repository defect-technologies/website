import assert from "node:assert/strict";
import { after, test, mock } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

let sent: string[] = [];
let sendFails = false;

mock.module("server-only", { namedExports: {} });
mock.module("./notify", {
  namedExports: {
    emailFounders: async (subject: string) => {
      if (sendFails) throw new Error("Gmail is down");
      sent.push(subject);
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
const { tellFoundersOncePerDay } = await import("./founderNotice");

after(closeDatabase);

test("one email a day for a topic, and a failed send can be tried again", async () => {
  sent = [];
  sendFails = true;
  const error = mock.method(console, "error", () => {});
  await tellFoundersOncePerDay("held", "first", "body");
  error.mock.restore();
  sendFails = false;
  await tellFoundersOncePerDay("held", "second", "body");
  await tellFoundersOncePerDay("held", "third", "body");
  await tellFoundersOncePerDay("other", "fourth", "body");
  assert.deepEqual(sent, ["second", "fourth"]);
});
