import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const app = source("js/app.js");
const scope = "https://example.test/onerfinans/";
const current = "onerfinans-v7";
const engine = scope + "js/engine.js";

function worker() {
  const handlers = {};
  const log = [];
  const files = new Map();
  const keys = ["other", "onerfinans-v3", "onerfinans-v4", "onerfinans-v5", "onerfinans-v6", current, "onerfinans-v8", "onerfinans-v4-backup"];
  const cache = {
    async addAll(requests) {
      for (const req of requests) {
        assert.equal(req.cache, "reload");
        assert.ok(req.url.startsWith(scope));
        const path = req.url.slice(scope.length) || "index.html";
        files.set(req.url, source(path));
      }
    },
    async put(key, response) { files.set(url(key), await response.text()); },
  };
  const url = (key) => new URL(key.url || key, scope).href;
  const caches = {
    keys: async () => keys,
    delete: async (key) => log.push(key),
    async open(name) { assert.equal(name, current); return cache; },
    async match(key, options) {
      if (options?.cacheName !== current) return new Response("foreign cache");
      if (files.has(url(key))) return new Response(files.get(url(key)));
    },
  };
  const self = {
    registration: { scope },
    location: new URL(scope + "sw.js"),
    addEventListener(type, fn) { handlers[type] = fn; },
    clients: { claim: async () => log.push("claim") },
    skipWaiting: async () => log.push("skip"),
  };
  const env = {
    self, caches, URL, Response,
    Request: class extends Request {
      constructor(path, init) { super(url(path), init); }
    },
    fetch: async () => { throw new Error("offline"); },
    get indexedDB() { log.push("indexedDB"); throw new Error("Beklenmeyen IndexedDB erişimi"); },
  };
  runInNewContext(source("sw.js"), env);
  async function dispatch(type, props = {}) {
    const tasks = [];
    let response;
    handlers[type]({ ...props, waitUntil: (task) => tasks.push(task), respondWith: (p) => { response = p; } });
    await Promise.all(tasks);
    return response;
  }
  const get = (url, mode = "cors", method = "GET") => dispatch("fetch", { request: { url, mode, method } });
  return { dispatch, get, files, log, cache, env };
}

test("v7 kurulumu güncel uygulamayı ve taksit motorunu birlikte indirir, kendiliğinden devralmaz", async () => {
  const w = worker();
  await w.dispatch("install");
  assert.equal(w.files.get(engine), source("js/engine.js"));
  assert.equal(w.files.get(scope + "js/app.js"), app);
  assert.equal(w.files.get(scope + "js/reminder-schedule.js"), source("js/reminder-schedule.js"));
  assert.match(app, /const SW_VERSION = "v7"/);
  assert.deepEqual(w.log, []);
});

test("eksik indirme kurulumu reddeder ve v6 silinmez", async () => {
  const w = worker();
  w.cache.addAll = async () => { throw new Error("eksik"); };
  await assert.rejects(w.dispatch("install"), /eksik/);
  assert.deepEqual(w.log, []);
});

test("Yenile mesajı ve etkinleştirme sadece önceki ONERFINANS sürümlerini temizler", async () => {
  const w = worker();
  await w.dispatch("message", { data: { type: "OTHER" } });
  assert.deepEqual(w.log, []);
  await w.dispatch("message", { data: { type: "SKIP_WAITING" } });
  assert.deepEqual(w.log, ["skip"]);
  await w.dispatch("activate");
  assert.deepEqual(w.log, ["skip", "onerfinans-v3", "onerfinans-v4", "onerfinans-v5", "onerfinans-v6", "claim"]);
});

test("çevrimdışı açılış ve modül istekleri sadece v7 kullanır", async () => {
  const w = worker();
  await w.dispatch("install");
  assert.equal(await (await w.get(engine)).text(), source("js/engine.js"));
  assert.equal(await (await w.get(scope, "navigate")).text(), source("index.html"));
  w.files.delete(scope + "index.html");
  assert.equal(await (await w.get(scope, "navigate")).text(), source("index.html"));
  assert.equal((await w.get(scope + "missing")).type, "error");
  assert.deepEqual(w.log, []);
});

test("v7 HTML ve modülleri sonraki ağ sürümüyle karışmaz", async () => {
  const w = worker();
  await w.dispatch("install");
  let fetched = 0;
  w.env.fetch = async () => { fetched++; return new Response("v8"); };
  assert.equal(await (await w.get(engine)).text(), source("js/engine.js"));
  assert.equal(await (await w.get(scope, "navigate")).text(), source("index.html"));
  assert.equal(fetched, 0);
  assert.equal(w.files.get(engine), source("js/engine.js"));
});

test("önbellekte olmayan isteğin ağ yanıtı alınır, sunucu hatası sağlam kopyayı bozmaz", async () => {
  const w = worker();
  const extra = scope + "extra.txt";
  w.env.fetch = async () => new Response("yeni");
  assert.equal(await (await w.get(extra)).text(), "yeni");
  assert.equal(w.files.get(extra), "yeni");
  w.env.fetch = async () => new Response("hata", { status: 503 });
  assert.equal(await (await w.get(extra)).text(), "yeni");
  assert.equal(w.files.get(extra), "yeni");
});

test("kapsam dışı ve GET olmayan istekler tarayıcıya bırakılır", async () => {
  const w = worker();
  assert.equal(await w.get("https://example.test/other/"), undefined);
  assert.equal(await w.get("https://other.test/onerfinans/"), undefined);
  assert.equal(await w.get(engine, "cors", "POST"), undefined);
});

function client(options = {}) {
  const log = [];
  const reg = Object.assign(new EventTarget(), {
    active: {}, update: async () => log.push("update"),
  }, options);
  const sw = Object.assign(new EventTarget(), {
    controller: reg.active,
    async register(path, opts) { log.push([path, opts.updateViaCache]); return reg; },
  });
  const el = {
    swUpdateBanner: { classList: { remove: (cls) => log.push(cls) } },
    btnSwReload: new EventTarget(),
  };
  const window = Object.assign(new EventTarget(), { location: { reload: () => log.push("reload") } });
  const document = new EventTarget();
  const navigator = { serviceWorker: sw, onLine: true };
  const fn = app.slice(app.indexOf("async function registerServiceWorker"), app.indexOf("async function bootstrap"));
  const start = () => runInNewContext(fn + "\nregisterServiceWorker()", { navigator, window, document, el });
  return { start, sw, log, reg, el, window, document, navigator };
}

test("bekleyen güncelleme açılışta gösterilir ve Yenile tek kez sayfa yükler", async () => {
  const c = client({ waiting: { postMessage: ({ type }) => c.log.push(type) } });
  await c.start();
  c.el.btnSwReload.dispatchEvent(new Event("click"));
  c.sw.dispatchEvent(new Event("controllerchange"));
  c.sw.dispatchEvent(new Event("controllerchange"));
  assert.deepEqual(c.log, [["./sw.js", "none"], "hidden", "SKIP_WAITING", "reload"]);
});

test("kayıt sırasında başlayan ve sonradan bulunan güncellemeler görünür", async () => {
  for (const early of [true, false]) {
    const worker = new EventTarget();
    const c = client({ installing: early ? worker : null });
    await c.start();
    if (!early) {
      assert.equal(c.log.at(-1), "update");
      c.reg.installing = worker;
      c.reg.dispatchEvent(new Event("updatefound"));
    }
    worker.state = "installed";
    worker.dispatchEvent(new Event("statechange"));
    assert.equal(c.log.at(-1), "hidden");
  }
});

test("ilk kurulumda gereksiz yenileme olmaz, çevrimiçi ve görünür olunca kontrol edilir", async () => {
  const c = client({ active: null });
  await c.start();
  c.sw.controller = c.reg.active = {};
  c.sw.dispatchEvent(new Event("controllerchange"));
  c.document.visibilityState = "visible";
  c.navigator.onLine = false;
  c.document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(c.log, [["./sw.js", "none"]]);
  c.navigator.onLine = true;
  c.window.dispatchEvent(new Event("online"));
  c.document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(c.log.slice(1), ["update", "update"]);
});
