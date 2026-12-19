// Test-only stand-in for the WhatsApp chat and media servers, so the real Baileys client can run
// a full login, upload and relay on loopback with nothing reaching WhatsApp.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { WebSocketServer } from "ws";
import { BAILEYS } from "./paths.mjs";

const { proto } = await import(`${BAILEYS}/WAProto/index.js`);
const { Curve, aesEncryptGCM, aesDecryptGCM, hkdf, sha256, signedKeyPair } = await import(
  `${BAILEYS}/lib/Utils/crypto.js`
);
const { encodeBinaryNode } = await import(`${BAILEYS}/lib/WABinary/encode.js`);
const { decodeBinaryNode } = await import(`${BAILEYS}/lib/WABinary/decode.js`);
const { NOISE_MODE, NOISE_WA_HEADER } = await import(`${BAILEYS}/lib/Defaults/index.js`);

const dir = process.env.FAKE_WA_DIR;
const wsPort = Number(process.env.FAKE_WA_WS_PORT || 0);
const mediaPort = Number(process.env.FAKE_WA_MEDIA_PORT || 0);
const controlPort = Number(process.env.FAKE_WA_CONTROL_PORT || 0);
const keys = JSON.parse(fs.readFileSync(path.join(dir, "fake-wa-keys.json"), "utf8"));
const hex = (v) => Buffer.from(v, "hex");
const root = { private: hex(keys.root.private), public: hex(keys.root.public) };
const intermediate = Curve.generateKeyPair();
const serverStatic = Curve.generateKeyPair();

const state = { uploadMode: "accept", relays: [], uploads: [], dropNextUploadRelay: false };
const log = (event, data = {}) =>
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), src: "fake-wa", event, ...data })}\n`);

const certChain = (() => {
  const Details = proto.CertChain.NoiseCertificate.Details;
  const interDetails = Details.encode({ serial: 1, issuerSerial: 0, key: intermediate.public }).finish();
  const leafDetails = Details.encode({ serial: 2, issuerSerial: 1, key: serverStatic.public }).finish();
  return proto.CertChain.encode({
    intermediate: { details: interDetails, signature: Curve.sign(root.private, interDetails) },
    leaf: { details: leafDetails, signature: Curve.sign(intermediate.private, leafDetails) },
  }).finish();
})();

// Recipient device keys, so the client can build a real Signal session and encrypt the relay.
const recipientIdentity = Curve.generateKeyPair();
const recipientSigned = signedKeyPair(recipientIdentity, 1);
const recipientPreKey = Curve.generateKeyPair();

function makeNoiseServer() {
  const data = Buffer.from(NOISE_MODE);
  let hash = data.byteLength === 32 ? data : sha256(data);
  let salt = hash;
  let key = hash;
  let counter = 0;
  let transport;
  const iv = (c) => {
    const b = Buffer.alloc(12);
    b.writeUInt32BE(c, 8);
    return b;
  };
  const authenticate = (d) => {
    hash = sha256(Buffer.concat([hash, d]));
  };
  const mix = (d) => {
    const out = hkdf(Buffer.from(d), 64, { salt, info: "" });
    salt = out.subarray(0, 32);
    key = out.subarray(32);
    counter = 0;
  };
  const encrypt = (pt) => {
    const r = aesEncryptGCM(pt, key, iv(counter++), hash);
    authenticate(r);
    return r;
  };
  const decrypt = (ct) => {
    const r = aesDecryptGCM(ct, key, iv(counter++), hash);
    authenticate(ct);
    return r;
  };
  return {
    authenticate,
    hello(clientEphemeral) {
      authenticate(NOISE_WA_HEADER);
      authenticate(clientEphemeral);
      const eph = Curve.generateKeyPair();
      authenticate(eph.public);
      mix(Curve.sharedKey(eph.private, clientEphemeral));
      const staticEnc = encrypt(serverStatic.public);
      mix(Curve.sharedKey(serverStatic.private, clientEphemeral));
      const payload = encrypt(certChain);
      this.eph = eph;
      return { ephemeral: eph.public, static: staticEnc, payload };
    },
    finish({ static: staticEnc, payload }) {
      const clientStatic = decrypt(staticEnc);
      mix(Curve.sharedKey(this.eph.private, clientStatic));
      const login = proto.ClientPayload.decode(decrypt(payload));
      const out = hkdf(Buffer.alloc(0), 64, { salt, info: "" });
      transport = { enc: out.subarray(32), dec: out.subarray(0, 32), r: 0, w: 0 };
      return login;
    },
    seal: (pt) => aesEncryptGCM(pt, transport.enc, iv(transport.w++), Buffer.alloc(0)),
    open: (ct) => aesDecryptGCM(ct, transport.dec, iv(transport.r++), Buffer.alloc(0)),
  };
}

const frame = (payload) => {
  const out = Buffer.alloc(3 + payload.length);
  out[0] = (payload.length >>> 16) & 0xff;
  out[1] = (payload.length >>> 8) & 0xff;
  out[2] = payload.length & 0xff;
  payload.copy(out, 3);
  return out;
};

const child = (node, tag) => (Array.isArray(node.content) ? node.content.find((c) => c.tag === tag) : undefined);
const summarize = (node) => ({
  tag: node.tag,
  attrs: node.attrs,
  children: Array.isArray(node.content) ? node.content.map((c) => c.tag) : typeof node.content,
});

const u32 = (n, len) => {
  const b = Buffer.alloc(len);
  b.writeUIntBE(n, 0, len);
  return b;
};

function iqResult(node, content) {
  return { tag: "iq", attrs: { id: node.attrs.id, type: "result", from: node.attrs.to || "s.whatsapp.net" }, ...(content ? { content } : {}) };
}

function answerIq(node, me) {
  const first = Array.isArray(node.content) ? node.content[0] : undefined;
  const xmlns = node.attrs.xmlns;
  if (xmlns === "encrypt" && first?.tag === "count") {
    return iqResult(node, [{ tag: "count", attrs: { value: "100" } }]);
  }
  if (xmlns === "encrypt" && first?.tag === "digest") {
    return iqResult(node, [{ tag: "digest", attrs: {} }]);
  }
  if (xmlns === "encrypt" && first?.tag === "key") {
    const users = (first.content || []).filter((c) => c.tag === "user");
    return iqResult(node, [
      {
        tag: "list",
        attrs: {},
        content: users.map((u) => ({
          tag: "user",
          attrs: { jid: u.attrs.jid },
          content: [
            { tag: "registration", attrs: {}, content: u32(4242, 4) },
            { tag: "type", attrs: {}, content: Buffer.from([5]) },
            { tag: "identity", attrs: {}, content: recipientIdentity.public },
            {
              tag: "skey",
              attrs: {},
              content: [
                { tag: "id", attrs: {}, content: u32(1, 3) },
                { tag: "value", attrs: {}, content: recipientSigned.keyPair.public },
                { tag: "signature", attrs: {}, content: recipientSigned.signature },
              ],
            },
            {
              tag: "key",
              attrs: {},
              content: [
                { tag: "id", attrs: {}, content: u32(7, 3) },
                { tag: "value", attrs: {}, content: recipientPreKey.public },
              ],
            },
          ],
        })),
      },
    ]);
  }
  if (xmlns === "w:m" && first?.tag === "media_conn") {
    return iqResult(node, [
      {
        tag: "media_conn",
        attrs: { auth: "fake-auth", ttl: "3600" },
        content: [
          { tag: "host", attrs: { hostname: `127.0.0.1:${mediaPort}`, maxContentLengthBytes: "104857600" } },
          { tag: "host", attrs: { hostname: `localhost:${mediaPort}`, maxContentLengthBytes: "104857600" } },
        ],
      },
    ]);
  }
  if (xmlns === "usync" || first?.tag === "usync") {
    const usync = first;
    const wanted = (child(usync, "query")?.content || []).map((c) => c.tag);
    const list = child(usync, "list");
    const users = (list?.content || []).filter((c) => c.tag === "user");
    return iqResult(node, [
      {
        tag: "usync",
        attrs: usync.attrs,
        content: [
          { tag: "result", attrs: {}, content: [] },
          {
            tag: "list",
            attrs: {},
            content: users.map((u) => {
              const jid = u.attrs.jid;
              const isMe = jid && me && jid.split("@")[0] === me.split(":")[0].split("@")[0];
              const user = jid.split("@")[0];
              const content = [];
              if (wanted.includes("lid")) {
                content.push({ tag: "lid", attrs: { val: `${FAKE_LID_PREFIX}${user}@lid` } });
              }
              if (!wanted.includes("devices")) {
                return { tag: "user", attrs: { jid }, content };
              }
              return {
                tag: "user",
                attrs: { jid },
                content: [
                  ...content,
                  {
                    tag: "devices",
                    attrs: {},
                    content: [
                      {
                        tag: "device-list",
                        attrs: {},
                        content: isMe ? [] : [{ tag: "device", attrs: { id: "0" } }],
                      },
                    ],
                  },
                ],
              };
            }),
          },
        ],
      },
    ]);
  }
  return iqResult(node);
}

const FAKE_LID_PREFIX = "9";
const sockets = new Set();
const wss = new WebSocketServer({ host: "127.0.0.1", port: wsPort });
wss.on("listening", () => log("ws-listening", { port: wss.address().port }));
wss.on("connection", (ws) => {
  sockets.add(ws);
  const noise = makeNoiseServer();
  let buf = Buffer.alloc(0);
  let phase = "hello";
  let me;
  const sendNode = (node) => ws.send(frame(noise.seal(encodeBinaryNode(node))));
  ws.on("close", () => {
    sockets.delete(ws);
    log("client-disconnected");
  });
  ws.on("message", async (data) => {
    buf = Buffer.concat([buf, Buffer.from(data)]);
    if (phase === "hello" && buf.length >= 4) {
      buf = buf.subarray(4);
    }
    while (buf.length >= 3) {
      const size = (buf[0] << 16) | (buf[1] << 8) | buf[2];
      if (buf.length < size + 3) return;
      const body = buf.subarray(3, size + 3);
      buf = buf.subarray(size + 3);
      if (phase === "hello") {
        const msg = proto.HandshakeMessage.decode(body);
        const serverHello = noise.hello(Buffer.from(msg.clientHello.ephemeral));
        ws.send(frame(Buffer.from(proto.HandshakeMessage.encode({ serverHello }).finish())));
        phase = "finish";
        continue;
      }
      if (phase === "finish") {
        const msg = proto.HandshakeMessage.decode(body);
        const login = noise.finish(msg.clientFinish);
        me = login.username ? `${login.username}:${login.device}@s.whatsapp.net` : undefined;
        log("login", { user: String(login.username), device: login.device });
        phase = "transport";
        sendNode({ tag: "success", attrs: { t: String(Math.floor(Date.now() / 1000)) } });
        continue;
      }
      const node = await decodeBinaryNode(noise.open(body));
      if (node.tag === "iq") {
        const first = Array.isArray(node.content) ? node.content[0] : undefined;
        log("iq", { xmlns: node.attrs.xmlns, type: node.attrs.type, child: first?.tag, ...(process.env.FAKE_WA_DUMP && ["usync", "encrypt"].includes(node.attrs.xmlns) ? { node: JSON.stringify(node, (k, v) => (v?.type === "Buffer" ? `<${v.data.length}b>` : v)) } : {}) });
        sendNode(answerIq(node, me));
      } else if (node.tag === "message") {
        const enc = (Array.isArray(node.content) ? node.content : [])
          .flatMap((c) => (c.tag === "participants" ? c.content.flatMap((p) => p.content) : [c]))
          .filter((c) => c?.tag === "enc")
          .map((c) => ({ type: c.attrs.type, mediatype: c.attrs.mediatype }));
        state.relays.push({ id: node.attrs.id, to: node.attrs.to, enc });
        log("relay", { id: node.attrs.id, to: node.attrs.to, enc });
        sendNode({ tag: "ack", attrs: { class: "message", id: node.attrs.id, from: node.attrs.to, t: String(Math.floor(Date.now() / 1000)) } });
      } else {
        log("node", summarize(node));
      }
    }
  });
});

// Media hosts: answer like WhatsApp's upload endpoint, or fail every host like the 14 Dec outage.
const tls = { key: fs.readFileSync(path.join(dir, "media.key")), cert: fs.readFileSync(path.join(dir, "media.crt")) };
const media = https.createServer(tls, (req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const host = req.headers.host;
    const bytes = Buffer.concat(chunks).length;
    const mode = state.uploadMode;
    state.uploads.push({ host, mode, bytes });
    log("upload", { host, path: req.url.split("?")[0], bytes, mode });
    if (mode === "stall") return;
    if (mode === "drop-then-reject") {
      // The upload succeeds but the chat socket dies before the relay, so the send is interrupted
      // after Baileys started it; later uploads fail on every host.
      for (const s of sockets) s.terminate();
      state.uploadMode = "reject";
      log("dropped-sockets", { reason: "drop-then-reject" });
    }
    if (mode === "reject") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: 503, error: "media upload unavailable" }));
      return;
    }
    const directPath = `/v/t62.7118-24/fake${state.uploads.length}`;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ url: `https://${host}${directPath}`, direct_path: directPath }));
  });
});
media.listen(mediaPort, "127.0.0.1", () => log("media-listening", { port: media.address().port }));

// Control API for the proof driver: switch upload behaviour, drop the socket, read what was relayed.
http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/upload-mode") {
      state.uploadMode = url.searchParams.get("mode");
      log("upload-mode", { mode: state.uploadMode });
    } else if (url.pathname === "/drop") {
      for (const s of sockets) s.terminate();
      log("dropped-sockets");
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(state));
  })
  .listen(controlPort, "127.0.0.1", function () {
    log("control-listening", { port: this.address().port });
  });
