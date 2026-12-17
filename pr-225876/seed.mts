import path from "node:path";
const { chromium } = await import(path.join(process.env.OC!, "node_modules/playwright/index.mjs"));
const [ask, reply] = process.argv.slice(2);
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 900, height: 700 } })).newPage();
await p.goto("http://127.0.0.1:38931/chat#token=proof-token");
const c = p.locator(".agent-chat__composer-combobox textarea").first(); await c.waitFor({ timeout: 60000 });
await c.fill(ask!); await p.getByRole("button", { name: "Send message", exact: true }).click();
try { await p.getByText(reply!, { exact: true }).last().waitFor({ timeout: 40000 }); await p.waitForTimeout(4000); console.log("ok", ask); }
catch { console.log("no reply shown:", JSON.stringify((await p.locator("body").innerText()).slice(-600))); }
await b.close();
