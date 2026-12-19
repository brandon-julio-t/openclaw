// The Baileys copy the checkout under test loads (REPO=<openclaw checkout>, default: two levels up).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const repo = process.env.REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const BAILEYS = fs.realpathSync(path.join(repo, "extensions/whatsapp/node_modules/baileys"));
