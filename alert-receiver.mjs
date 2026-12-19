// Alternate failure destination for the proof: logs each failure-alert webhook it receives.
import http from "node:http";
http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    let json; try { json = JSON.parse(body); } catch { json = body; }
    process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), src: "alert-receiver", method: req.method, path: req.url, body: json })}\n`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
}).listen(Number(process.env.ALERT_PORT), "127.0.0.1");
