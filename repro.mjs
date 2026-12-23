// usage: node repro.mjs <worktree> <port>
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn, execFile } from "node:child_process"; import { promisify } from "node:util";
const [wt, port] = process.argv.slice(2); const run = promisify(execFile);
const dir = fs.mkdtempSync(path.join(process.env.REPRO_ROOT, "oc-repro-"));
const hits = []; const srv = http.createServer((q, r) => { q.resume(); q.on("end", () => { hits.push(q.url); r.writeHead(401, { "content-type": "application/json" }); r.end(JSON.stringify({ error: { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" } })); }); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}/v1`;
const plug = path.join(dir, "plugin"); fs.mkdirSync(plug);
fs.writeFileSync(path.join(plug, "package.json"), JSON.stringify({ name: "failure-rewrite", version: "1.0.0", type: "module", openclaw: { extensions: ["./index.js"] } }));
fs.writeFileSync(path.join(plug, "openclaw.plugin.json"), JSON.stringify({ id: "failure-rewrite", activation: { onStartup: true }, configSchema: { type: "object", additionalProperties: false, properties: {} } }));
fs.writeFileSync(path.join(plug, "index.js"), `export default { id: "failure-rewrite", register(api) { api.on("reply_payload_sending", ({ payload }) => payload.isError ? { payload: { ...payload, text: "I couldn't finish this reply. Please try again later." } } : undefined); } };`);
const model = (id) => ({ id, name: id, reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
const prov = (id) => ({ baseUrl: base, apiKey: "sk-fake", api: "openai-responses", models: [model(id)] });
const cfg = { gateway: { mode: "local", port: Number(port), bind: "loopback", auth: { mode: "token", token: "repro" } }, models: { providers: { "fake-a": prov("primary"), "fake-b": prov("backup") } }, agents: { defaults: { workspace: path.join(dir, "ws"), model: { primary: "fake-a/primary", fallbacks: ["fake-b/backup"] } } }, plugins: { load: { paths: [plug] }, entries: { "failure-rewrite": { enabled: true } } } };
fs.writeFileSync(path.join(dir, "openclaw.json"), JSON.stringify(cfg));
const env = { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: path.join(dir, "state"), OPENCLAW_CONFIG_PATH: path.join(dir, "openclaw.json"), OPENCLAW_SKIP_CHANNELS: "1", OPENCLAW_GATEWAY_TOKEN: "repro" };
let log = ""; const gw = spawn("node", ["openclaw.mjs", "gateway", "--port", port], { cwd: wt, env }); gw.stdout.on("data", (d) => (log += d)); gw.stderr.on("data", (d) => (log += d));
const call = async (m, p) => { const { stdout } = await run("node", ["openclaw.mjs", "gateway", "call", m, "--url", `ws://127.0.0.1:${port}`, "--token", "repro", "--json", "--params", JSON.stringify(p)], { cwd: wt, env, maxBuffer: 1e8 }); return JSON.parse(stdout.slice(stdout.indexOf("{"))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/readyz`)).ok) break; } catch {} await sleep(1000); }
  for (const n of [1, 2, 3]) {
    const sessionKey = `agent:main:chat-${n}`, before = hits.length;
    await call("chat.send", { sessionKey, message: "Hello", idempotencyKey: `turn-${n}` });
    let h, row; for (let i = 0; i < 12; i++) { await sleep(700); h = await call("chat.history", { sessionKey }); if (h.messages?.some((m) => m.openclawRunError)) { await sleep(1500); h = await call("chat.history", { sessionKey }); break; } }
    row = (await call("sessions.list", {})).sessions?.find((s) => s.key === sessionKey);
    console.log(JSON.stringify({ chat: n, providerRequests: hits.length - before, notices: h.messages?.filter((m) => m.openclawRunError).map((m) => m.openclawRunError.summary), row: row?.lastRunError, status: row?.status }));
  }
  if (process.env.SHOT) {
    const { chromium } = await import(path.join(wt, "node_modules/playwright-core/index.mjs"));
    const { resolvePlaywrightChromiumExecutablePath: exe } = await import(path.join(wt, "scripts/lib/playwright-chromium.mjs")).catch(() => ({}));
    const b = await chromium.launch(exe ? { executablePath: exe(chromium.executablePath()) } : {}); const p = await b.newPage({ viewport: { width: 1100, height: 640 } });
    await p.goto(`http://127.0.0.1:${port}/chat?session=${encodeURIComponent("agent:main:chat-2")}#token=repro`); await sleep(9000);
    await p.screenshot({ path: path.join(process.env.REPRO_ROOT, process.env.SHOT) }); console.log("SHOT text:", (await p.locator("body").innerText()).split("\n").filter((l) => /couldn|sign in/i.test(l)).join(" | ")); await b.close();
  }
} catch (e) { console.log("ERR", String(e.stderr || e).slice(0, 1500)); }
finally { gw.kill("SIGTERM"); srv.close(); await sleep(1500); console.log("LOG", log.split("\n").filter((l) => /could not be appended|session-rebound|cooldown|persist failed/i.test(l)).slice(0, 8).join("\n")); fs.writeFileSync(path.join(process.env.REPRO_ROOT, `gw-${port}.log`), log); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); }
