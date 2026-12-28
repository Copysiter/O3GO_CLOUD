// Real session cookies and temporary SQLite storage, no Docker or external services.
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { once } = require("node:events");
const { chromium } = require(
  require.resolve("playwright", { paths: [path.resolve(__dirname, "../ui")] }),
);

async function run() {
  const proc = spawn("python3", ["-B", "preview.py", "--port", "0"], {
    cwd: path.resolve(__dirname, ".."),
    stdio: ["ignore", "pipe", "inherit"],
  });
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  let browser;
  try {
    const origin = (await lines.next()).value?.match(
      /http:\/\/127\.0\.0\.1:\d+/,
    )?.[0];
    const secret = (await lines.next()).value?.split(" ").at(-1);
    if (!origin || !secret) throw Error("preview.py did not start");
    browser = await chromium
      .launch()
      .catch(() => chromium.launch({ channel: "chrome" }));
    const page = await browser.newPage({
      viewport: { width: 1366, height: 840 },
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.setDefaultTimeout(5000);
    const role = (role, name) =>
      page.getByRole(role, { name, exact: true }).first();
    const click = (name) => role("button", name).click();
    const field = (name, value) =>
      page.locator('input[name="' + name + '"]').fill(value);
    const text = (name) =>
      page.getByText(name, { exact: true }).first().waitFor();
    const login = async (name, password) => {
      await field("login", name);
      await field("password", password);
      await click("Войти");
    };
    const get = async (path) =>
      (await page.request.get(origin + "/api/" + path)).json();
    const pick = async (name, option) => {
      await role("combobox", name).click();
      await role("option", option).click();
    };
    const screenshot = async (tag) => {
      if (process.env.CP_SHOTS)
        await page.screenshot({
          path: process.env.CP_SHOTS + "/" + tag + ".png",
        });
    };
    const save = () =>
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Сохранить", exact: true })
        .click();
    page.on("pageerror", (err) => console.error(err.message));
    await page.goto(origin);
    await text("Вход в панель");
    await screenshot("login");
    await login("admin", secret);
    await text("demo-google");
    await page.waitForTimeout(300);
    await screenshot("devices");
    await click("Прокси");
    await click("Список прокси");
    await click("Добавить прокси");
    await page.locator("#lines").fill("203.0.113.31:4000\n203.0.113.32:4000");
    await save();
    await text("SOCKS5 203.0.113.31:4000");
    await click("Проверить все");
    await page.getByText("Проверено 2 · Ошибок 0").waitFor();
    await click("Телефоны");
    await click("Шаблоны");
    await click("Новый шаблон");
    await field("title", "Образец");
    await save();
    await text("Образец");
    await click("Создать телефон");
    await field("name", "series");
    await field("count", "2");
    await field("group", "Test");
    await pick("Подключение", "Каждому свой свободный · 2");
    await screenshot("create");
    await click("Создать");
    await text("Результаты создания");
    await page.keyboard.press("Escape");
    const group = (await get("phones")).filter((x) => x.group === "Test");
    assert.equal(group.length, 2);
    assert.equal(new Set(group.map((x) => x.proxy)).size, 2);
    assert.ok(group.every((x) => x.android === "14" && x.google));
    await click("Устройства");
    await click("Выбрать");
    await page.getByRole("checkbox", { name: "Выбрать series-01" }).click();
    await click("Список");
    await page.getByRole("checkbox", { name: "Выбрать series-02" }).click();
    await click("Ещё");
    await pick("Действие", "Добавить метку");
    await field("tag", "Проверено");
    await click("Добавить метку");
    await text("Готово · 2 из 2");
    await click("Закрыть");
    assert.equal(
      (await get("phones")).filter((x) => x.tags.includes("Проверено")).length,
      2,
    );
    await click("Приложения");
    await click("Загрузить приложение");
    const apk = execFileSync("python3", [
      "-c",
      'import io, zipfile, sys; f=io.BytesIO(); z=zipfile.ZipFile(f,"w"); z.writestr("AndroidManifest.xml",b""); z.close(); sys.stdout.buffer.write(f.getvalue())',
    ]);
    await page
      .locator("#upload-apk")
      .setInputFiles({
        name: "demo.apk",
        mimeType: "application/octet-stream",
        buffer: apk,
      });
    await screenshot("apk");
    await save();
    await text("demo.apk");
    await click("Установить");
    await role("switch", "demo-google").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Установить" })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await click("API");
    await click("Создать ключ");
    await field("name", "Программа проверки");
    await save();
    await text("Ключ создан");
    assert.match(
      await page.getByRole("dialog").locator("code").innerText(),
      /^cp_/,
    );
    await click("Закрыть");
    await text("Программа проверки");
    assert.equal((await get("keys")).keys[0].rights, "view");
    await click("Знания");
    await click("Заметки");
    await click("Добавить заметку");
    await field("title", "Общая");
    await page.locator("textarea").fill("Документ");
    await save();
    await page.locator("summary").filter({ hasText: "Общая" }).click();
    await text("Документ");
    await page.setViewportSize({ width: 375, height: 720 });
    await click("Меню");
    await click("Телефоны");
    await click("Плитки");
    await screenshot("mobile");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS fleet UI, real panel routes, template, free proxies, cross-layout multi-select, APK, notes, API keys",
    );
  } finally {
    await browser?.close();
    if (proc.exitCode === null) {
      const ended = once(proc, "exit");
      proc.kill("SIGINT");
      await ended;
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
