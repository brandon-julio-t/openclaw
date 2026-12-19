// Preload for the proof process only: trust the fake WhatsApp root instead of WhatsApp's.
import fs from "node:fs";
import path from "node:path";
import { BAILEYS as DEFAULT_BAILEYS } from "./paths.mjs";
const BAILEYS = process.env.FAKE_WA_BAILEYS || DEFAULT_BAILEYS;
const { WA_CERT_DETAILS } = await import(`${BAILEYS}/lib/Defaults/index.js`);
const keys = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_WA_DIR, "fake-wa-keys.json"), "utf8"));
WA_CERT_DETAILS.PUBLIC_KEY = Buffer.from(keys.root.public, "hex");
