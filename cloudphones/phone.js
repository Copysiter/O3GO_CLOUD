// Served on the existing ws-scrcpy-web origin. No arbitrary WS target or parent.
(() => {
  const secure = location.protocol === "https:";
  const panel = secure
    ? location.origin
    : location.port === "28000"
      ? "http://127.0.0.1:28200"
      : "http://127.0.0.1:8200";
  const params = new URLSearchParams(location.search);
  const device = params.get("device");
  const status = document.getElementById("status");
  let handle,
    sleep,
    paused = false;
  let lastTouch = null;
  function reportTouch(phase, event, ms) {
    if (parent === window) return;
    parent.postMessage(
      {
        type: "cp-touch",
        device,
        phase,
        x: event.clientX / innerWidth,
        y: event.clientY / innerHeight,
        ...(ms == null ? {} : { ms }),
      },
      panel,
    );
  }
  // Inform the panel where a real (scrcpy) pointer gesture occurred. This is
  // presentation-only: the SDK still receives the original pointer events.
  addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      lastTouch = { id: event.pointerId, t: performance.now() };
      reportTouch("down", event);
    },
    true,
  );
  addEventListener(
    "pointerup",
    (event) => {
      if (!lastTouch || event.pointerId !== lastTouch.id) return;
      const ms = Math.max(0, Math.min(3000, performance.now() - lastTouch.t));
      reportTouch("up", event, ms);
      lastTouch = null;
    },
    true,
  );
  addEventListener(
    "pointercancel",
    (event) => {
      if (!lastTouch || event.pointerId !== lastTouch.id) return;
      reportTouch("cancel", event);
      lastTouch = null;
    },
    true,
  );
  function report(state, message, codec, resolution) {
    status.hidden = !message;
    status.textContent = message || "";
    if (parent !== window)
      parent.postMessage(
        { type: "cp-stream", state, device, codec, resolution },
        panel,
      );
  }
  if (!/^127\.0\.0\.1:(56(0[1-9]|[1-9]\d)|5700)$/.test(device)) {
    report("error", "Неверный адрес телефона");
    return;
  }
  if (!window.VideoDecoder) {
    report(
      "error",
      "Браузер не поддерживает WebCodecs. Откройте «Снимок» в панели.",
    );
    return;
  }

  // This SDK builds both probe and stream URLs at "/" even when given a
  // pathname. Put them under the HttpOnly /api cookie without exposing a
  // token in a URL, a script or a postMessage. Only this iframe is affected.
  window.WebSocket = class extends WebSocket {
    constructor(url, ...args) {
      const target = new URL(url, location.href);
      if (
        target.host !== location.host ||
        !["ws:", "wss:"].includes(target.protocol) ||
        target.searchParams.get("udid") !== device ||
        !["probe", "stream"].includes(target.searchParams.get("action"))
      )
        throw Error("Invalid stream");
      if (secure) target.protocol = "wss:";
      target.pathname = "/api/stream";
      super(target.href, ...args);
      this.addEventListener("close", () => clearTimeout(this.timer), {
        once: true,
      });
    }

    // ws-scrcpy v5: one CONTROL prefix + a 32-byte scrcpy touch message.
    // Send the first move immediately. Coalesce only further MOVE samples
    // of the same pointer within 16 ms. Flush before UP, keys or other input.
    moves = new Map();
    lastMove = -Infinity;
    flush = () => {
      clearTimeout(this.timer);
      this.timer = null;
      if (this.moves.size && this.readyState === WebSocket.OPEN) {
        this.lastMove = performance.now();
        for (const move of this.moves.values()) super.send(move);
      }
      this.moves.clear();
    };
    send(data) {
      if (
        data instanceof Uint8Array &&
        data.length === 33 &&
        data[0] === 2 &&
        data[1] === 2 &&
        data[2] === 2
      ) {
        const id = new DataView(data.buffer, data.byteOffset).getUint32(7);
        this.moves.set(id, data);
        const wait = this.lastMove + 16 - performance.now();
        if (wait <= 0) this.flush();
        else if (!this.timer) this.timer = setTimeout(this.flush, wait);
        return;
      }
      this.flush();
      super.send(data);
    }
  };

  const fast = params.get("codec") === "h264";
  // At 30 fps encoder load depends heavily on pixel count, especially on
  // software-rendered Android. Fit once per connection, never during a swipe.
  const extent = Math.max(innerWidth, innerHeight);
  const maxSize = Math.min(
    fast ? 832 : 720,
    Math.max(544, Math.ceil(extent / 16) * 16),
  );
  const bitrate = Math.round(
    (fast ? 2000000 : 1200000) * (maxSize / (fast ? 832 : 720)) ** 2,
  );
  function start() {
    report("starting", "Подключение…");
    try {
      handle = window.WsScrcpy.startStream(document.body, device, {
        deviceKind: "phone",
        audio: params.get("audio") === "true",
        keyboard: true,
        ...(fast ? { codec: "h264" } : {}),
        maxFps: fast ? 30 : 15,
        bitrate,
        fitToScreen: false,
        maxSize,
        iFrameInterval: 2,
        onConnect: (info) =>
          !paused && report("connected", "", info.codec, info.resolution),
        onDisconnect: () =>
          !paused &&
          report("error", "Поток прерван. Обновите страницу для подключения."),
        onError: () =>
          !paused &&
          report("error", "Не удалось открыть поток. Проверьте вход в панель."),
      });
    } catch {
      report("error", "Ошибка видеоплеера");
    }
  }
  function stop() {
    paused = true;
    clearTimeout(sleep);
    handle?.stop();
    handle = null;
  }
  function visibility() {
    clearTimeout(sleep);
    if (document.hidden) {
      sleep = setTimeout(() => {
        stop();
        report("paused", "Поток приостановлен");
      }, 3000);
    } else if (paused) {
      // A fresh document also retires pending SDK probes and event handlers.
      location.reload();
    }
  }
  addEventListener("pagehide", stop);
  addEventListener("pageshow", (event) => {
    if (event.persisted) visibility();
  });
  document.addEventListener("visibilitychange", visibility);
  if (document.hidden) {
    paused = true;
    report("paused", "Поток приостановлен");
  } else start();
})();
