import http from "node:http"; import net from "node:net"; import fs from "node:fs"; import { spawn, execFileSync } from "node:child_process"; import { createRequire } from "node:module";
const [name, tree, base] = process.argv.slice(2); const port = Number(base), front = port + 1;
const dir = `${import.meta.dirname}/${name}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(`${dir}/state`, { recursive: true });
const log = (...a) => { const l = a.join(" "); console.log(l); fs.appendFileSync(`${dir}/trace.txt`, l + "\n"); };
fs.writeFileSync(`${dir}/state/openclaw.json`, JSON.stringify({ agents: { entries: { main: { default: true, workspace: `${dir}/ws` } } }, gateway: { mode: "local", port, bind: "loopback", trustedProxies: ["127.0.0.1"], controlUi: { allowedOrigins: [`http://127.0.0.1:${front}`] }, auth: { mode: "trusted-proxy", trustedProxy: { userHeader: "x-forwarded-user", allowLoopback: true, deviceAutoApprove: { enabled: true } } } } }));
const env = { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: `${dir}/state`, OPENCLAW_CONFIG_PATH: `${dir}/state/openclaw.json`, OPENCLAW_SKIP_CHANNELS: "1" };
log("revision", execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: tree }).toString().trim());
log(execFileSync("node", ["--import", "./scripts/tsx.mjs", `${import.meta.dirname}/seed.mts`], { cwd: tree, env }).toString().split("\n").find((l) => l.startsWith("seeded")));
const gw = spawn("node", ["openclaw.mjs", "gateway", "run"], { cwd: tree, env, stdio: ["ignore", fs.openSync(`${dir}/gateway.log`, "w"), fs.openSync(`${dir}/gateway.err`, "w")] });
const hdr = (h) => ({ ...h, "x-forwarded-user": "alice@example.com", "x-forwarded-for": "10.0.0.5", "x-forwarded-proto": "http" });
const proxy = http.createServer((q, s) => { const r = http.request({ port, host: "127.0.0.1", path: q.url, method: q.method, headers: hdr(q.headers) }, (p) => { s.writeHead(p.statusCode, p.headers); p.pipe(s); }); r.on("error", () => { s.writeHead(502); s.end(); }); q.pipe(r); });
proxy.on("upgrade", (q, sock) => { const up = net.connect(port, "127.0.0.1", () => { up.write(`GET ${q.url} HTTP/1.1\r\n` + Object.entries(hdr(q.headers)).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n"); up.pipe(sock); sock.pipe(up); }); for (const s of [up, sock]) s.on("error", () => { up.destroy(); sock.destroy(); }); });
proxy.listen(front, "127.0.0.1");
let browser; const kill = setTimeout(() => { log("TIMEOUT"); done(2); }, 100000);
async function done(c) { clearTimeout(kill); await browser?.close().catch(() => {}); gw.kill("SIGTERM"); setTimeout(() => process.exit(c), 1500); }
try {
  for (let i = 0; ; i++) { const ok = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false); if (ok) break; if (gw.exitCode !== null || i > 120) throw new Error("gateway not ready"); await new Promise((r) => setTimeout(r, 400)); }
  const { chromium } = createRequire(`${tree}/ui/package.json`)("playwright");
  browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("websocket", (ws) => { const ids = new Map();
    ws.on("framesent", ({ payload }) => { try { const m = JSON.parse(payload); if (/prefs\.set/.test(m.method)) { ids.set(m.id, 1); const e = m.params.entries["ui.railShortcuts"]; log("browser → users.prefs.set", e?.length, "entries"); } } catch {} });
    ws.on("framereceived", ({ payload }) => { try { const m = JSON.parse(payload); if (ids.has(m.id)) log("gateway →", m.ok ? JSON.stringify(m.payload) : m.error?.message); } catch {} }); });
  await page.goto(`http://127.0.0.1:${front}/`); 
  const row = page.getByText("Launch checklist").first(); await row.waitFor({ timeout: 20000 }).catch(async (e) => { await page.screenshot({ path: `${dir}/fail.png` }); throw e; });
  await page.waitForTimeout(1500); await page.screenshot({ path: `${dir}/1-start.png` });
  await row.click({ button: "right" }); await page.getByRole("menuitem", { name: /^Pin session/ }).click(); await page.mouse.move(800, 400);
  await page.waitForTimeout(2500); await page.screenshot({ path: `${dir}/2-pinned.png` });
  await page.reload(); await page.getByText("Launch checklist").first().waitFor(); await page.waitForTimeout(1500); await page.screenshot({ path: `${dir}/3-reload.png` });
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await other.goto(`http://127.0.0.1:${front}/`); await other.getByText("Launch checklist").first().waitFor(); await other.waitForTimeout(1500); await other.screenshot({ path: `${dir}/4-second-browser.png` });
  const boxes = {}; for (const [k, pg, t] of [["row", page, "Launch checklist"], ["other", other, "Launch checklist"]]) boxes[k] = await pg.getByText(t).first().boundingBox();
  fs.writeFileSync(`${dir}/boxes.json`, JSON.stringify(boxes));
  await done(0);
} catch (e) { log("ERROR", e.message.split("\n")[0]); await done(1); }
process.on("exit", () => {});
