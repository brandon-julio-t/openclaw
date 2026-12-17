import path from "node:path";
const { chromium } = await import(path.join(process.env.OC!, "node_modules/playwright/index.mjs"));
const stage = process.argv[2]!; const out = process.env.PROOF_OUT!;
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark", timezoneId: "UTC", locale: "en-US" })).newPage();
await p.goto("http://127.0.0.1:38931/chat#token=proof-token");
for (const pass of ["open", "reload"]) {
  if (pass === "reload") await p.reload();
  await p.getByText("Nightly summary: 12 checks passed.", { exact: true }).last().waitFor({ timeout: 60000 });
  await p.waitForTimeout(2000);
  const scripts = await p.evaluate(() => [...document.scripts].map((s) => s.src).filter(Boolean).map((s) => s.split("/").pop()));
  const rows = await p.locator(".chat-group.assistant").evaluateAll((els) => els.map((e) => ({ text: (e as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 110), model: [...e.querySelectorAll(".msg-meta__model")].map((m) => m.textContent) })));
  console.log(stage, pass, scripts.join(), JSON.stringify(rows, null, 1));
  const body = await p.locator("body").innerHTML();
  console.log(" in DOM: delivery-mirror", body.includes("delivery-mirror"), "automation-result", body.includes("automation-result"), "demo-model labels", await p.locator(".msg-meta__model", { hasText: "demo-model" }).count());
}
for (const [name, t] of [["mirror","Yes. All release checks passed."],["model","Model answer: the build is green."],["automation","Nightly summary: 12 checks passed."]] as const) {
  const r = p.getByText(t, { exact: true }).first(); await r.hover({ force: true });
  const g = p.locator(".chat-group.assistant", { has: p.getByText(t, { exact: true }) }).first();
  const trig = g.locator(".msg-meta__summary, .chat-group-timestamp").last(); await trig.hover({ force: true }); await p.waitForTimeout(700);
  const d = g.locator(".msg-meta__details").last();
  console.log(stage, name, "details:", (await d.count()) ? JSON.stringify(await d.innerText()) : "no details; time reads " + JSON.stringify(await trig.innerText()));
  await p.screenshot({ path: path.join(out, `${name}-${stage}.png`), animations: "disabled" });
}
console.log(stage, b.version()); await b.close();
