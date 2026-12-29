// Verify the real Player and Tools components without a server or a phone.
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const ui = path.resolve(__dirname, "../ui");
const { chromium } = require(require.resolve("playwright", { paths: [ui] }));
const { build } = require(require.resolve("esbuild", { paths: [ui] }));
async function main() {
  const css = execFileSync(
    process.execPath,
    [
      "node_modules/@tailwindcss/cli/dist/index.mjs",
      "-i",
      "src/style.css",
      "--minify",
    ],
    { cwd: ui, maxBuffer: 5000000 },
  );
  const js = (
    await build({
      stdin: {
        contents: [
          'import {createRoot} from "react-dom/client"',
          'import {Player} from "./src/screen"',
          'import {Tools} from "./src/tools"',
          'const phone={name:"demo",android:13,root:true,state:"running",port:5601,screen:{width:720,height:1520},conditions:{network:""},log:"выключен"}',
          'const view=location.search.includes("view")',
          'const me={role:view?"viewer":"admin",perms:view?["view"]:["view","control","apps","files","settings","archive"]}',
          "const tools=<Tools phone={phone} me={me} refresh={async()=>{}} notify={()=>{}} form={()=>{}}/>",
          'createRoot(document.getElementById("root")).render(<Player phone={phone} phones={[phone]} preferences={{mode:"fast",audio:false}} tools={tools} canControl={!view} onPower={view?null:()=>{}} onClose={()=>{}}/>)',
        ].join("\n"),
        loader: "jsx",
        resolveDir: ui,
      },
      bundle: true,
      jsx: "automatic",
      write: false,
      define: { "process.env.NODE_ENV": '"production"' },
    })
  ).outputFiles[0].text;
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4500);
    const errors = [],
      commands = [];
    let frames = 0,
      recording = false;
    page.on("pageerror", (e) => errors.push(e.message));
    const body =
      '<!doctype html><html data-scale="large" class="dark" lang="ru"><head><meta charset="UTF-8"><style>' +
      css +
      '</style></head><body><div id="root"></div><script>' +
      js.replaceAll("</script", "<\\/script") +
      "</script></body></html>";
    await page.route("http://127.0.0.1:8000/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<script>parent.postMessage({type:"cp-stream",state:"error",device:"127.0.0.1:5601"},"http://127.0.0.1:8200")</script>',
      }),
    );
    await page.route("http://127.0.0.1:8200/**", (route) => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname;
      if (pathname === "/")
        return route.fulfill({ contentType: "text/html; charset=utf-8", body });
      if (pathname.endsWith("/screen")) {
        frames++;
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1520" />',
        });
      }
      if (req.method() === "POST") {
        const cmd =
          req.headers()["content-type"] === "application/json"
            ? req.postDataJSON()
            : { action: "upload" };
        commands.push(cmd);
        if (cmd.action === "record") recording = cmd.on;
        return route.fulfill({ json: { ok: true } });
      }
      const fixtures = {
        conditions: {
          choices: [
            {
              id: "network",
              title: "Сеть",
              options: [
                { id: "", title: "Обычная" },
                { id: "3g", title: "Медленная" },
              ],
            },
          ],
          events: { memory: "Нехватка памяти" },
        },
        numbers: { app: "test.one", memory: 100, frames: 40, slow: 5 },
        failures: [
          {
            time: 100,
            app: "test.one",
            kind: "crash",
            own: true,
            reason: "Сбой",
          },
        ],
        installed: [{ package: "test.one" }],
        files: [{ path: "Download/demo.txt", time: 100, size: 20 }],
        log: [
          {
            time: 100,
            host: "127.0.0.1",
            protocol: "tcp",
            app: "test.one",
            port: 1234,
          },
        ],
        accessibility: [
          { component: "test.one/Reader", package: "test.one", on: false },
        ],
        modules: [{ id: "sample", name: "Test module", state: "on" }],
        record: { on: recording, available: true },
      };
      const json = fixtures[pathname.split("/").pop()];
      if (!json) errors.push(pathname);
      return route.fulfill({ json: json || {} });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click();
    const back = () => click("К списку инструментов");
    await page.goto("http://127.0.0.1:8200/");
    await button("Снимки · вернуть видео").waitFor();
    await page.locator("#screen:visible").waitFor();
    await page.locator("#screen").hover();
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(170);
    assert.equal(commands.at(-1).action, "swipe");
    assert.equal(commands.at(-1).y1 - commands.at(-1).y2, 216);
    assert.equal(await page.locator("#streamFrame").count(), 0);
    await click("Инструменты");
    await click("Условия и события");
    await page.getByRole("combobox", { name: "Сеть" }).click();
    await page.getByRole("option", { name: "Медленная" }).click();
    await click("Применить");
    await back();
    assert.deepEqual(commands.at(-1), {
      action: "conditions",
      set: { network: "3g" },
    });
    await click("Диагностика");
    await page.getByText("Кадры · 40, медленные · 5").waitFor();
    await back();
    await click("Спецвозможности");
    await page.getByRole("switch").click();
    await click("Отмена");
    assert.ok(!commands.some((c) => c.action === "accessibility"));
    await page.getByRole("switch").click();
    await click("Включить");
    await back();
    assert.equal(commands.at(-1).on, true);
    await click("Приложения");
    await click("Очистить данные");
    await click("Отмена");
    assert.ok(!commands.some((c) => c.action === "clear"));
    await back();
    await click("Модули Magisk");
    await button("Удалить sample").waitFor();
    await back();
    await click("Соединения");
    await page.getByText(/TCP · 127/).waitFor();
    await back();
    await click("Запись экрана");
    await click("Начать запись");
    await click("Начать");
    await click("Остановить запись");
    await button("Начать запись").waitFor();
    await back();
    await click("Файлы");
    await page.locator("input[type=file]").setInputFiles({
      name: "demo2.txt",
      buffer: Buffer.from("data"),
      mimeType: "text/plain",
    });
    await back();
    assert.equal(commands.at(-1).action, "upload");
    await click("Нажать по тексту");
    await page.locator("#tap-text").fill("Продолжить");
    await click("Найти и нажать");
    await back();
    assert.deepEqual(commands.at(-1), {
      action: "tap_text",
      text: "Продолжить",
    });
    for (const [width, height] of [
      [1440, 900],
      [1200, 680],
      [390, 844],
      [320, 640],
    ]) {
      await page.setViewportSize({ width, height });
      for (const name of ["Экран", "Инструменты"]) {
        await click(name);
        const dims = await page.locator(".player").evaluate((el) => ({
          width: el.scrollWidth,
          inner: el.clientWidth,
          top: el.getBoundingClientRect().top,
          bottom: el.getBoundingClientRect().bottom,
        }));
        assert.ok(
          dims.width <= dims.inner + 1 &&
            dims.top >= -1 &&
            dims.bottom <= height + 1,
          JSON.stringify({ name, width, height, dims }),
        );
        if (process.env.STREAM_TEST_SHOTS) {
          await page.waitForTimeout(250);
          await page.screenshot({
            path: path.join(
              process.env.STREAM_TEST_SHOTS,
              width + "-" + name + ".png",
            ),
          });
        }
      }
    }
    const before = commands.length;
    await page.goto("http://127.0.0.1:8200/?view");
    await page.locator("#screen:visible").click();
    await page.mouse.wheel(0, 120);
    await click("Инструменты");
    // A viewer can inspect the model / masking section (read-only) as well as diagnostics.
    assert.equal(await page.locator(".tool-link").count(), 2);
    assert.equal(commands.length, before);
    await page.waitForTimeout(1700);
    const idle = frames;
    await page.waitForTimeout(1100);
    assert.ok(frames - idle <= 2 && frames - idle >= 1, "JPEG idle cadence");
    assert.deepEqual(errors, []);
    console.log(
      "PASS: fallback, permissions, idle polling, tools, confirmation, uploads and responsive viewer",
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
