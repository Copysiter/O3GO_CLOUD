// Requires Playwright for Node.js and Chromium (or an installed Chrome).
// Run: node tests/stream_ui_test.cjs
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require(
  require.resolve("playwright", {
    paths: [path.resolve(__dirname, "../ui"), __dirname],
  }),
);

async function main() {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    browser = await chromium.launch({ channel: "chrome" });
  }
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const snapshot = async () => {
      await click("Действия · test-1");
      await page.getByRole("menuitem", { name: "Снимок", exact: true }).click();
      await page.waitForFunction(
        () => document.getElementById("screen")?.naturalWidth > 0,
      );
    };
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const commands = [];
    const phones = [
      {
        name: "test-1",
        port: 5601,
        state: "running",
        android: "13",
        proxy: null,
      },
    ];
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=",
      "base64",
    );
    let thumbs = 0,
      snapshots = 0,
      releaseSnapshot;
    let releasePreview;
    const firstPreview = new Promise((resolve) => {
      releasePreview = resolve;
    });
    await context.route("http://127.0.0.1:8000/**", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<!doctype html><title>Test stream</title><script>parent.postMessage({type:"cp-stream",state:"connected",device:"127.0.0.1:5601",codec:"h264",resolution:"394x832"},"http://127.0.0.1:8200")</script>',
      }),
    );
    await context.route("http://127.0.0.1:8200/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === "/")
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: readFileSync(
            path.join(__dirname, "../cloudphones/index.html"),
            "utf8",
          ),
        });
      if (pathname === "/api/me")
        return route.fulfill({
          json: {
            name: "admin",
            display: "Администратор",
            role: "admin",
            role_title: "Администратор",
            perms: [
              "view",
              "control",
              "apps",
              "settings",
              "archive",
              "users",
              "files",
              "api_keys",
              "proxy",
              "checks",
              "create",
              "delete",
            ],
            must_change: false,
          },
        });
      if (pathname === "/api/phones") return route.fulfill({ json: phones });
      if (pathname === "/api/navigation")
        return route.fulfill({ json: { archives: 0, groups: [] } });
      if (pathname === "/api/metrics")
        return route.fulfill({
          json: {
            cpu: 7,
            memory: 21,
            memoryTotal: 98,
            disk: 11,
            diskTotal: 150,
            network: 1.3,
          },
        });
      if (pathname === "/api/phones/test-1") {
        commands.push(route.request().postDataJSON());
        assert.equal(route.request().headers()["x-panel"], "1");
        return route.fulfill({ json: {} });
      }
      if (pathname.endsWith("/screen")) {
        const format = new URL(route.request().url()).searchParams.get(
          "format",
        );
        if (format === "thumb" && ++thumbs === 1) await firstPreview;
        if (format === "thumb" || format === "png")
          return route.fulfill({ contentType: "image/png", body: png });
        assert.equal(format, "jpeg");
        snapshots++;
        if (snapshots === 2)
          await new Promise((resolve) => {
            releaseSnapshot = resolve;
          });
        try {
          await route.fulfill({ contentType: "image/png", body: png });
        } catch (e) {
          if (!/closed|handled|cancel|abort/i.test(e.message)) throw e;
        }
        return;
      }
      throw new Error("Unexpected request: " + route.request().url());
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { readText: async () => "Тест\nвставки" },
      });
      window.liveImageURLs = new Set();
      const create = URL.createObjectURL.bind(URL),
        revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        window.liveImageURLs.add(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        window.liveImageURLs.delete(url);
        return revoke(url);
      };
    });
    await page.goto("http://127.0.0.1:8200/");
    const dots = page.locator(".preview.off .power-disk .preview-dots circle");
    await dots.first().waitFor();
    assert.deepEqual(
      await dots.evaluateAll((els) =>
        els.map((el) => el.getAnimations()[0].effect.getTiming().delay),
      ),
      [0, 180, 360],
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await dots.evaluateAll((els) => els.flatMap((el) => el.getAnimations()).length),
      0,
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const preview = page.locator(".preview");
    assert.equal(await preview.innerText(), "Загрузка снимка…");
    assert.equal(await preview.locator(".hover-open").count(), 0);
    const loadingSize = await preview.boundingBox();
    releasePreview();
    await page.waitForSelector(".preview img:visible");
    assert.equal(await preview.locator(".power-disk").count(), 0);
    assert.deepEqual(await preview.boundingBox(), loadingSize);
    assert.equal(await page.locator("nav svg.lucide-calendar-days").count(), 1);
    assert.equal(await page.locator(".summary svg.lucide-wifi").count(), 1);
    await snapshot();
    assert.equal(await page.locator(".viewer-keys button").count(), 3);
    assert.deepEqual(
      await page.locator(".viewer-actions button").allTextContents(),
      ["Ввод текста", "Ссылка", "Файл APK", "Приложения"],
    );
    assert.equal(
      await page.locator(".viewer-meta dd").nth(1).textContent(),
      "720 × 1520",
    );
    for (const key of ["Назад", "Домой", "Недавние", "Приложения"])
      await click(key);
    for (const name of ["Стереть", "Ввод", "Дисплей"]) {
      await click("Ещё действия");
      await page.getByRole("menuitem", { name, exact: true }).click();
    }
    assert.deepEqual(commands, [
      { action: "key", key: "back" },
      { action: "key", key: "home" },
      { action: "key", key: "recent" },
      { action: "apps" },
      { action: "key", key: "delete" },
      { action: "key", key: "enter" },
      { action: "key", key: "power" },
    ]);
    const deadline = Date.now() + 5000;
    while (!releaseSnapshot && Date.now() < deadline)
      await page.waitForTimeout(20);
    assert.ok(
      releaseSnapshot,
      "A second snapshot request must arrive within five seconds",
    );
    await click("Быстрее");
    releaseSnapshot();
    async function streamURL() {
      const frame = page.locator('#streamFrame[src*="phone.html"]');
      await frame.waitFor();
      await page
        .locator('.viewer-quality .helper[data-hint="H.264 · 394 × 832"]')
        .waitFor();
      return new URL(await frame.getAttribute("src"));
    }
    let url = await streamURL();
    assert.equal(
      await page.locator(".viewer-quality .helper").textContent(),
      "H.264 · 30 кадр/с",
    );
    assert.equal(url.searchParams.get("device"), "127.0.0.1:5601");
    assert.equal(url.searchParams.get("codec"), "h264");
    assert.equal(url.searchParams.get("maxFps"), "30");
    assert.equal(url.searchParams.get("audio"), "false");
    const streamFrame = page.frames().find((frame) => frame.url().includes("phone.html"));
    assert.ok(streamFrame, "stream iframe must be available");
    await streamFrame.evaluate(() =>
      parent.postMessage(
        { type: "cp-touch", device: "127.0.0.1:5601", phase: "down", x: 0.5, y: 0.5 },
        "http://127.0.0.1:8200",
      ),
    );
    await page.locator(".touch-fx .touch-mark.press").waitFor();
    await streamFrame.evaluate(() =>
      parent.postMessage(
        { type: "cp-touch", device: "127.0.0.1:5601", phase: "up", x: 0.5, y: 0.5, ms: 200 },
        "http://127.0.0.1:8200",
      ),
    );
    await page.locator(".touch-fx .touch-mark.tap").waitFor();
    assert.equal(await page.locator("#viewer").isVisible(), false);
    await page.waitForTimeout(500);
    assert.equal(
      snapshots,
      2,
      "Screenshot capture must stop while video is open",
    );
    assert.equal(
      await page.locator("#screen").count(),
      0,
      "A stale response must not restore the snapshot",
    );
    assert.equal(
      await page.evaluate(() => window.liveImageURLs.size),
      0,
      "All object URLs must be released",
    );
    await click("Авто");
    url = await streamURL();
    assert.equal(url.searchParams.has("codec"), false);
    assert.equal(url.searchParams.has("maxFps"), false);
    await click("Ещё действия");
    assert.equal(
      await page
        .getByRole("menuitem", { name: "Открыть отдельно" })
        .getAttribute("href"),
      url.href,
    );
    await page.getByRole("menuitemcheckbox", { name: "Звук" }).click();
    assert.equal((await streamURL()).searchParams.get("audio"), "true");
    await click("Ещё действия");
    await page.getByRole("menuitem", { name: "Переподключить" }).click();
    await streamURL();
    assert.deepEqual(commands.slice(7), Array(4).fill({ action: "connect" }));
    await click("Ещё действия");
    const pngDownload = page.getByRole("menuitem", { name: "Скачать PNG" });
    assert.equal(
      await pngDownload.getAttribute("href"),
      "/api/phones/test-1/screen?format=png",
    );
    assert.equal(await pngDownload.getAttribute("download"), "test-1.png");
    await page.keyboard.press("Escape");
    await click("Ввод текста");
    await click("Вставить с компьютера");
    assert.equal(await page.locator("#send-text").inputValue(), "Тест\nвставки");
    assert.equal(commands.at(-1).action, "connect");
    await click("Ввести");
    await page.locator("#send-text").waitFor({ state: "detached" });
    assert.deepEqual(commands.at(-1), { action: "text", text: "Тест\nвставки" });
    await click("Закрыть");
    await page.waitForSelector("#streamFrame", { state: "detached" });
    await snapshot();
    assert.ok(snapshots > 2, "Snapshot mode must work after video closes");
    const screenBox = await page.locator("#screen").boundingBox();
    await page.locator("#screen").click();
    await page.locator(".touch-fx .touch-mark.tap").waitFor();
    for (let i = 0; i < 100 && commands.at(-1)?.action !== "tap"; i++)
      await page.waitForTimeout(20);
    await page.mouse.move(screenBox.x + screenBox.width / 2, screenBox.y + screenBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.locator(".touch-fx .touch-mark.hold").waitFor();
    for (let i = 0; i < 100 && commands.at(-1)?.action !== "swipe"; i++)
      await page.waitForTimeout(20);
    assert.equal(commands.at(-1).action, "swipe");
    assert.equal(commands.at(-1).x1, commands.at(-1).x2);
    assert.equal(commands.at(-1).y1, commands.at(-1).y2);
    await click("Закрыть");
    await page.waitForSelector(".preview img:visible");
    const toggleTiles = async () => {
      await click("Настройки");
      await page
        .getByRole("switch", { name: "Обновлять превью телефонов" })
        .click();
      await click("Сохранить");
    };
    const size = () =>
      page
        .locator(".preview")
        .first()
        .evaluate((el) => [el.offsetWidth, el.offsetHeight]);
    const liveSize = await size();
    await toggleTiles();
    await page.waitForSelector(".preview.off .power-disk");
    assert.deepEqual(await size(), liveSize);
    await page.waitForFunction(() => window.liveImageURLs.size === 0);
    const before = thumbs;
    Object.assign(phones[0], { group: "Стенд", idle: 5, root: true });
    phones.push({
      name: "test-2",
      state: "exited",
      android: "13",
      wanted: false,
    });
    await page.reload();
    await page.getByRole("button", { name: "Открыть test-1" }).waitFor();
    assert.equal(
      await page.locator(".preview.off").first().innerText(),
      "Открыть экран",
    );
    assert.equal(
      await page.locator(".preview img, .preview .hover-open").count(),
      0,
    );
    assert.equal(await page.locator(".preview.off .power-disk").count(), 2);
    assert.equal(await page.locator(".device-detail svg").count(), 2);
    assert.equal(
      await page.locator(".preview.off").last().innerText(),
      "Включить",
    );
    await click("Показать группу Стенд");
    await page.waitForFunction(
      () => document.querySelectorAll(".phone-card").length === 1,
    );
    await click("Открыть test-1");
    await page.locator(".viewer-keys").waitFor();
    await click("Закрыть");
    assert.equal(thumbs, before);
    await toggleTiles();
    await page.waitForSelector(".preview img:visible");
    assert.ok(thumbs > before);
    await click("Список");
    await page.waitForFunction(() => window.liveImageURLs.size === 0);
    const settingsButton = page.getByRole("button", { name: "Настройки", exact: true });
    const tooltip = page.locator("#site-tooltip");
    await settingsButton.hover();
    await page.waitForFunction(() => {
      const node = document.querySelector("#site-tooltip");
      return node && !node.hidden && node.textContent.trim();
    });
    assert.equal(await tooltip.innerText(), "Настройки");
    assert.equal(await settingsButton.getAttribute("title"), null);
    assert.equal(await settingsButton.getAttribute("data-hint"), "Настройки");
    await click("Настройки");
    const hintSwitch = page.getByRole("switch", { name: "Подсказки при наведении" });
    assert.equal(await hintSwitch.isChecked(), true);
    await hintSwitch.click();
    await click("Сохранить");
    assert.equal(await page.evaluate(() => localStorage.getItem("cp.hints")), "false");
    await page.mouse.move(0, 0);
    await settingsButton.hover();
    await page.waitForTimeout(650);
    assert.equal(await tooltip.isVisible(), false);
    await click("Настройки");
    await hintSwitch.click();
    await click("Сохранить");
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      const node = document.querySelector('button[aria-label="Настройки"]');
      node.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "touch" }));
    });
    await page.waitForTimeout(650);
    assert.equal(await tooltip.isVisible(), false);
    await settingsButton.hover();
    await page.waitForFunction(() => !document.querySelector("#site-tooltip").hidden);
    await page.mouse.move(0, 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: Lucide icons, video settings, screenshot cancellation, stale frames, URL cleanup, close and reopen",
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
