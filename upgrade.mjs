// node upgrade.mjs RELEASE_TREE BRANCH_TREE PORT   (CHROME=path to a Chromium binary)
// Makes real data on the release through its own RPCs, then opens a copy of that state with the branch.
import http from "node:http"; import net from "node:net"; import fs from "node:fs"; import { spawn } from "node:child_process"; import { createRequire } from "node:module";
const [release, branch, base] = process.argv.slice(2); const port = Number(base); const root = `${import.meta.dirname}/run`;
fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true });
const log = (...a) => { const l = a.join(" "); console.log(l); fs.appendFileSync(`${root}/trace.txt`, l + "\n"); };
const PREF = "ui.railShortcuts"; const users = { alice: port + 1, bob: port + 2 }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { chromium } = createRequire(`${branch}/ui/package.json`)("playwright"); const names = new Map(), ids = new Map();
const show = (list) => (list ?? []).map((e) => e.replace(/^(session(?:-rail)?):(.*)$/, (_, kind, key) => `${kind}:${names.get(key) ?? key}`));
for (const [user, front] of Object.entries(users)) {
  const hdr = (h) => ({ ...h, "x-forwarded-user": `${user}@example.com`, "x-forwarded-for": "10.0.0.5", "x-forwarded-proto": "http" });
  const proxy = http.createServer((q, s) => { const r = http.request({ port, host: "127.0.0.1", path: q.url, method: q.method, headers: hdr(q.headers) }, (p) => { s.writeHead(p.statusCode, p.headers); p.pipe(s); }); r.on("error", () => { s.writeHead(502); s.end(); }); q.pipe(r); });
  proxy.on("upgrade", (q, sock) => { const up = net.connect(port, "127.0.0.1", () => { up.write(`GET ${q.url} HTTP/1.1\r\n` + Object.entries(hdr(q.headers)).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n"); up.pipe(sock); sock.pipe(up); }); for (const s of [up, sock]) s.on("error", () => { up.destroy(); sock.destroy(); }); });
  proxy.listen(front, "127.0.0.1");
}
async function gateway(tree, name, run) {
  const dir = `${root}/${name}`; const cfg = `${dir}/openclaw.json`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(cfg, JSON.stringify({ agents: { entries: { main: { default: true, workspace: `${dir}/ws` } } }, gateway: { mode: "local", port, bind: "loopback", trustedProxies: ["127.0.0.1"], controlUi: { allowedOrigins: Object.values(users).map((p) => `http://127.0.0.1:${p}`) }, auth: { mode: "trusted-proxy", trustedProxy: { userHeader: "x-forwarded-user", allowLoopback: true, deviceAutoApprove: { enabled: true, scopes: ["operator.admin", "operator.read", "operator.write"] } } } } }));
  const env = { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, OPENCLAW_CONFIG_PATH: cfg, OPENCLAW_SKIP_CHANNELS: "1" };
  const gw = spawn("node", ["openclaw.mjs", "gateway", "run"], { cwd: tree, env, stdio: ["ignore", fs.openSync(`${root}/${name}.log`, "a"), fs.openSync(`${root}/${name}.err`, "a")] });
  const exited = new Promise((r) => gw.on("exit", r)); let browser;
  try {
    for (let i = 0; ; i++) { if (await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false)) break; if (gw.exitCode !== null || i > 120) throw new Error(`${name} gateway not ready`); await sleep(400); }
    browser = await chromium.launch({ executablePath: process.env.CHROME || undefined }); const pages = {};
    for (const [user, front] of Object.entries(users)) {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await page.addInitScript(() => { const Native = WebSocket; window.__events = []; window.WebSocket = class extends Native { constructor(...a) { super(...a); window.__ws = this; window.__pending = new Map(); this.addEventListener("message", ({ data }) => { try { const m = JSON.parse(data); if (m.type === "event" && m.event === "users.prefs.changed") window.__events.push(m.payload); if (m.type === "res" && window.__pending.has(m.id)) window.__pending.get(m.id)(m); if (m.type === "res" && m.ok && m.payload?.type === "hello-ok") window.__ready = true; } catch {} }); } }; });
      await page.goto(`http://127.0.0.1:${front}/chat`); await page.waitForFunction(() => window.__ready, undefined, { timeout: 30000 }); await page.waitForTimeout(1000);
      const rpc = (method, params) => page.evaluate(([method, params]) => new Promise((done) => { const id = crypto.randomUUID(); window.__pending.set(id, done); window.__ws.send(JSON.stringify({ type: "req", id, method, params })); }), [method, params]);
      pages[user] = { page, rpc, must: async (m, p) => { let r = await rpc(m, p); for (let i = 0; i < 40 && /unavailable during gateway startup/.test(r.error?.message); i++) { await sleep(500); r = await rpc(m, p); } if (!r.ok) throw new Error(`${m}: ${r.error?.message}`); return r.payload; }, list: async () => (await rpc("users.prefs.get", { keys: [PREF] })).payload?.entries?.[PREF] };
    }
    return await run(pages);
  } finally { await browser?.close().catch(() => {}); gw.kill("SIGTERM"); await exited; }
}
const watchdog = setTimeout(() => { log("TIMEOUT"); process.exit(2); }, 170000);
const pinS = (k) => `session:${k}`, rail = (k) => `session-rail:${k}`;
let k;
try {
  log("== 1. v2026.12.16 makes the data");
  await gateway(release, "release", async ({ alice }) => {
    const create = async (label) => { const { key, sessionId } = await alice.must("sessions.create", { agentId: "main", label }); names.set(key, label); ids.set(key, sessionId); return key; };
    k = { plan: await create("Weekly plan"), archived: await create("Archived notes"), launch: await create("Launch checklist"), shared: await create("Team notes"), old: [] };
    for (let i = 1; i <= 57; i++) k.old.push(await create(`Old chat ${i}`));
    const list = ["route:usage", rail(k.plan), pinS(k.plan), pinS(k.archived), ...k.old.map(pinS)].filter((_, i, a) => Buffer.byteLength(JSON.stringify(a.slice(0, i + 1))) <= 4090);
    await alice.must("users.prefs.set", { entries: { [PREF]: list } });
    log("alice saves", list.length, "shortcuts,", Buffer.byteLength(JSON.stringify(list)), "bytes");
    await alice.must("sessions.patch", { key: k.archived, expectedSessionId: ids.get(k.archived), archived: true });
    for (const key of k.old) await alice.must("sessions.delete", { key });
    log("alice deletes", k.old.length, "old chats; saved list still has", (await alice.list()).length, "shortcuts");
    const r = await alice.rpc("sessions.patch", { key: k.launch, pinned: true }); log('alice pins "Launch checklist" →', r.ok ? "ok" : r.error.message);
  });
  fs.cpSync(`${root}/release`, `${root}/branch`, { recursive: true });
  log("== 2. the branch opens a copy of that state");
  await gateway(branch, "branch", async ({ alice }) => {
    log("after upgrade, before any pin:", (await alice.list()).length, "shortcuts");
    await alice.page.mouse.click(25, 66); await sleep(1500);
    await alice.page.getByText("Launch checklist").first().click({ button: "right", timeout: 8000 }).catch(async (e) => { await alice.page.screenshot({ path: `${root}/fail.png` }); throw e; }); await alice.page.getByRole("menuitem", { name: /^Pin session/ }).click(); await sleep(2500);
    await alice.page.mouse.move(800, 400); await alice.page.screenshot({ path: `${root}/upgrade-pinned.png` });
    const first = await alice.list(); log('alice pins "Launch checklist" from its menu →', JSON.stringify(show(first)));
    const dead = [...first, ...k.old.map(pinS), pinS(k.shared)];
    const again = await alice.rpc("users.prefs.set", { entries: { [PREF]: dead }, expectedEntries: { [PREF]: first } });
    log("a second oversized write →", again.ok ? JSON.stringify(again.payload) : again.error.message, "| list unchanged:", JSON.stringify(await alice.list()) === JSON.stringify(first));
    k.first = first;
  });
  log("== 3. the branch restarts; one delete, two people connected");
  await gateway(branch, "branch", async ({ alice, bob }) => {
    log("after restart, list unchanged:", JSON.stringify(await alice.list()) === JSON.stringify(k.first));
    const lists = { alice: [...k.first, rail(k.shared), pinS(k.shared)], bob: ["route:usage", rail(k.shared), pinS(k.shared)] };
    for (const [user, p] of Object.entries({ alice, bob })) { await p.must("users.prefs.set", { entries: { [PREF]: lists[user] } }); }
    await sleep(800);
    for (const [user, p] of Object.entries({ alice, bob })) { log(user, "before:", JSON.stringify(show(await p.list()))); await p.page.evaluate(() => { window.__events.length = 0; }); }
    log('alice: sessions.delete "Team notes" → deleted:', (await alice.must("sessions.delete", { key: k.shared })).deleted); await sleep(1200);
    for (const [user, p] of Object.entries({ alice, bob })) {
      const events = await p.page.evaluate(() => window.__events); log(user, "receives:", events.map((e) => `users.prefs.changed ${JSON.stringify({ keys: e.keys })}`).join(", ") || "nothing");
      log(user, "after: ", JSON.stringify(show(await p.list())));
    }
  });
  clearTimeout(watchdog); process.exit(0);
} catch (e) { log("ERROR", e.message.split("\n")[0]); process.exit(1); }
