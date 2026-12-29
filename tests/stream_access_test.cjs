// Isolated listener test. No network, session database, or running Android needed.
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");

const session = "cp_session=" + "A".repeat(43);
const token = "ws_scrcpy_token=" + "bc".repeat(32);
const cookies = "other=test; " + token + "; " + session;
const host = "127.0.0.1:18000";
const probe = "/api/stream?action=probe&udid=127.0.0.1%3A5601";
const stream =
  probe.replace("probe", "stream") +
  "&maxSize=656&bitrate=1243343&maxFps=30&audio=false&videoCodecOptions=i-frame-interval%3Aint%3D2";
let name = "demo",
  recheck,
  checks = 0;

global.fetch = async (url, { headers }) => {
  checks++;
  assert.equal(url, "http://127.0.0.1:8200/api/stream-access?port=5601");
  assert.deepEqual(headers, { Cookie: session, "X-Panel": "1" });
  return { status: name ? 200 : 403, json: async () => ({ name }) };
};
global.setInterval = (fn, delay) => {
  assert.equal(delay, 10000);
  recheck = fn;
  return { unref() {} };
};
net.Server.prototype.listen = (port, bind) => {
  assert.equal(port, 18000);
  assert.equal(bind, "127.0.0.1");
};
process.env.WS_SCRCPY_WEB_PORT = "18000";
require("../cloudphones/bind-loopback.cjs");
const server = http.createServer((req, res) => {
  res.cookie = req.headers.cookie;
  res.writeHead(200).end(req.url);
});
server.on("upgrade", (req, socket, head) => {
  assert.equal(req.headers.cookie, token);
  assert.deepEqual(req.rawHeaders, ["Cookie", token]);
  assert.equal(head, "head");
  socket.url = req.url;
});
assert.throws(() => server.listen(18001), /Unexpected ws-scrcpy/);
server.listen(18000);
function request(url, method = "GET", cookie = cookies) {
  const res = {
    setHeader() {},
    writeHead(status) {
      this.status = status;
      return this;
    },
    end(data) {
      this.data = data;
    },
  };
  server.emit("request", { url, headers: { host, cookie }, method }, res);
  return res;
}
async function connect(url, extra = {}) {
  const socket = Object.assign(new EventEmitter(), {
    pause() {},
    resume() {},
    destroy() {
      this.destroyed = true;
      this.emit("close");
    },
  });
  const headers = {
    host,
    origin: "http://" + host,
    cookie: cookies,
    ...extra,
  };
  const rawHeaders = ["Cookie", headers.cookie];
  server.emit(
    "upgrade",
    { url, method: "GET", headers, rawHeaders },
    socket,
    "head",
  );
  await tick();
  return socket;
}
async function main() {
  for (const url of [
    "/",
    "/api/devices",
    "/bundle.js",
    "/api/stream",
    "/etc",
    "/phone.js/../index.html",
  ]) {
    assert.equal(request(url).status, 403);
  }
  assert.equal(request("/phone.js", "POST").status, 403);
  assert.equal(
    request("/phone.html?device=127.0.0.1:5601").data,
    "/phone.html",
  );
  assert.equal(request("/api/settings/device?udid=test").data, "{}");
  assert.equal(request("/phone.html").cookie, undefined);
  for (const url of [
    stream.replace("/api/stream?", "/?"),
    stream.replace("5601", "5555"),
    stream.replace("30&audio", "120&audio"),
    stream + "&udid=127.0.0.1:5602",
    stream + "&audioSource=mic",
    probe.replace("probe", "shell"),
  ]) {
    assert.equal((await connect(url)).destroyed, true);
  }
  for (const headers of [
    { origin: "http://localhost:8000" },
    { cookie: "" },
    { cookie: session },
    { cookie: token },
    { cookie: cookies + "; " + session },
    { cookie: cookies + "; " + token },
    { cookie: cookies.replace("bcbc", "oops") },
    { host: "example:8000" },
  ]) {
    assert.equal((await connect(stream, headers)).destroyed, true);
  }
  assert.equal(checks, 0);
  const state = "/api/devices/screen-state?udid=127.0.0.1%3A5601";
  assert.equal(request(state, "GET", session).status, 403);
  const result = request(state);
  await tick();
  assert.equal(result.status, 200);
  assert.equal(result.cookie, token);
  for (const tunnel of ["127.0.0.1:8000", "127.0.0.1:28000"]) {
    assert.ok(
      (await connect(stream, { host: tunnel, origin: "http://" + tunnel })).url,
    );
  }
  name = null;
  assert.equal((await connect(stream)).destroyed, true);
  name = "demo";
  assert.equal((await connect(probe)).url, probe.replace("/api/stream?", "/?"));
  const video = await connect(stream);
  assert.equal(video.url, stream.replace("/api/stream?", "/?"));
  name = "other";
  await recheck();
  assert.equal(video.destroyed, true);
  const other = await connect(stream);
  name = null;
  await recheck();
  assert.equal(other.destroyed, true);
  console.log(
    "PASS: loopback, assets, session checks, stream/probe parameters, live revocation and port reuse",
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
