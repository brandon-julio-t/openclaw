// Creates the fake WhatsApp trust root, a TLS cert for the fake media hosts and a linked-device
// auth dir for a made-up account (+15550000001). Nothing here is a real WhatsApp identity.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BAILEYS } from "./paths.mjs";
const { Curve } = await import(`${BAILEYS}/lib/Utils/crypto.js`);
const { initAuthCreds } = await import(`${BAILEYS}/lib/Utils/auth-utils.js`);
const { BufferJSON } = await import(`${BAILEYS}/lib/Utils/generics.js`);
const dir = process.argv[2];
const authDir = process.argv[3];
fs.mkdirSync(dir, { recursive: true });
const root = Curve.generateKeyPair();
fs.writeFileSync(path.join(dir, "fake-wa-keys.json"), JSON.stringify({ root: { private: root.private.toString("hex"), public: root.public.toString("hex") } }));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=fake-wa-media",
  "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", path.join(dir, "media.key"), "-out", path.join(dir, "media.crt")], { stdio: "ignore" });
if (authDir) {
  fs.mkdirSync(authDir, { recursive: true });
  const creds = initAuthCreds();
  creds.me = { id: "15550000001:7@s.whatsapp.net", name: "Proof Gateway" };
  creds.registered = true;
  creds.platform = "web";
  fs.writeFileSync(path.join(authDir, "creds.json"), JSON.stringify(creds, BufferJSON.replacer));
}
console.log("setup ok", dir, authDir ?? "");
