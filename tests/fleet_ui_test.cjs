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
    const favicon = await page.locator('link[rel="icon"]').getAttribute("href");
    const mark = decodeURIComponent(favicon);
    assert.doesNotMatch(mark, /<rect/);
    assert.equal(mark.match(/<path /g)?.length, 2);
    await screenshot("login");
    await login("admin", secret);
    await text("demo-google");
    await page.waitForTimeout(300);
    await screenshot("devices");
    const rail = page.locator(".rail");
    const header = page.locator(".bar");
    assert.equal(
      await rail.evaluate((el) => getComputedStyle(el).position),
      "fixed",
    );
    assert.ok(Math.abs((await rail.boundingBox()).width - 1366 * 0.16) < 1);
    assert.equal((await header.boundingBox()).height, 73);
    assert.equal(await header.locator(".subnav button svg").count(), 3);
    const badge = header.locator(".subnav small");
    await badge.waitFor();
    const badgeBox = await badge.boundingBox();
    assert.equal(badgeBox.width, badgeBox.height);
    assert.ok(badgeBox.width >= 22);
    assert.equal(await badge.evaluate((el) => getComputedStyle(el).borderRadius), "50%");
    assert.equal(await page.locator(".rail-brand .brand-mark path").count(), 3);
    await page.setViewportSize({ width: 1366, height: 490 });
    const bounds = async () =>
      Promise.all(
        [rail, page.locator(".rail-brand"), page.locator(".rail-bottom")].map(
          (el) => el.boundingBox(),
        ),
      );
    const initial = await bounds();
    assert.equal((await header.boundingBox()).height, 64);
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      document.querySelector(".rail nav").scrollTop = 500;
    });
    assert.ok(
      await page.evaluate(
        () => scrollY > 0 && document.querySelector(".rail nav").scrollTop > 0,
      ),
    );
    assert.deepEqual(await bounds(), initial);
    await click("Свернуть меню");
    for (const height of [490, 840]) {
      await page.setViewportSize({ width: 1366, height });
      assert.ok((await rail.boundingBox()).width < 72);
      const hovered = rail.locator(".side-section > button:not([aria-current]):visible").first();
      await hovered.hover();
      for (const control of [rail.locator("button[aria-current]"), hovered, rail.locator(".rail-bottom button")]) {
        const box = await control.boundingBox();
        assert.equal(box.width, box.height);
        assert.ok(Math.abs(box.x + box.width / 2 - (await rail.boundingBox()).width / 2) <= 1);
      }
      await screenshot("folded-" + height);
    }
    await click("Развернуть меню");
    await click("Создать группу телефонов");
    await field("group", "Новая");
    await save();
    await click("Группа Новая");
    await click("Удалить пустую группу");
    await role("button", "Группа Новая").waitFor({ state: "detached" });
    await click("Создать группу телефонов");
    await field("group", "Стенд");
    await role("switch", "demo-root").click();
    await save();
    await click("Группа Стенд");
    assert.equal(await page.locator(".phone-card").count(), 1);
    await text("demo-root");
    await click("Устройства");
    await text("demo-google");
    await click("Проверки");
    await text("Проверок пока нет");
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      const box = page.locator(".section-empty");
      const shape = await box.evaluate((el) => [
        Math.round(el.clientHeight + 2),
        el.querySelector("svg").clientWidth,
        getComputedStyle(el.querySelector("h2")).fontSize,
        getComputedStyle(el.querySelector("p")).fontSize,
      ]);
      assert.deepEqual(shape, [width === 1440 ? 309 : 252, 32, "18px", "16px"]);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await page.setViewportSize({ width: 1366, height: 840 });
    await click("Телефоны");
    const phoneProxy = async () =>
      (await get("phones")).find((p) => p.name === "demo-root").proxy;
    await click("Прокси · demo-root");
    await pick("Подключение", "Ввести строку прокси…");
    await page
      .locator("#proxy-value")
      .fill("192.0.2.27:1080:user_c_DE:testpass");
    await click("Проверить");
    await page.locator(".px-details").getByText("203.0.113.7").waitFor();
    assert.ok(!(await phoneProxy()));
    await screenshot("route-test");
    await save();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await phoneProxy(), "SOCKS5 192.0.2.27:1080");
    const cardFlag = page.locator(".device-bottom img.px-country").first();
    await cardFlag.waitFor();
    await cardFlag.evaluate((img) => img.decode());
    for (const [width, w, h] of [[1366, 18, 13], [725, 16, 11], [440, 14, 10]]) {
      await page.setViewportSize({ width, height: 840 });
      const box = await cardFlag.boundingBox();
      assert.deepEqual([box.width, box.height], [w, h]);
    }
    await page.setViewportSize({ width: 1366, height: 840 });
    const summary = await get("phones/demo-root/proxy?summary");
    assert.equal(summary.connection.country, "DE");
    assert.doesNotMatch(JSON.stringify(summary), /user_c_DE|testpass/);
    await click("Прокси · demo-root");
    await click("Сменить страну");
    await pick("Новая страна", "Япония");
    await click("Применить");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(
      (await get("phones/demo-root/proxy?summary")).connection.country,
      "JP",
    );
    await click("Прокси · demo-root");
    await pick("Подключение", "Без прокси · IP сервера");
    await click("Убрать прокси");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.ok(!(await phoneProxy()));
    await click("Прокси");
    await text("Пока нет прокси");
    await click("Свободные");
    await click("Импорт");
    assert.equal((await page.getByRole("dialog").boundingBox()).width, 624);
    await click("Пример");
    await text("Новых — 2 · повторов — 1");
    await page.locator("#lines").fill("203.0.113.31:4000\n\n999.0.113.32:4000");
    await page.getByText("Строка 3:").waitFor();
    assert.ok(await role("button", "Добавить").isDisabled());
    assert.equal((await get("pool")).length, 0);
    await page.locator("#lines").fill("203.0.113.31:4000\n203.0.113.32:4000");
    await text("Новых — 2 · повторов — 0");
    await click("Добавить");
    await page.getByText("203.0.113.31:4000").first().waitFor();
    await page.getByLabel("Поиск прокси").fill("203.0.113.31");
    await text("Проверить найденные");
    await click("Проверить");
    await text("Прокси работает · 203.0.113.7");
    const flags = page.locator('.px-grid img[alt="Мексика"]');
    await flags.first().waitFor();
    const flagBox = await flags.first().boundingBox();
    assert.deepEqual([flagBox.width, flagBox.height], [18, 13]);
    assert.equal(await flags.count(), 1);
    await click("Очистить поиск");
    await click("Проверить все");
    await page.getByText("Проверено 2 · Ошибок 0").waitFor();
    await flags.nth(1).waitFor();
    await flags.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
    assert.match(await flags.first().getAttribute("src"), /^\/flags\/4x3\/mx\.svg/);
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
    await pick("Прокси", "Каждому свой свободный · 2");
    await page.getByText("Оформление экрана").click();
    await page.getByRole("switch", { name: "Однотонный фон" }).click();
    const swatches = page.locator(".home-colors button");
    assert.equal(await swatches.count(), 10);
    assert.equal(await swatches.locator("span").first().evaluate((el) =>
      getComputedStyle(el).backgroundImage), "none");
    await click("Бирюза");
    assert.equal(await role("button", "По очереди").getAttribute("aria-pressed"), "false");
    await click("По очереди");
    assert.equal(await swatches.first().getAttribute("aria-pressed"), "true");
    await click("Бирюза");
    await screenshot("create");
    await click("Создать");
    await text("Результаты создания");
    await page.keyboard.press("Escape");
    const group = (await get("phones")).filter((x) => x.group === "Test");
    assert.equal(group.length, 2);
    assert.ok(group.every((x) => x.background === "teal" && !x.problem));
    assert.equal(new Set(group.map((x) => x.proxy)).size, 2);
    assert.ok(group.every((x) => x.android === "14" && x.google));
    await click("Выбрать");
    const bulk = page.locator(".bulk");
    await text("Отметьте телефоны");
    await bulk.getByRole("checkbox").click();
    await text("Выбрано 5");
    await bulk.getByRole("checkbox").click();
    await page.getByRole("checkbox", { name: "Выбрать series-1" }).click();
    assert.equal(
      await bulk.getByRole("checkbox").getAttribute("aria-checked"),
      "mixed",
    );
    await screenshot("bulk-grid");
    await click("Перенести выбранные в архив");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    for (const width of [320, 375, 768, 1366]) {
      await page.setViewportSize({ width, height: width < 500 ? 710 : 840 });
      const box = await bulk.boundingBox();
      assert.ok(
        box.height < 60 &&
          box.x >= 0 &&
          box.x + box.width <= width &&
          box.y + box.height < page.viewportSize().height,
        JSON.stringify({ width, box }),
      );
      if (width === 375) {
        await screenshot("bulk-phone");
        const notice = await page
          .locator(".panel-notice")
          .first()
          .boundingBox({ timeout: 300 })
          .catch(() => null);
        if (notice) assert.ok(notice.y + notice.height < box.y);
        await click("Ещё");
        await role("menuitem", "Добавить метку").waitFor();
        await screenshot("bulk-menu-phone");
        await page.keyboard.press("Escape");
      }
    }
    await click("Список");
    await page.getByRole("checkbox", { name: "Выбрать series-2" }).click();
    await click("Ещё");
    await role("menuitem", "Добавить метку").waitFor();
    assert.equal(await page.locator(".batch-menu [role=group]").count(), 4);
    await screenshot("bulk-menu");
    await role("menuitem", "Назначить прокси").click();
    await pick("Подключение", "SOCKS5 203.0.113.31:4000");
    assert.equal(
      await page
        .locator(".batch-plans b")
        .getByText("SOCKS5 203.0.113.31:4000")
        .count(),
      2,
    );
    await click("Отмена");
    await click("Ещё");
    await role("menuitem", "Добавить метку").click();
    await field("tag", "Проверено");
    await click("Добавить метку");
    await text("Готово · 2 из 2");
    await click("Закрыть");
    assert.equal(
      (await get("phones")).filter((x) => x.tags.includes("Проверено")).length,
      2,
    );
    await click("Прокси");
    await page.locator(".px-grid").waitFor();
    assert.equal(await page.locator(".px-grid tbody tr").count(), 2);
    await click("Свободные");
    await text("Нет свободных прокси");
    await click("Все прокси");
    await click("Добавить прокси");
    await field("title", "Берлин");
    await pick("Страна", "Германия");
    await field("host", "proxy.example.org");
    await click("Добавить");
    await text("Берлин");
    await page
      .locator(".px-link")
      .filter({ hasText: "Берлин" })
      .first()
      .click();
    await text("Нет назначений");
    await page.getByText("Показать строку").click();
    await text("socks5://proxy.example.org:1080");
    await click("Готово");
    await click("Действия с прокси Берлин");
    await role("menuitem", "Изменить прокси").click();
    await field("title", "Берлин QA");
    await save();
    await text("Берлин QA");
    await screenshot("proxy");
    await page.setViewportSize({ width: 360, height: 800 });
    await screenshot("proxy-phone");
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector(".px-grid").scrollWidth <=
            document.querySelector(".px-grid").clientWidth,
      ),
    );
    await page.setViewportSize({ width: 1366, height: 840 });
    await click("Свободные");
    await text("Берлин QA");
    assert.equal(await page.locator(".px-grid tbody tr").count(), 1);
    await click("Назначить");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Назначить", exact: true })
      .click();
    await text("Нет свободных прокси");
    await click("Приложения");
    await click("На телефонах");
    await role("table", "Телефон").waitFor();
    await role("searchbox", "Поиск по разделу").fill("demo-google");
    await role("row", /demo-google/).waitFor();
    assert.equal(await page.locator('[role="row"]:has([role="cell"])').count(), 1);
    await click("Библиотека");
    await click("Загрузить приложение");
    const apk = execFileSync("python3", [
      "-c",
      'import io, zipfile, sys; f=io.BytesIO(); z=zipfile.ZipFile(f,"w"); z.writestr("AndroidManifest.xml",b""); z.close(); sys.stdout.buffer.write(f.getvalue())',
    ]);
    await page.locator("#upload-apk").setInputFiles({
      name: "demo.apk",
      mimeType: "application/octet-stream",
      buffer: apk,
    });
    await screenshot("apk");
    await click("Добавить");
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
    await page.getByRole("dialog").getByRole("button",{name:"Создать ключ"}).click();
    await text("Ключ создан");
    assert.match(
      await page.getByRole("dialog").locator("code").innerText(),
      /^cp_/,
    );
    await click("Закрыть");
    await text("Программа проверки");
    assert.equal((await get("keys")).keys[0].rights, "view");
    await click("База знаний");
    await page.locator(".kb-article").waitFor();
    await text("Сейчас: состояние и план");
    await click("Инструкции");
    await page.locator(".kb-card").first().waitFor();
    await page.locator(".kb-card").first().click();
    await page.locator(".kb-article h2").waitFor();
    await page.locator(".kb-back").click();
    await page.waitForTimeout(200);
    await screenshot("knowledge");
    await click("Заметки");
    await click("Новая заметка");
    await field("title", "Общая");
    await page.locator("textarea").fill("## Цель\n**Документ** для сверки");
    await save();
    await text("Документ");
    await page.getByLabel("Поиск по всей базе знаний").fill("для сверки");
    await page.locator(".kb-card").filter({ hasText: "Общая" }).click();
    await page
      .locator(".sv-article strong")
      .filter({ hasText: "Документ" })
      .waitFor();
    await click("Изменить запись");
    await field("title", "Исправлено");
    await save();
    await page
      .locator(".sv-article h2")
      .filter({ hasText: "Исправлено" })
      .waitFor();
    await page.locator(".kb-back").click();
    await page.setViewportSize({ width: 375, height: 720 });
    await screenshot("knowledge-phone");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Меню");
    await click("Телефоны");
    await click("Плитки");
    await screenshot("mobile");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Создать телефон");
    await field("name", "rotate");
    await field("count", "2");
    await page.getByText("Оформление экрана").click();
    await role("button", "По очереди").waitFor();
    assert.equal(await role("button", "По очереди").getAttribute("aria-pressed"), "true");
    assert.equal(await swatches.count(), 10);
    await swatches.last().scrollIntoViewIfNeeded();
    assert.ok(await swatches.evaluateAll((els) => els.every((e) => {
      const {left, right} = e.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    })));
    await screenshot("rotate-mobile");
    await click("Создать");
    await text("Результаты создания");
    const rotated = (await get("phones")).filter((x) => x.name.startsWith("rotate-"));
    assert.deepEqual(rotated.map((x) => x.background), ["basalt", "graphite"]);
    assert.equal((await get("server")).home.next, "indigo");
    await page.keyboard.press("Escape");
    const dialog = page.getByRole("dialog");
    const noOverflow = async () => {
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      for (const selector of [".form-head", ".form-end"]) {
        const box = await dialog.locator(selector).boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height + 1);
      }
    };
    await page.setViewportSize({ width: 1366, height: 900 });
    await click("Создать телефон");
    await field("name", "Тест Pixel 8");
    await screenshot("phone-new");
    assert.equal((await dialog.boundingBox()).width, 624);
    await pick("Шаблон", "Образец");
    await pick("Система", "Android 13");
    await pick("Профиль экрана", "Pixel 8 · 1080×2400");
    await pick("Автовыключение", "Через 1 час");
    await pick("Прокси", "SOCKS5 203.0.113.31:4000");
    await page.getByText("Язык, часовой пояс и метки").click();
    await click("Подставить по стране прокси");
    assert.equal(await dialog.locator('[name=locale]').inputValue(), "es-MX");
    await field("tags", "Тесты, QA, QA");
    await dialog.locator("textarea").fill("Проверка");
    await field("timezone", "Invalid/Zone");
    await role("switch", "Включить после создания").click();
    await click("Создать");
    await dialog.getByRole("alert").waitFor();
    assert.equal((await get("phones")).length, 7);
    await field("timezone", "Europe/Moscow");
    await click("Создать");
    await dialog.waitFor({state:"hidden"});
    const created = (await get("phones")).find(p=>p.title==="Тест Pixel 8");
    assert.ok(!created.wanted && created.state === "created" && created.proxy);
    assert.deepEqual([created.android, created.screen.id, created.idle, created.tags, created.note, created.timezone],
      ["13", "pixel-8", 60, ["Тесты","QA"], "Проверка", "Europe/Moscow"]);
    const settings = async (label) => {
      await click("Действия · "+label);
      await role("menuitem", "Настройки телефона").click();
      await dialog.locator("input[name=name]").waitFor();
      assert.equal(await dialog.locator("input[name=name]").inputValue(),label);
      assert.ok(await dialog.locator("textarea").isVisible());
    };
    await settings(created.title);
    await screenshot("phone-edit");
    await field("name", "Тест после правок");
    await pick("Профиль экрана", "Обычный, лёгкий · 720×1520");
    await pick("Прокси", "Указать вручную");
    await field("address","203.0.113.70:3128");
    await pick("Протокол","HTTP");
    await pick("Автовыключение","Другое время");
    await field("minutes","48");
    await page.getByText("Оформление экрана").click();
    await role("switch","Однотонный фон").click();
    await click("Хвоя");
    for (const width of [320,375,640,1366]) {
      await page.setViewportSize({ width, height: 710 });
      await dialog.evaluate(el=>el.scrollTop=0);
      await noOverflow();
      if(width===320)await screenshot("edit-mobile");
    }
    await save();
    await dialog.waitFor({state:"hidden"});
    const edited = (await get("phones")).find(p=>p.id===created.id);
    assert.deepEqual([edited.title,edited.name,edited.wanted,edited.screen.id,edited.background,edited.idle,edited.proxy],
        ["Тест после правок",created.name,false,"basic","pine",48,"HTTP 203.0.113.70:3128"]);
    await settings(edited.title);
    assert.equal(await dialog.locator("[name=minutes]").inputValue(),"48");
    await pick("Прокси","Без прокси");
    await save();
    await dialog.waitFor({state:"hidden"});
    assert.equal((await get("phones")).find(p=>p.id===created.id).proxy,null);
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
