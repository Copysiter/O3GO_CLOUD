// Test the two panels against in-memory API fixtures without touching a running server or the production bundle.
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const ui = path.resolve(__dirname, "../ui");
const { chromium } = require(require.resolve("playwright", { paths: [ui] }));
const { buildSync } = require(require.resolve("esbuild", { paths: [ui] }));
const css = execFileSync(
  process.execPath,
  [
    "node_modules/@tailwindcss/cli/dist/index.mjs",
    "-i",
    "src/style.css",
    "--minify",
  ],
  { cwd: ui, encoding: "utf8" },
);
const js = buildSync({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import {ArchiveDialog,Archives} from './archives'
      import {Checks} from './checks'
      const view=location.pathname
      createRoot(document.querySelector('main')).render(view==='/checks'?
        <Checks phones={[]} me={{perms:['view','apps','checks','proxy']}} notify={()=>{}} refresh={()=>{}}/>:
        view==='/dialog'?<ArchiveDialog names={['one','two']} onClose={()=>{}}/>:
        <Archives admin={view!=='/basic'}/>)
    `,
    loader: "jsx",
    resolveDir: path.join(ui, "src"),
  },
  bundle: true,
  jsx: "automatic",
  write: false,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles[0].text;
const stamp = 1700000000;
const snapshot = {
  id: "a".repeat(32),
  name: "w".repeat(24),
  created: stamp,
  size: 583209812,
  original: 1300067900,
  storage: "s3",
  android: "13",
  port: 5601,
  proxy: true,
  country: "GB",
  screen: "basic",
  sha256: "f".repeat(64),
  version: 1,
};
const index = {
  storage: "s3",
  s3: true,
  settings: {
    storage: "s3",
    region: "eu-central-1",
    bucket: "demo",
    prefix: "cloudphones",
    endpoint: "",
    access_key_id: "",
    secret_access_key: "",
    secret_saved: false,
  },
  jobs: [],
  archives: [snapshot],
};
const variants = Array.from({ length: 6 }, (_, i) => ({
  id: i ? "v" + i : "usual",
  title: "Сценарий " + (i + 1),
}));
const file = "check-sample.apk";
const report = {
  file,
  time: stamp,
  id: "deadbeef",
  minutes: 3,
  state: "done",
  phones: [
    {
      title: "Обычный телефон",
      state: "готово",
      screens: 1,
      issues: 1,
      crashes: 0,
    },
  ],
};
const results = {
  ...report,
  phones: [
    {
      ...report.phones[0],
      name: "check-deadbeef-1",
      sites: ["example.test"],
      result: {
        screens: [],
        issues: [{ kind: "small", what: "Вход", screen: 0 }],
        crashes: [],
        steps: 4,
        start: 2050,
        memory: 40960,
      },
    },
  ],
};
const responses = {
  "/api/archives": index,
  "/api/apps": [{ file }],
  "/api/checks": { reports: [report], variants },
  "/api/checks/deadbeef": results,
};

async function run() {
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage();
    const posts = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4500);
    const host = "http://127.0.0.1:18213";
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== host) return route.abort();
      if (req.method() === "POST") {
        posts.push(req.postDataJSON());
        return route.fulfill({ json: { ok: true } });
      }
      if (responses[url.pathname])
        return route.fulfill({ json: responses[url.pathname] });
      if (url.pathname === "/bundle.js")
        return route.fulfill({
          contentType: "text/javascript; charset=utf-8",
          body: js,
        });
      if (req.isNavigationRequest())
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body:
            '<!doctype html><html lang="ru" class="dark"><meta name="viewport" content="width=device-width"><style>' +
            css +
            '</style><body><main class="shell"></main><script src="/bundle.js"></script></body></html>',
        });
      return route.abort();
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const click = async (name) => button(name).click();
    const submit = async (name) => {
      await Promise.all([
        page.waitForRequest((r) => r.method() === "POST"),
        click(name),
      ]);
    };
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto(host);
      await button("Восстановить").waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await click("Восстановить");
      await dialog
        .getByRole("heading", { name: "Восстановить телефон?" })
        .waitFor();
      assert.equal(
        await dialog.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
        false,
      );
      await Promise.all([
        page.waitForRequest((r) => r.method() === "POST"),
        dialog.getByRole("button", { name: "Восстановить" }).click(),
      ]);
      assert.deepEqual(posts.at(-1), { action: "restore", id: snapshot.id });
      await dialog.waitFor({ state: "hidden" });
      await click("Хранилище");
      await click("Проверить S3");
      await dialog
        .getByText("Запись, чтение и удаление в S3 работают")
        .waitFor();
      await submit("Сохранить");
      assert.deepEqual(posts.at(-1), {
        action: "configure",
        ...index.settings,
      });
    }
    await page.goto(host + "/basic");
    await button("Восстановить").waitFor();
    assert.equal(await button("Хранилище").count(), 0);
    await click("Удалить копию " + snapshot.name);
    await submit("Удалить копию");
    assert.deepEqual(posts.at(-1), { action: "delete", id: snapshot.id });
    await page.goto(host + "/dialog");
    await submit("В архив · 2");
    assert.deepEqual(posts.at(-1), {
      action: "archive",
      names: ["one", "two"],
      storage: "s3",
    });
    await page.goto(host + "/checks");
    await click("Новая проверка");
    await dialog.getByText(file).first().waitFor();
    await submit("Запустить");
    assert.deepEqual(posts.at(-1), {
      file,
      variants: ["usual"],
      minutes: 3,
      locale: "",
      proxied: false,
    });
    await click("Отчёт");
    await dialog
      .getByText("Экран 1 · Мелкая кнопка", { exact: false })
      .waitFor();
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      false,
    );
    await click("Закрыть");
    await click("Удалить отчёт " + file);
    await submit("Удалить");
    assert.deepEqual(posts.at(-1), { remove: report.id });
    report.state = "running";
    await page.reload();
    await click("Остановить");
    await Promise.all([
      page.waitForRequest((r) => r.method() === "POST"),
      dialog.getByRole("button", { name: "Остановить" }).click(),
    ]);
    assert.deepEqual(posts.at(-1), { stop: true, id: report.id });
    assert.deepEqual(errors, []);
    console.log("Archive and check panels passed at 1440, 390 and 320 px");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
