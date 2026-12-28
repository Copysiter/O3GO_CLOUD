"use strict";

// Loaded by node --require before the bundled ws-scrcpy-web server. Keep the
// vendor dashboard, arbitrary ADB targets and administrative APIs private even
// to other users of the SSH tunnel. The panel owns all access decisions.
const net = require("node:net");
const http = require("node:http");
const https = require("node:https");
const port = Number(process.env.WS_SCRCPY_BIND_PORT || 8000);
const hosts = new Set(["127.0.0.1:8000", "127.0.0.1:28000"]);
const asset =
  /^\/(?:phone\.(?:html|js)|(?:\d+\.)?ws-scrcpy\.(?:umd\.js|css)|[a-f0-9]{20}\.png)$/;
const defaults = new Set([
  "/api/settings",
  "/api/settings/device",
  "/api/auth/me",
  "/api/capabilities",
]);
const udidPattern = /^127\.0\.0\.1:(56(?:0[1-9]|[1-9]\d)|5700)$/;
const streamOptions = new Map([
  ["maxSize", (s) => /^\d{3}$/.test(s) && +s >= 384 && +s <= 832],
  ["maxFps", (s) => /^\d{1,2}$/.test(s) && +s > 0 && +s <= 30],
  ["bitrate", (s) => /^\d{5,7}$/.test(s) && +s <= 2000000],
  ["audio", (s) => /^(true|false)$/.test(s)],
  ["videoCodecOptions", (s) => /^i-frame-interval:int=[12]$/.test(s)],
  ["videoCodec", (s) => /^(h264|h265|vp8|vp9|av1)$/.test(s)],
  ["videoEncoder", (s) => /^[A-Za-z0-9_.-]{1,128}$/.test(s)],
]);

function parseStream(req) {
  if (
    req.method !== "GET" ||
    !hosts.has(req.headers.host) ||
    req.headers.origin !== "http://" + req.headers.host ||
    !req.url.startsWith("/api/stream?")
  )
    return;
  const query = new URLSearchParams(req.url.slice("/api/stream?".length));
  const device = udidPattern.exec(query.get("udid"));
  const action = query.get("action");
  if (!device || !["stream", "probe"].includes(action)) return;
  for (const [key, value] of query) {
    if (query.getAll(key).length !== 1) return;
    if (key === "action" || key === "udid") continue;
    if (action !== "stream" || !streamOptions.get(key)?.(value)) return;
  }
  if (
    action === "stream" &&
    ["maxSize", "maxFps", "bitrate", "audio"].some((k) => !query.has(k))
  )
    return;
  return { devicePort: device[1], url: "/?" + query.toString() };
}

function session(req) {
  const tokens = (req.headers.cookie || "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("cp_session="));
  if (tokens.length === 1 && /^cp_session=[A-Za-z0-9_-]{43}$/.test(tokens[0]))
    return tokens[0];
}

async function authorizedDevice(cookie, devicePort) {
  if (!cookie) return;
  try {
    const response = await fetch(
      "http://127.0.0.1:8200/api/stream-access?port=" + devicePort,
      {
        headers: { Cookie: cookie, "X-Panel": "1" },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      },
    );
    const data = await response.json();
    if (response.status === 200 && typeof data.name === "string")
      return data.name;
  } catch {
    // Fail closed on panel restart, timeout, malformed response or revocation.
  }
}

async function upgrade(req, socket, forward) {
  const target = parseStream(req);
  if (!target) return socket.destroy();
  socket.once("error", () => socket.destroy());
  socket.pause();
  const cookie = session(req);
  const name = await authorizedDevice(cookie, target.devicePort);
  if (!name || socket.destroyed) return socket.destroy();
  // Recheck long-running streams. A recycled port must not grant access to
  // a different phone. No panel cookies or unvalidated query reach ws-scrcpy.
  const timer = setInterval(async () => {
    if ((await authorizedDevice(cookie, target.devicePort)) !== name)
      socket.destroy();
  }, 10000);
  timer.unref();
  socket.once("close", () => clearInterval(timer));
  req.url = target.url;
  delete req.headers.cookie;
  forward();
  socket.resume();
}

function request(req, res, forward) {
  const path = req.url.split("?", 1)[0];
  const deny = () => res.writeHead(403).end();
  if (req.method !== "GET" || !hosts.has(req.headers.host)) return deny();
  res.setHeader("Cache-Control", "no-store");
  if (path === "/healthz") return res.writeHead(200).end("ok");
  // The embedded SDK tries to hydrate its own settings before starting.
  // Never expose or persist global ws-scrcpy preferences from this origin.
  if (defaults.has(path))
    return res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  if (path === "/api/devices/screen-state") {
    const target = udidPattern.exec(
      new URLSearchParams(req.url.slice(path.length + 1)).get("udid"),
    );
    if (!target) return deny();
    authorizedDevice(session(req), target[1])
      .then((name) => {
        if (!name) return deny();
        req.url = path + "?udid=" + encodeURIComponent(target[0]);
        delete req.headers.cookie;
        forward();
      })
      .catch(deny);
    return;
  }
  if (!asset.test(path)) return deny();
  req.url = path;
  delete req.headers.cookie;
  forward();
}

function guard(server) {
  // A second event listener cannot veto the vendor listener. Gate the two
  // events before dispatch instead, preserving the original upgrade head.
  const emit = server.emit;
  server.emit = function (event, ...args) {
    const forward = () => emit.call(this, event, ...args);
    const [req, response] = args;
    if (event === "upgrade")
      upgrade(req, response, forward).catch(() => response.destroy());
    else if (event === "request") request(req, response, forward);
    else if (
      event === "connect" ||
      event === "checkContinue" ||
      event === "checkExpectation"
    )
      req.socket.destroy();
    else return forward();
    return true;
  };
}

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (this instanceof http.Server || this instanceof https.Server) {
    if (args[0] !== port) throw Error("Unexpected ws-scrcpy HTTP listener");
    guard(this);
  }
  if (args[0] === port)
    return listen.call(this, port, "127.0.0.1", ...args.slice(1));
  return listen.apply(this, args);
};
