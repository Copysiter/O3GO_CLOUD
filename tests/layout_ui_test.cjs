// These requests are all intercepted. No server, Docker or connected phones needed.
const path = require("node:path");
const { chromium } = require(
  require.resolve("playwright", {
    paths: [path.resolve(__dirname, "../ui"), __dirname],
  }),
);
const assert = require("node:assert/strict");
(async () => {
  let b;
  try {
    b = await chromium.launch();
  } catch {
    b = await chromium.launch({ channel: "chrome" });
  }
  const page = await b.newPage({
      viewport: { width: 1366, height: 810 },
      timezoneId: "Europe/Moscow",
    }),
    errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 180));
  });
  page.setDefaultTimeout(10000);
  const btn = (name) => page.getByRole("button", { name, exact: true }).first();
  const click = async (name) => {
    if (
      [
        "Телефоны",
        "Прокси",
        "Журнал",
        "Приложения",
        "API",
        "Пользователи",
      ].includes(name) &&
      page.viewportSize().width <= 860
    )
      await btn("Меню").click();
    await btn(name).click();
  };
  const mock = "http://127.0.0.1:18200/";
  try {
    await page.route("**/*", (route) => route.abort());
    await page.route("**/flags/4x3/de.svg*", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        path: path.resolve(
          __dirname,
          "../ui/node_modules/flag-icons/flags/4x3/de.svg",
        ),
      }),
    );
    await page.route(mock, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        path: path.resolve(__dirname, "../cloudphones/index.html"),
      }),
    );
    await page.clock.setFixedTime(new Date("2024-03-01T12:00:00Z"));
    const name = "w".repeat(24);
    const events = [
      {
        name: "demo",
        actor: "admin",
        action: "start",
        level: "info",
        at: Date.parse("2024-03-01T04:51:50Z"),
      },
      {
        name,
        action: "create",
        level: "warning",
        at: Date.parse("2024-02-29T21:15:00Z"),
      },
      {
        name: "old",
        actor: "manager",
        action: "check",
        level: "error",
        at: Date.parse("2024-02-29T20:59:00Z"),
      },
      {
        name: "other",
        action: "proxy",
        ok: true,
        at: Date.parse("2024-02-28T13:40:00Z"),
      },
    ];
    const list = [
      {
        name,
        port: 5601,
        proxy: "SOCKS5 " + "vw".repeat(42) + ".example.org:8080",
        android: "13",
        state: "running",
        google: true,
        group: "Офис",
        idle: 30,
        root: true,
      },
      { name: "demo", port: 5602, android: "15", state: "exited" },
    ];
    await page.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      const p = url.pathname;
      if (p === "/api/me")
        return route.fulfill({
          json: {
            name: "admin",
            display: "Алексей",
            role: "admin",
            role_title: "Администратор",
            perms: [
              "view",
              "control",
              "api_keys",
              "checks",
              "apps",
              "create",
              "users",
              "proxy",
              "settings",
              "delete",
              "archive",
            ],
          },
        });
      if (p === "/api/apps")
        return route.fulfill({
          json: [
            {
              file: "Telegram.apk",
              size: 95493821,
              cpus: ["arm64-v8a", "x86_64"],
              parts: 1,
              time: 1709999911,
              package: "org.telegram.messenger",
              installed: ["demo", name],
              unreadable: 0,
            },
            {
              file: "android-check_v1_47_01_a_very_long_filename.apk",
              size: 21488461,
              cpus: [],
              parts: 4,
              time: 1709999911,
              package: "com.example.app2",
              installed: [],
              unreadable: 1,
            },
            {
              file: "F-Droid.apk",
              size: 10005002,
              cpus: ["arm64-v8a", "armeabi-v7a", "x86_64", "x86"],
              parts: 1,
              time: 1709999911,
              package: "com.example.app3",
              installed: ["demo"],
              unreadable: 0,
            },
          ],
        });
      if (p === "/api/checks")
        return route.fulfill({
          json: { variants: [{ id: "usual", title: "Обычный" }], reports: [] },
        });
      if (p === "/api/keys")
        return route.fulfill({
          json: {
            endpoint: "http://127.0.0.1:8201/v1",
            keys: [
              {
                id: "1",
                name: "Тестирование Android",
                rights: "create",
                grp: "Поддержка",
                busy: 3,
                phones: 10,
                used: 1709999911,
                created: 1705555222,
              },
              { id: "2", name: "Мониторинг", rights: "view", phones: 15 },
            ],
            leases: [
              {
                phone: "Pixel 8 Pro",
                key: "Тестирование",
                id: "ls_1",
                until: 1819999911,
              },
            ],
            journal: [
              {
                phone: "Pixel 8",
                key: "Тестирование",
                action: "install",
                result: "ok",
                detail: "demo.apk",
                time: 1709999911,
              },
            ],
          },
        });
      if (p === "/api/permissions") return route.fulfill({ json: [] });
      if (p === "/api/roles")
        return route.fulfill({
          json: [
            { name: "admin", title: "Администратор", perms: [] },
            { name: "ops", title: "Оператор", perms: [] },
          ],
        });
      if (p === "/api/users")
        return route.fulfill({
          json: [
            {
              name: "admin",
              display: "Алексей",
              role: "admin",
              enabled: true,
              last_login: 1709999911,
            },
            {
              name: "manager",
              display: "Мария",
              enabled: true,
              role: "ops",
              must_change: true,
            },
            {
              name: "test",
              display: "Сергей",
              role: "ops",
              enabled: false,
              last_login: 1709999911,
            },
          ],
        });
      if (p === "/api/installed")
        return route.fulfill({
          json: {
            demo: ["org.telegram.messenger"],
            [name]: [
              "org.telegram.messenger",
              "com.example.app3",
              "com.test." + "a".repeat(55),
            ],
          },
        });
      if (p === "/api/server")
        return route.fulfill({
          json: {
            versions: ["12", "13", "14", "15", "16"],
            google: ["13", "14", "15", "16"],
            root: ["12", "13", "14"],
          },
        });
      if (p === "/api/screens")
        return route.fulfill({
          json: [
            {
              id: "basic",
              model: "Обычный",
              maker: "",
              width: 720,
              height: 1520,
            },
          ],
        });
      if (p === "/api/pool")
        return route.fulfill({
          json: [
            {
              id: "12345678",
              host: "proxy.example.org",
              title: "Берлин",
              type: "socks5",
              port: 1080,
              region: "DE",
              phones: [],
              seen: { ip: "192.0.2.45", time: 1710000000 },
            },
          ],
        });
      if (p === "/api/templates") return route.fulfill({ json: [] });
      if (p.endsWith("/screen"))
        return route.fulfill({
          contentType: "image/png",
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=",
            "base64",
          ),
        });
      return route.fulfill({
        json:
          p === "/api/phones"
            ? list
            : p === "/api/metrics"
              ? {
                  cpu: 100,
                  recent: [
                    { cpu: 100, network: 74.95 },
                    { cpu: 100, network: 74.95 },
                  ],
                  memory: 10384341111,
                  memoryTotal: 12189341111,
                  disk: 100484341111,
                  diskTotal: 1024342342343,
                  network: 74.95,
                }
              : p === "/api/events"
                ? events
                : {},
      });
    });
    await page.route("http://127.0.0.1:8000/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "ok" }),
    );
    await page.goto(mock);
    await page.evaluate(() => document.fonts.ready);
    const failures = [];
    const inspect = async (tag) => {
      const observed = await page.evaluate(() => {
        const out = [];
        const stage = document.querySelector(".stage");
        if (stage) {
          const box = (el) => el.getBoundingClientRect();
          const s = box(stage),
            d = box(stage.querySelector(".device-screen"));
          const gaps = [
            d.left - s.left,
            s.right - d.right,
            d.top - s.top,
            s.bottom - d.bottom,
          ];
          if (
            Math.min(...gaps) < 8 ||
            Math.max(...gaps) - Math.min(...gaps) > 0.5
          )
            out.push(["uneven screen insets", gaps]);
          if (Math.abs(d.width / d.height - 720 / 1520) > 0.001)
            out.push(["distorted screen", d.width, d.height]);
          const rail = document.querySelector(".viewer-tools");
          if (rail.scrollHeight > rail.clientHeight + 1)
            out.push(["scroll tools", rail.scrollHeight - rail.clientHeight]);
          if (
            innerWidth >= 981 &&
            innerHeight >= 720 &&
            document.documentElement.dataset.scale === "large"
          ) {
            const sizes = [
              box(rail).width,
              box(rail.querySelector(".viewer-meta")).width,
              box(rail.querySelector(".key")).height,
              box(rail.querySelector(".viewer-actions .btn")).height,
              box(rail.querySelector(".segment")).height,
              box(rail.querySelector(".viewer-power")).height,
              ...gaps,
            ];
            if (
              [344, 296, 43, 48, 40, 40, 22, 22, 22, 22].some(
                (expected, i) => Math.abs(expected - sizes[i]) > 0.5,
              )
            )
              out.push(["prototype geometry", sizes]);
          }
        }
        if (document.documentElement.scrollWidth > innerWidth)
          out.push([
            "document",
            document.documentElement.scrollWidth - innerWidth,
          ]);
        const nodes = document.querySelectorAll(
          "[role=table],[role=row],.device-detail,.metric,.px-grid,.phone-card>.row, .fields,.field, [data-slot=dialog-content], .form-end, .viewer-tools, [data-slot=select-trigger], [data-slot=select-item], [data-slot=select-content],.tab, .viewer-body, .controls,nav, .option,.note,.log-sidebar,.event-row,.event-tools,.calendar,.level-choice",
        );
        for (const node of nodes) {
          const { x, y, width, height } = node.getBoundingClientRect();
          if (!width || getComputedStyle(node).visibility === "hidden")
            continue;
          const title =
            node.getAttribute("data-slot") || node.className.slice(0, 30);
          if (node.scrollWidth > node.clientWidth + 1)
            out.push(["wide", title, node.scrollWidth - node.clientWidth]);
          if (x < -0.5 || x + width > innerWidth + 0.5)
            out.push(["off", title, x, width]);
          if (
            node.matches("[data-slot=select-trigger]") &&
            !node.closest(".event-author")
          ) {
            const inset =
              x +
              width -
              node.querySelector("svg").getBoundingClientRect().right;
            const expected =
              document.documentElement.dataset.scale === "large" ? 42 : 36;
            if (inset < 11 || inset > 15 || height !== expected)
              out.push(["select", inset, height]);
          }
          if (
            node.matches("[data-slot=select-content]") &&
            (y < 0 || y + height > innerHeight)
          )
            out.push(["select vertical", y, height]);
          if (
            node.matches(".player") &&
            node.scrollHeight > node.clientHeight + 1
          )
            out.push(["scroll player", node.scrollHeight - node.clientHeight]);
        }
        return out;
      });
      if (observed.length)
        failures.push([page.viewportSize().width, tag, observed]);
    };
    const scale = () => page.locator("html").getAttribute("data-scale");
    const dimensions = () =>
      page.evaluate(() =>
        ["h1", "nav .tab", ".metric b", ".phone-card"].map((selector) => {
          const el = document.querySelector(selector);
          return selector === ".phone-card"
            ? el.offsetWidth
            : parseFloat(getComputedStyle(el).fontSize);
        }),
      );
    await page.locator(".phone-card").first().waitFor();
    assert.equal(await scale(), "large");
    const large = await dimensions();
    await click("Настройки");
    await click("Компактный");
    assert.equal(await scale(), "compact");
    const compact = await dimensions();
    assert.ok(
      large.every((size, i) => size > compact[i]),
      "The large preset must increase title, navigation, metrics and preview sizes " +
        JSON.stringify({ large, compact }),
    );
    await page.keyboard.press("Escape");
    assert.equal(await scale(), "large");
    for (const [preset, label] of [
      ["compact", "Компактный"],
      ["large", "Крупный"],
    ]) {
      await click("Настройки");
      await click(label);
      await click("Сохранить");
      await page.reload();
      await page.locator(".phone-card").first().waitFor();
      assert.equal(await scale(), preset);
      assert.equal(
        await page.evaluate(() => localStorage.getItem("cp.scale")),
        preset,
      );
      await click("Настройки");
      await click(preset === "compact" ? "Крупный" : "Компактный");
      await click("Отмена");
      assert.equal(await scale(), preset);
      await click("Тёмная тема");
      for (const [width, height] of [
        [320, 640],
        [360, 800],
        [390, 844],
        [600, 755],
        [610, 740],
        [704, 820],
        [850, 748],
        [981, 730],
        [1280, 720],
        [1480, 940],
      ]) {
        await page.setViewportSize({ width, height });
        if (width === 610) await click("Светлая тема");
        await page.waitForFunction(
          () => document.querySelectorAll(".meter i").length > 0,
        );
        await page.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        );
        const ticks = await page.locator(".meter").evaluateAll((elements) =>
          elements.map((el) => {
            const rects = [...el.children].map((c) =>
              c.getBoundingClientRect(),
            );
            return {
              widths: rects.map((r) => r.width),
              gaps: rects.slice(1).map((r, i) => r.left - rects[i].right),
            };
          }),
        );
        assert.equal(ticks.length, 2);
        assert.ok(ticks[0].widths.length > 1);
        assert.deepEqual(ticks[0], ticks[1]);
        assert.equal(new Set(ticks[0].widths).size, 1);
        assert.equal(new Set(ticks[0].gaps).size, 1);
        await inspect("phones");
        await page.locator(".phone-card [aria-label=Автовыключение]").waitFor();
        await page.locator(".phone-card [aria-label=Root]").waitFor();
        await btn("Показать группу Офис").waitFor();
        await page.locator(".controls .lucide-check-check").waitFor();
        assert.equal(await btn("Обновить").count(), 0);
        const metricsOk = await page.locator(".metric").evaluateAll(
          (items) =>
            items.length === 4 &&
            items.every((el) => {
              const icon = el
                .querySelector(".label svg")
                .getBoundingClientRect();
              const chart = el.querySelector(".spark");
              if (icon.width < 16 || icon.height < 16) return false;
              if (!chart) return true;
              const center = (el) => {
                const r = el.getBoundingClientRect();
                return r.top + r.height / 2;
              };
              return (
                Math.abs(center(el.querySelector("b")) - center(chart)) <=
                  1.5 &&
                chart.querySelector("path:last-child").getBBox().y === 15
              );
            }),
        );
        assert.ok(metricsOk, "monitoring geometry at " + width);
        for (const action of [
          "Создать телефон",
          "Настройки",
          "Фильтры и сортировка",
          "Прокси · " + name,
        ]) {
          await click(action);
          await inspect(action);
          const list = page.locator("[role=dialog] [role=combobox]");
          for (let i = 0; i < (await list.count()); i++) {
            await list.nth(i).click();
            await page.locator("[role=option]").first().waitFor();
            await inspect(action + " select" + i);
            await page.keyboard.press("Escape");
          }
          await click("Отмена");
        }
        await click("Открыть " + name);
        await inspect("player");
        if (width === 320) {
          for (const [w, h] of [
            [320, 568],
            [568, 320],
            [844, 390],
            [1440, 900],
          ]) {
            await page.setViewportSize({ width: w, height: h });
            await inspect("player " + w + "x" + h);
          }
          await page.setViewportSize({ width, height });
        }
        await click("Снимок");
        await inspect("snapshot");
        for (const action of ["Файл APK", "Ввод текста", "Ссылка"]) {
          await click(action);
          await inspect(action);
          await click("Отмена");
        }
        await click("Закрыть");
        await click("Список");
        await inspect("list");
        await click("Плитки");
        await click("Прокси");
        await page.locator(".px-grid").waitFor();
        await inspect("proxy");
        await click("Добавить прокси");
        await inspect("add proxy");
        await click("Отмена");
        await click("Назначить");
        await inspect("assign");
        await click("Отмена");
        if ([320, 390, 850, 981, 1280, 1480].includes(width)) {
          await click("Приложения");
          const installs = btn("Где установлено Telegram.apk");
          await installs.waitFor();
          await inspect("library");
          assert.equal(await installs.innerText(), "2");
          await installs.click();
          await page
            .getByRole("dialog")
            .getByText("demo", { exact: true })
            .waitFor();
          await inspect("installation list");
          await page.keyboard.press("Escape");
          await page.getByRole("dialog").waitFor({ state: "hidden" });
          if (width === 320) {
            await click("Действия с приложением F-Droid.apk");
            await page.getByRole("menuitem", { name: "Проверить" }).click();
            const file = page.getByRole("combobox", {
              name: "Приложение из библиотеки",
            });
            await file.waitFor();
            assert.match(await file.innerText(), /F-Droid/);
            await click("Отмена");
            await click("Приложения");
          }
          await click("На телефонах");
          await btn("Включить demo").waitFor();
          await inspect("installed");
          await page
            .getByRole("searchbox", { name: "Поиск по разделу" })
            .fill("com.example.app3");
          assert.equal(await btn("Включить demo").count(), 0);
          await btn("F-Droid").waitFor();
          await click("API");
          await page.getByText("3 / 10", { exact: true }).waitFor();
          await inspect("keys");
          await click("Брони");
          await btn("Освободить").waitFor();
          await inspect("leases");
          await click("Журнал API");
          await page.getByText("ok", { exact: true }).waitFor();
          await inspect("requests");
          await click("Пользователи");
          await page.getByRole("table", { name: "Пользователь" }).waitFor();
          await inspect("users");
          if (width === 320) {
            await click("Действия с пользователем manager");
            await page.getByRole("menuitem", { name: "Изменить" }).waitFor();
            await page.keyboard.press("Escape");
          }
        }
        await click("Журнал");
        await page.locator(".event-row").first().waitFor();
        await inspect("events");
        if (await btn("Фильтры журнала").isVisible())
          await click("Фильтры журнала");
        await inspect("calendar");
        await click("Сегодня");
        assert.equal(await page.locator(".event-row").count(), 2);
        await click("Предупреждение");
        assert.equal(await page.locator(".event-row").count(), 1);
        await inspect("event chips");
        await click("Ошибка");
        await page.getByText("Записей не найдено", { exact: true }).waitFor();
        await click("Предыдущий месяц");
        await page.locator('[data-day="2024-02-29"]').click();
        assert.equal(await page.locator(".event-row").count(), 1);
        assert.equal(await page.locator(".event-device").innerText(), "old");
        await click("Все даты");
        await click("Все уровни");
        assert.equal(await page.locator(".event-row").count(), 4);
        await click("Объект · old");
        assert.equal(await page.locator(".event-row").count(), 1);
        await click("Автор · Мария");
        await click("Снять фильтр по объекту");
        await click("Уровень · Ошибка");
        await click("Сбросить всё");
        await page.getByRole("combobox", { name: "Автор действия" }).click();
        await page.getByRole("option", { name: /Алексей/ }).click();
        assert.equal(await page.locator(".event-row").count(), 1);
        await click("Снять фильтр по автору");
        await page.getByLabel("Поиск по журналу").fill("ошибка мария old");
        assert.equal(await page.locator(".event-row").count(), 1);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator(".event-row").count(), 4);
        await page.getByLabel("Поиск по журналу").fill("other");
        assert.equal(await page.locator(".event-row").count(), 1);
        if (await btn("Фильтры журнала").isVisible())
          await click("Фильтры журнала");
        await click("Телефоны");
      }
    }
    assert.deepEqual(failures, []);
    console.log(
      "PASS: both scales, preview, save and cancel, dialogs, popovers, monitoring, apps, API, users and journal filters on ten viewport sizes",
    );

    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
