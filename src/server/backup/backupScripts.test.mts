/**
 * The two checks the private backup job runs: which photos it saves, and when a shrunken table stops it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { recordCounts, shrunk } from "../../../scripts/backup/counts.mjs";
import { photoPath, photoUrls, savePhotos } from "../../../scripts/backup/photos.mjs";

const folder = await mkdtemp(join(tmpdir(), "backup-scripts-"));
after(() => rm(folder, { recursive: true, force: true }));

const STORE = "https://abc123.public.blob.vercel-storage.com";

test("photo addresses are found in nested JSON text, once each, on our store's sites folder only", () => {
  const document = JSON.stringify({ hero: { src: `${STORE}/sites/acme/a.jpg?download=1` }, html: `url(${STORE}/sites/acme/b.png)`, nested: JSON.stringify({ src: `${STORE}/sites/acme/a.jpg` }) });
  const others = `https://evil.example/sites/acme/c.jpg ${STORE}/brand/acme/logo.png http://abc123.public.blob.vercel-storage.com/sites/acme/d.jpg`;
  assert.deepEqual(photoUrls([document, others]), [`${STORE}/sites/acme/a.jpg`, `${STORE}/sites/acme/b.png`]);
});

test("a path that leaves the sites folder is rejected", () => {
  assert.equal(photoPath("/out", `${STORE}/sites/acme/a%20b.jpg`), "/out/sites/acme/a b.jpg");
  for (const path of ["/sites/../../etc/passwd", "/sites/%2e%2e/%2e%2e/x", "/sites/..", "/sites/%zz"]) assert.equal(photoPath("/out", `${STORE}${path}`), null, path);
});

test("a gone photo is only counted, a saved one is not fetched again, and any other failure is counted as failed", async () => {
  const asked: string[] = [];
  const fetchImpl = (async (url: string) => {
    asked.push(url);
    return new Response("bytes", { status: url.endsWith("gone.jpg") ? 404 : url.endsWith("broken.jpg") ? 500 : 200 });
  }) as unknown as typeof fetch;
  const urls = ["gone", "broken", "fine"].map((name) => `${STORE}/sites/acme/${name}.jpg`);
  const out = join(folder, "photos");
  assert.deepEqual(await savePhotos(out, urls, fetchImpl), { saved: 1, kept: 0, gone: 1, rejected: 0, failed: 1 });
  assert.deepEqual(await readdir(join(out, "sites", "acme")), ["fine.jpg"]);
  asked.length = 0;
  assert.equal((await savePhotos(out, urls, fetchImpl)).kept, 1);
  assert.equal(asked.length, 2);
});

test("an emptied or halved table fails, and a small table may shrink", () => {
  const previous = { businesses: 40, messages: 100, expenses: 3, client_sites: 2 };
  assert.deepEqual(shrunk(previous, { businesses: 19, messages: 50, expenses: 2, client_sites: 0 }), ["businesses", "client_sites"]);
  assert.deepEqual(shrunk({}, { businesses: 0 }), []);
});

test("a failed run keeps the last good counts, unless the smaller ones are accepted", async () => {
  const path = join(folder, "counts.json");
  assert.deepEqual(await recordCounts(path, { messages: 100 }), []);
  assert.deepEqual(await recordCounts(path, { messages: 0 }), ["messages"]);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { messages: 100 });
  assert.deepEqual(await recordCounts(path, { messages: 0 }, true), []);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { messages: 0 });
  await writeFile(path, "not json");
  await assert.rejects(recordCounts(path, { messages: 1 }));
});
