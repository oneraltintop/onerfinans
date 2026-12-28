import * as installmentEngine from "./engine.js";

export const DB_NAME = "onerfinans_db";
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 1;

export const DEFAULT_SETTINGS = {
  cycleStartDay: 15,
  theme: "dark",
  currency: "TRY",
  privacyMode: false,
  listView: "status",
  lastBackupAt: null,
};

export const DEFAULT_CATEGORIES = [
  { id: "cat_kk", name: "Kredi Kartı", type: "expense", color: "#475569", order: 1 },
  { id: "cat_kmh", name: "Kredi & KMH", type: "expense", color: "#8B5CF6", order: 2 },
  { id: "cat_servis", name: "Ulaşım & Servis", type: "expense", color: "#FACC15", order: 3 },
  { id: "cat_cocuk", name: "Çocuk & Eğitim", type: "expense", color: "#65A30D", order: 4 },
  { id: "cat_ev", name: "Ev & Kira", type: "both", color: "#EF4444", order: 5 },
  { id: "cat_fatura", name: "Fatura & Abonelik", type: "expense", color: "#3B82F6", order: 6 },
  { id: "cat_saglik", name: "Sağlık", type: "expense", color: "#10B981", order: 7 },
  { id: "cat_maas", name: "Maaş & Sabit", type: "income", color: "#22C55E", order: 8 },
  { id: "cat_ekgelir", name: "Ek Gelir & Teşvik", type: "income", color: "#06B6D4", order: 9 },
  { id: "cat_diger", name: "Diğer", type: "both", color: "#6B7280", order: 10 },
];

let dbPromise = null;

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB isteği başarısız."));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB işlemi başarısız."));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB işlemi iptal edildi."));
  });
}

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("settings")) {
        db.createObjectStore("settings", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("categories")) {
        db.createObjectStore("categories", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("series")) {
        db.createObjectStore("series", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("entries")) {
        const entryStore = db.createObjectStore("entries", { keyPath: "id" });
        entryStore.createIndex("by_series", "seriesId", { unique: false });
        entryStore.createIndex("by_dueDate", "dueDate", { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("IndexedDB açılamadı."));
    };
  });
  return dbPromise;
}

export async function ensureSeeded() {
  const db = await openDb();
  const tx = db.transaction(["settings", "categories"], "readwrite");
  const settingsStore = tx.objectStore("settings");
  const catStore = tx.objectStore("categories");

  const existingSettings = await reqToPromise(settingsStore.getAll());
  const existingKeys = new Set(existingSettings.map((item) => item.key));
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!existingKeys.has(key)) {
      settingsStore.put({ key, value });
    }
  }

  const catCount = await reqToPromise(catStore.count());
  if (catCount === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      catStore.put({ ...cat });
    }
  }
  await txDone(tx);
}

export async function loadAll() {
  await ensureSeeded();
  const db = await openDb();
  const tx = db.transaction(["settings", "categories", "series", "entries"], "readonly");
  const [rawSettings, categories, series, entries] = await Promise.all([
    reqToPromise(tx.objectStore("settings").getAll()),
    reqToPromise(tx.objectStore("categories").getAll()),
    reqToPromise(tx.objectStore("series").getAll()),
    reqToPromise(tx.objectStore("entries").getAll()),
  ]);
  await txDone(tx);

  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rawSettings) {
    settings[row.key] = row.value;
  }
  categories.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, "tr"));

  return { settings, categories, series, entries };
}

export async function saveSetting(key, value) {
  const db = await openDb();
  const tx = db.transaction("settings", "readwrite");
  tx.objectStore("settings").put({ key, value });
  await txDone(tx);
}

export async function putCategory(category) {
  const db = await openDb();
  const tx = db.transaction("categories", "readwrite");
  tx.objectStore("categories").put(category);
  await txDone(tx);
}

export async function deleteCategory(id) {
  const db = await openDb();
  const tx = db.transaction("categories", "readwrite");
  tx.objectStore("categories").delete(id);
  await txDone(tx);
}

export async function putSeries(seriesObj) {
  const db = await openDb();
  const tx = db.transaction("series", "readwrite");
  tx.objectStore("series").put(seriesObj);
  await txDone(tx);
}

// Aynı işlemde güncel planı ve kayıtları kontrol et. Eski bir önizleme ile yazma.
export async function saveInstallmentStart(expectedSeries, expectedEntries, index) {
  const db = await openDb();
  const tx = db.transaction(["series", "entries"], "readwrite");
  const done = txDone(tx);
  const seriesStore = tx.objectStore("series");
  try {
    const [current, entries] = await Promise.all([
      reqToPromise(seriesStore.get(expectedSeries.id)),
      reqToPromise(tx.objectStore("entries").index("by_series").getAll(expectedSeries.id)),
    ]);
    // loadAll ve indeks sorgusu aynı IDB birincil anahtar sırasını kullanır.
    if (!current || JSON.stringify(current) !== JSON.stringify(expectedSeries) ||
        JSON.stringify(entries) !== JSON.stringify(expectedEntries.filter(e => e.seriesId === expectedSeries.id))) {
      throw new Error("Plan veya kayıtlar değişti. Ekranı kapatıp planı yeniden inceleyin.");
    }
    const { updated } = installmentEngine.previewInstallmentStart(current, entries, index);
    seriesStore.put(updated);
    await done;
  } catch (error) {
    try { tx.abort(); } catch { /* İşlem zaten kapanmış olabilir. */ }
    await done.catch(() => {});
    throw error;
  }
}

export async function deleteSeriesWithEntries(seriesId) {
  const db = await openDb();
  const tx = db.transaction(["series", "entries"], "readwrite");
  tx.objectStore("series").delete(seriesId);
  const idx = tx.objectStore("entries").index("by_series");
  const keys = await reqToPromise(idx.getAllKeys(seriesId));
  const entryStore = tx.objectStore("entries");
  for (const key of keys) {
    entryStore.delete(key);
  }
  await txDone(tx);
}

export async function putEntry(entryObj) {
  const db = await openDb();
  const tx = db.transaction("entries", "readwrite");
  tx.objectStore("entries").put(entryObj);
  await txDone(tx);
}

export async function deleteEntry(id) {
  const db = await openDb();
  const tx = db.transaction("entries", "readwrite");
  tx.objectStore("entries").delete(id);
  await txDone(tx);
}

export async function exportAllData() {
  const data = await loadAll();
  return {
    app: "ONERFINANS",
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: data.settings,
    categories: data.categories,
    series: data.series,
    entries: data.entries,
  };
}

export function validateBackupPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Geçersiz yedek dosyası (JSON nesnesi bekleniyor).");
  }
  const categories = Array.isArray(payload.categories) ? payload.categories : [];
  const series = Array.isArray(payload.series) ? payload.series : [];
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  if (series.length === 0 && entries.length === 0 && categories.length === 0) {
    throw new Error("Yedek dosyasında aktarılacak kayıt bulunamadı.");
  }
  return {
    settings: payload.settings && typeof payload.settings === "object" ? payload.settings : {},
    categories,
    series,
    entries,
  };
}

export async function importAllData(payload, mode = "replace") {
  const clean = validateBackupPayload(payload);
  const db = await openDb();
  const tx = db.transaction(["settings", "categories", "series", "entries"], "readwrite");
  const settingsStore = tx.objectStore("settings");
  const catStore = tx.objectStore("categories");
  const seriesStore = tx.objectStore("series");
  const entryStore = tx.objectStore("entries");

  if (mode === "replace") {
    catStore.clear();
    seriesStore.clear();
    entryStore.clear();
    const mergedSettings = { ...DEFAULT_SETTINGS, ...clean.settings };
    settingsStore.clear();
    for (const [key, value] of Object.entries(mergedSettings)) {
      settingsStore.put({ key, value });
    }
    const catsToWrite = clean.categories.length > 0 ? clean.categories : DEFAULT_CATEGORIES;
    for (const c of catsToWrite) {
      if (c && c.id) catStore.put(c);
    }
  } else {
    for (const [key, value] of Object.entries(clean.settings)) {
      if (key in DEFAULT_SETTINGS && key !== "lastBackupAt") {
        settingsStore.put({ key, value });
      }
    }
    for (const c of clean.categories) {
      if (c && c.id) catStore.put(c);
    }
  }

  for (const s of clean.series) {
    if (s && s.id) seriesStore.put(s);
  }
  for (const e of clean.entries) {
    if (e && e.id) entryStore.put(e);
  }

  await txDone(tx);
}

export async function clearAllData() {
  const db = await openDb();
  const tx = db.transaction(["settings", "categories", "series", "entries"], "readwrite");
  tx.objectStore("settings").clear();
  tx.objectStore("categories").clear();
  tx.objectStore("series").clear();
  tx.objectStore("entries").clear();
  await txDone(tx);
  await ensureSeeded();
}
