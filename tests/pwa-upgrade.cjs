// Tam Git geçmişiyle depo kökünde, ayrı bir test ortamında çalıştırın:
// npm install --no-save --package-lock=false playwright
// npx playwright install chromium
// node tests/pwa-upgrade.cjs
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname } = require("node:path");
const { chromium } = require("playwright");

const base = "7f5cd977f670b7192c8ef8a889d1a5f33d1ebae9"; // PR #1 öncesi
const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
};
const old = new Map(["sw.js", "js/app.js", "js/engine.js"].map((path) =>
  [path, execFileSync("git", ["show", base + ":" + path])]
));
let upgraded = false;
const server = createServer((req, res) => {
  const path = req.url.match(/^\/onerfinans\/((?:js\/|css\/|icons\/)?[\w.-]*)$/)?.[1];
  const file = path || "index.html";
  const type = types[extname(file)];
  if (path === undefined || !type) return res.writeHead(404).end();
  try {
    const body = file === "setup.html" ? "<!doctype html>" :
      (!upgraded && old.get(file)) || readFileSync(file);
    // Uzun HTTP önbellek ömrüyle eski v4 modüllerinin yeniden kullanılmasını sına.
    const policy = file === "sw.js" ? "no-store" : "max-age=86400";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": policy, "Content-Security-Policy": "style-src 'self' 'unsafe-inline'" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

async function snapshot() {
  const { openDb } = await import("./js/db.js");
  const db = await openDb();
  const result = { name: db.name, version: db.version };
  const stores = Array.from(db.objectStoreNames);
  const tx = db.transaction(stores, "readonly");
  await Promise.all(stores.map((key) => new Promise((resolve, reject) => {
    const req = tx.objectStore(key).getAll();
    req.onsuccess = () => { result[key] = req.result; resolve(); };
    req.onerror = () => reject(req.error);
  })));
  return result;
}

async function run() {
  const browser = await chromium.launch();
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/onerfinans/`;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-26T12:00:00+03:00"));
    await page.goto(url + "setup.html");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("./sw.js");
      await navigator.serviceWorker.ready;
      const db = await import("./js/db.js");
      await db.ensureSeeded();
      await db.saveSetting("cycleStartDay", 12);
      await db.putSeries({
        id: "plan", type: "expense", title: "Deneme", categoryId: "cat_kk",
        recurrence: "installment", startDate: "2026-10-15", dayOfMonth: 15,
        totalCount: 3, defaultAmount: 1000,
      });
      await db.putEntry({
        id: "paid", seriesId: "plan", index: 1, type: "expense", title: "Deneme",
        categoryId: "cat_kk", dueDate: "2026-10-15", amount: 1000, paid: true,
      });
      await caches.open("other-app-v1");
    });
    await page.goto(url);
    async function verify(version, amount, count) {
      await page.locator("#main-content > *").first().waitFor({ state: "attached" });
      await page.locator('[data-tab="settings"]').click();
      await page.getByText("Sürüm " + version).waitFor();
      await page.locator('[data-tab="analytics"]').click();
      const card = page.locator(".card").filter({ hasText: "Taksit Yükü" });
      assert.deepEqual(await card.locator(".summary-value").allTextContents(), [amount, count, "1.000₺"]);
    }
    await verify("v4", "0₺", "0");
    const before = await page.evaluate(snapshot);
    assert.equal(before.name, "onerfinans_db");
    assert.equal(before.entries.length, 1);
    assert.equal(before.series.length, 1);
    assert.ok(before.categories.length && before.settings.length);

    upgraded = true;
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await page.locator("#btn-sw-reload").waitFor();
    assert.ok(await page.evaluate(() => caches.has("onerfinans-v4")));
    await Promise.all([page.waitForEvent("load"), page.locator("#btn-sw-reload").click()]);
    await verify("v5", "2.000₺", "2");
    assert.deepEqual(await page.evaluate(snapshot), before);
    assert.deepEqual(await page.evaluate(async () => (await caches.keys()).sort()),
      ["onerfinans-v5", "other-app-v1"]);

    await context.setOffline(true);
    await page.reload();
    await verify("v5", "2.000₺", "2");
    assert.deepEqual(await page.evaluate(snapshot), before);
    console.log("v4 → v5, IndexedDB ve çevrimdışı açılış başarılı.");
  } finally {
    server.close();
    await browser.close();
  }
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
