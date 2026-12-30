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
    const logout = async () => {
      await page.locator(".account-trigger").click();
      await role("menuitem", "Выйти").click();
      await text("Вход в панель");
    };
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
    await page.goto(origin);
    await text("Вход в панель");
    await fit();
    await click("Светлая тема");
    assert.ok(
      await page.evaluate(
        () => !document.documentElement.classList.contains("dark"),
      ),
    );
    await page.setViewportSize({ width: 375, height: 800 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 840 });
    await login("admin", secret);
    await text("demo-google");
    const post = async (path, data) =>
      page.request.post(origin + "/api/" + path, {
        data,
        headers: { "X-Panel": "1" },
      });
    for (const action of ["archive", "configure", "test"]) {
      const response = await post("archives", { action, storage: "s3" });
      assert.equal(response.status(), 400);
      assert.match((await response.json()).error, /деморежиме/);
    }
    const zip = execFileSync("python3", [
      "-c",
      [
        "import io, sys, zipfile",
        "data = io.BytesIO()",
        "with zipfile.ZipFile(data, 'w') as archive:",
        "    archive.writestr('AndroidManifest.xml', '<manifest/>')",
        "    archive.writestr('module.prop', 'id=demo')",
        "sys.stdout.buffer.write(data.getvalue())",
      ].join("\n"),
    ]);
    for (const path of [
      "apps?name=Demo.apk",
      "phones/demo-root/apk",
      "phones/demo-root/module",
    ]) {
      assert.equal((await post(path, zip)).status(), 200);
    }
    const keyboard = await post("phones/demo-root", {
      action: "text",
      text: "Привет",
    });
    assert.equal(keyboard.status(), 400);
    assert.match((await keyboard.json()).error, /деморежиме/);
    assert.equal(
      (
        await post("phones/demo-root", {
          action: "conditions",
          set: { network: "3g", power: "1" },
        })
      ).status(),
      200,
    );
    const create = await post("phones", {
      name: "preview-phone",
      screen: "pixel-8",
      android: "13",
    });
    assert.equal(create.status(), 200);
    const phones = await (
      await page.request.get(origin + "/api/phones")
    ).json();
    assert.ok(
      phones.some(
        (phone) =>
          phone.name === "preview-phone" &&
          phone.ready &&
          phone.screen.id === "pixel-8",
      ),
    );
    await click("Пользователи");
    await click("Роли");
    await click("Создать роль");
    await field("name", "helpdesk");
    await field("title", "Поддержка");
    await role("switch", "Просмотр телефонов, экранов и журнала").click();
    await click("Добавить");
    await text("Поддержка");
    await click("Права");
    await click("Добавить право");
    await field("name", "data.export");
    await field("title", "Экспорт");
    await role("switch", "Поддержка").click();
    await click("Добавить");
    await text("Экспорт");
    await click("Пользователи");
    await click("Добавить пользователя");
    await field("login", "support");
    await field("display", "Сотрудник");
    await role("combobox", "Роль").click();
    await role("option", "Поддержка").click();
    const temp = "Temporary passphrase for test";
    await field("password", temp);
    await field("again", temp);
    await click("Добавить");
    await text("Сотрудник");
    const permissions = page.getByRole("dialog", { name: "Права доступа" });
    await click("Поддержка");
    await permissions.getByText("Экспорт", { exact: true }).waitFor();
    assert.equal(await permissions.locator('li[data-hint="Разрешено"]').count(), 2);
    assert.ok(await permissions.locator('li[data-hint="Нет доступа"]').count());
    assert.equal(await permissions.getByRole("switch").count(), 0);
    await page.keyboard.press("Escape");
    await permissions.waitFor({ state: "hidden" });
    await fit();
    await page.setViewportSize({ width: 375, height: 800 });
    await click("Поддержка");
    await permissions.getByText("Экспорт", { exact: true }).waitFor();
    await fit();
    await page.keyboard.press("Escape");
    await logout();
    await login("support", temp);
    await text("Смена пароля");
    assert.equal(
      (await page.request.get(origin + "/api/phones")).status(),
      403,
    );
    await field("old", temp);
    await field("password", temp + " changed");
    await field("again", temp + " changed");
    await click("Сменить пароль");
    await text("demo-google");
    const user = await (await page.request.get(origin + "/api/me")).json();
    assert.deepEqual(user.perms, ["data.export", "view"]);
    assert.equal((await page.request.get(origin + "/api/users")).status(), 403);
    assert.equal((await post("phones", { name: "denied" })).status(), 403);
    await page.locator(".account-trigger").click();
    await role("menuitem", "Мой профиль").click();
    await click("Мои права (2)");
    await text("Экспорт");
    await click("Закрыть");
    await fit();
    await logout();
    assert.equal(
      (await page.request.get(origin + "/api/phones")).status(),
      401,
    );
    assert.deepEqual(errors, []);
    console.log("PASS auth UI, database, role restrictions, preview isolation");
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
