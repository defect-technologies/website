/**
 * Makes the key Domain Connect links are signed with (src/server/integrations/domainConnect.ts).
 *
 *   npx tsx scripts/domain-connect-key.mts <file for the private key>
 *
 * Writes the private key to the file, for the website's DOMAIN_CONNECT_PRIVATE_KEY in Vercel, and prints the TXT
 * records to create at _dcpubkeyv1.defect.tech, where DNS providers read the public key to check each link.
 */
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";

const CHUNK = 200;
const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/domain-connect-key.mts <file for the private key>");
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
const der = publicKey.export({ format: "der", type: "spki" }).toString("base64");
const parts = der.match(new RegExp(`.{1,${CHUNK}}`, "g")) ?? [];
console.log(`Private key written to ${file}. Put its contents in DOMAIN_CONNECT_PRIVATE_KEY, then delete the file.`);
console.log("Create one TXT record per line, each named _dcpubkeyv1 on defect.tech:");
parts.forEach((part, index) => console.log(`p=${index + 1},a=RS256,d=${part}`));
