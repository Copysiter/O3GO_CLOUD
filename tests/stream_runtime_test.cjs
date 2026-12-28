// Exercise the shipped WebCodecs SDK in Chromium. No ADB device or server.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { chromium } = require(
  require.resolve("playwright", { paths: [path.resolve(__dirname, "../ui")] }),
);
const root = path.resolve(__dirname, "../cloudphones");
const archive = path.join(root, "stream-runtime.tar.xz");
const cache = new Map();
const wait = async (test, message) => {
  for (let i = 0; i < 100; i++) {
    if (test()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error(message);
};
async function main() {
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage({
      viewport: { width: 312, height: 656 },
    });
    const errors = [],
      sockets = [],
      packets = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const serve = (route) => {
      const file = new URL(route.request().url()).pathname.slice(1);
      if (file.startsWith("api/")) return route.fulfill({ json: {} });
      if (file === "phone.html" || file === "phone.js")
        return route.fulfill({ path: path.join(root, file) });
      if (
        !/^(?:\d+\.)?ws-scrcpy\.(?:umd\.js|css)$|^[a-f0-9]{20}\.png$/.test(file)
      )
        return route.abort();
      if (!cache.has(file))
        cache.set(
          file,
          execFileSync("tar", ["-xJOf", archive, "app/dist/public/" + file], {
            maxBuffer: 8000000,
          }),
        );
      return route.fulfill({
        body: cache.get(file),
        contentType: file.endsWith("js")
          ? "application/javascript"
          : file.endsWith("css")
            ? "text/css"
            : "image/png",
      });
    };
    await page.route("http://127.0.0.1:8000/**", serve);
    await page.route("https://panel.example.test:8443/**", serve);
    await page.routeWebSocket("ws://127.0.0.1:8000/**", (ws) => {
      const url = new URL(ws.url());
      sockets.push(url);
      if (url.searchParams.get("action") === "probe") {
        ws.send(
          JSON.stringify({
            videoEncoders: ["c2.android.avc.encoder"],
            audioEncoders: [],
            width: 720,
            height: 1520,
            density: 320,
            sdkInt: 33,
          }),
        );
      } else ws.onMessage((packet) => packets.push(packet));
    });
    const src = "http://127.0.0.1:8000/phone.html?device=127.0.0.1%3A5601";
    await page.goto(src + "&codec=h264&audio=false");
    await wait(() => sockets.length === 1, "Fast SDK did not open a stream");
    const fast = sockets[0].searchParams;
    assert.equal(fast.get("maxSize"), "656");
    assert.equal(fast.get("maxFps"), "30");
    assert.equal(fast.get("audio"), "false");
    assert.equal(fast.get("videoCodecOptions"), "i-frame-interval:int=2");
    assert.ok(+fast.get("bitrate") < 2000000 && +fast.get("bitrate") > 0);
    await page.evaluate(async () => {
      const ws = new WebSocket(
        "ws://127.0.0.1:8000/?action=stream&udid=127.0.0.1:5601",
      );
      await new Promise((resolve) => (ws.onopen = resolve));
      for (let i = 0; i <= 101; i++) {
        const msg = new Uint8Array(33);
        msg.set([2, 2, i === 0 ? 0 : i === 101 ? 1 : 2]);
        msg[14] = i;
        ws.send(msg);
      }
    });
    await wait(() => packets.at(-1)?.[14] === 101, "Lost release");
    assert.deepEqual(
      packets.map((p) => p[14]),
      [0, 1, 100, 101],
    );
    await page.goto(src + "&audio=true");
    await wait(() => sockets.length === 4, "Auto SDK did not finish its probe");
    for (const url of sockets) assert.equal(url.pathname, "/api/stream");
    assert.equal(sockets.at(-2).searchParams.get("action"), "probe");
    const auto = sockets.at(-1).searchParams;
    assert.equal(auto.get("maxFps"), "15");
    assert.equal(auto.get("audio"), "true");
    assert.equal(auto.get("maxSize"), "656");
    await page.routeWebSocket("wss://panel.example.test:8443/**", (ws) =>
      sockets.push(new URL(ws.url())),
    );
    await page.goto(
      src.replace("http://127.0.0.1:8000", "https://panel.example.test:8443") +
        "&codec=h264&audio=false",
    );
    await wait(() => sockets.length === 5, "HTTPS player did not connect");
    assert.equal(sockets.at(-1).origin, "wss://panel.example.test:8443");
    assert.equal(sockets.at(-1).pathname, "/api/stream");
    assert.deepEqual(errors, []);
    console.log(
      "PASS: packaged SDK, auth path, bounded video profiles, audio and 100 MOVE samples in a burst → " +
        (packets.length - 2) +
        " sent",
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
