import { buildReminderSchedule } from "./reminder-schedule.js";

const KEY = "onerfinans-reminders-v1";
let queue = Promise.resolve();
let lastSignature = null;

function config() {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); }
  catch { return null; }
}
function store(value) {
  if (value) localStorage.setItem(KEY, JSON.stringify(value));
  else localStorage.removeItem(KEY);
}
function serial(fn) {
  const work = queue.catch(() => {}).then(fn);
  queue = work;
  return work;
}
function serverUrl(value) {
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || u.pathname !== "/")
    throw new Error("Sunucu adresini HTTPS kök adresi olarak girin.");
  return u.origin;
}
async function api(c, path, method, data) {
  const response = await fetch(c.server + path, {
    method, headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Bildirim sunucusu işlemi başarısız (" + response.status + ").");
  return response.json();
}
function publicKey(value) {
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=")), c => c.charCodeAt(0));
}
async function registration() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    throw new Error("Bu tarayıcı web bildirimlerini desteklemiyor.");
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active) throw new Error("Uygulamayı yenileyin ve PWA kurulumu tamamlandıktan sonra tekrar deneyin.");
  return reg;
}
async function sync(c, data, force = false) {
  if (c.pendingRemoval) {
    await api(c, "/api/device", "DELETE", { deviceId: c.deviceId });
    store(null); lastSignature = null;
    return;
  }
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (!sub || Notification.permission !== "granted")
    throw new Error("Bildirim iznini kontrol edip yeniden etkinleştirin.");
  const slots = buildReminderSchedule(data);
  const signature = JSON.stringify([c.deviceId, sub.endpoint, slots]);
  if (!force && signature === lastSignature) return;
  await api(c, "/api/device", "PUT", { deviceId: c.deviceId, endpoint: sub.endpoint, slots });
  lastSignature = signature;
  store({ ...c, lastSync: new Date().toISOString(), lastError: false });
}
export function reminderStatus() {
  const c = config();
  if (!c) return { enabled: false, text: "Kapalı" };
  if (c.pendingRemoval) return { enabled: false, pending: true, text: "Kapalı · sunucu silme işlemi bekliyor" };
  if (c.lastError) return { enabled: true, text: "Eşitleme bekliyor · interneti ve bildirim iznini kontrol edin" };
  const permission = typeof Notification !== "undefined" && Notification.permission === "granted";
  return { enabled: true, text: permission && c.lastSync
    ? "Son eşitleme: " + new Date(c.lastSync).toLocaleString("tr-TR", {timeZone:"Europe/Istanbul"})
    : "Bildirim iznini ve bağlantıyı kontrol edin" };
}
export function syncReminders(data, force = false) {
  return serial(async () => {
    const c = config();
    if (!c) return;
    try { await sync(c, data, force); }
    catch (error) { store({ ...c, lastError: true }); throw error; }
  });
}

// İzin isteği buton tıklamasında doğrudan başlatılır.
export async function enableReminders({ server, token, data }) {
  if (!("Notification" in window) || !("PushManager" in window))
    throw new Error("Bu tarayıcı bildirimleri desteklemiyor.");
  if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted")
    throw new Error("Telefon bildirim izni verilmedi.");
  return serial(async () => {
    const old = config();
    if (old) throw new Error("Önce eski bildirim bağlantısını kapatın.");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token))
      throw new Error("Geçerli en az 32 karakterli eşleştirme kodunu girin.");
    const c = { server: serverUrl(server), token, deviceId: crypto.randomUUID(), lastSync: null };
    const result = await api(c, "/api/config", "GET");
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    // Anahtar değiştiyse iptal edip yeniden abone ol.
    const key = publicKey(result.publicKey);
    if (sub && JSON.stringify([...new Uint8Array(sub.options.applicationServerKey || [])]) !== JSON.stringify([...key])) {
      await sub.unsubscribe(); sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    // Ağ yanıtı kaybolursa cihaz kimliği saklı kalır; yeniden eşitleme aynı planı günceller.
    store(c);
    lastSignature = null;
    try { await sync(c, data, true); }
    catch (error) { store({ ...c, lastError: true }); throw error; }
  });
}
export function disableReminders() {
  return serial(async () => {
    const c = config();
    if (!c) return;
    const pending = { ...c, pendingRemoval: true };
    store(pending);
    // Yerel abonelik kapatılır; çevrimdışı sunucu temizliği sonraki bağlantıda tekrarlanır.
    let error;
    try { await (await (await registration()).pushManager.getSubscription())?.unsubscribe(); }
    catch (e) { error = e; }
    try { await sync(pending, {}, true); }
    catch (e) { error = e; }
    if (error && config()) throw new Error("Sunucu silme işlemi bekliyor. İnternet gelince tekrar denenecek.");
  });
}
export function testReminder() {
  return serial(async () => {
    const c = config();
    if (!c || c.pendingRemoval) throw new Error("Önce bildirimleri etkinleştirin.");
    await api(c, "/api/test", "POST", { deviceId: c.deviceId });
  });
}
