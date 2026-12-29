import {
  addMonthsClamped,
  formatCycleLabel,
  generateId,
  getCycleForDate,
  isSameCycle,
  parseISODate,
  shiftCycle,
  toISODate,
} from "./cycle.js";
import {
  clearAllData,
  DEFAULT_SETTINGS,
  deleteCategory,
  deleteEntry,
  deleteSeriesWithEntries,
  exportAllData,
  importAllData,
  loadAll,
  putCategory,
  putEntry as storeEntry,
  putSeries,
  saveSetting,
  validateBackupPayload,
} from "./db.js";
import {
  computeCycleAnalytics,
  computeLifetimeSummary,
  computeTrend,
  projectCycleItems,
} from "./engine.js";
import { exportToCsv, parseOdedimmiCsv } from "./csv.js";
import { renderListView } from "./ui-list.js";
import { renderAnalyticsView } from "./ui-analytics.js";
import { createModalController, renderSettingsView } from "./ui-modals.js";

// Namespace imports tolerate a previously cached v5 module during rollout.
import * as startEngine from "./engine.js";
import * as startDb from "./db.js";

const SW_VERSION = "v7";
const reminderModule = import("./reminder-client.js").catch(() => null);
let reminderApi = null;
let reminderStatusText = null;

const state = {
  settings: { ...DEFAULT_SETTINGS },
  categories: [],
  series: [],
  entries: [],
  activeTab: "expense", // expense | analytics | income | settings
  currentCycle: null,
  todayStr: toISODate(new Date()),
  searchOpen: false,
  searchQuery: "",
  collapsedGroups: new Set(),
  selectedCalDate: null,
  trendMonths: 6,
  selectedTrendIdx: null,
  expandedCatId: null,
  storagePersisted: false,
  currentItemsCache: [],
};

const el = {
  topbarTitle: document.getElementById("topbar-title"),
  btnSearchToggle: document.getElementById("btn-search-toggle"),
  btnPrivacy: document.getElementById("btn-privacy"),
  iconEyeOpen: document.getElementById("icon-eye-open"),
  iconEyeOff: document.getElementById("icon-eye-off"),
  viewMenuWrap: document.getElementById("view-menu-wrap"),
  btnViewMenu: document.getElementById("btn-view-menu"),
  viewDropdown: document.getElementById("view-dropdown"),
  btnAdd: document.getElementById("btn-add"),
  btnExportTop: document.getElementById("btn-export-top"),
  cycleBar: document.getElementById("cycle-bar"),
  btnPrevCycle: document.getElementById("btn-prev-cycle"),
  btnNextCycle: document.getElementById("btn-next-cycle"),
  btnCycleLabel: document.getElementById("btn-cycle-label"),
  cycleLabelText: document.getElementById("cycle-label-text"),
  cycleResetIcon: document.getElementById("cycle-reset-icon"),
  searchBar: document.getElementById("search-bar"),
  searchInput: document.getElementById("search-input"),
  btnSearchClear: document.getElementById("btn-search-clear"),
  mainContent: document.getElementById("main-content"),
  modalRoot: document.getElementById("modal-root"),
  toastRoot: document.getElementById("toast-root"),
  swUpdateBanner: document.getElementById("sw-update-banner"),
  btnSwReload: document.getElementById("btn-sw-reload"),
};

const modal = createModalController(el.modalRoot);
let toastTimer = null;

function showToast(message, { undoLabel = null, onUndo = null, duration = 4200 } = {}) {
  clearTimeout(toastTimer);
  el.toastRoot.innerHTML = `
    <div class="toast">
      <span>${message}</span>
      ${undoLabel ? `<button type="button" class="toast-undo" id="toast-undo-btn">${undoLabel}</button>` : ""}
    </div>
  `;
  if (undoLabel && onUndo) {
    el.toastRoot.querySelector("#toast-undo-btn")?.addEventListener("click", async () => {
      el.toastRoot.innerHTML = "";
      clearTimeout(toastTimer);
      await onUndo();
    });
  }
  toastTimer = setTimeout(() => {
    el.toastRoot.innerHTML = "";
  }, duration);
}

function applyTheme(themePref) {
  let effective = themePref;
  if (themePref === "system") {
    effective = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }
  document.documentElement.setAttribute("data-theme", effective);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", effective === "light" ? "#eef3f7" : "#080e15");
}

function syncChrome() {
  const isList = state.activeTab === "expense" || state.activeTab === "income";
  const isAnalytics = state.activeTab === "analytics";
  const isSettings = state.activeTab === "settings";

  el.topbarTitle.innerHTML = isSettings ? "AYAR<em>LAR</em>" : "ONER<em>FINANS</em>";
  el.btnSearchToggle.classList.toggle("hidden", !isList);
  el.btnSearchToggle.classList.toggle("is-active", state.searchOpen && isList);
  el.viewMenuWrap.classList.toggle("hidden", !isList);
  el.btnAdd.classList.toggle("hidden", !isList);
  el.btnExportTop.classList.toggle("hidden", !isAnalytics);
  el.btnPrivacy.classList.toggle("hidden", isSettings);
  el.btnPrivacy.classList.toggle("is-active", Boolean(state.settings.privacyMode));
  el.iconEyeOpen.classList.toggle("hidden", Boolean(state.settings.privacyMode));
  el.iconEyeOff.classList.toggle("hidden", !state.settings.privacyMode);

  el.cycleBar.classList.toggle("hidden", isSettings);
  el.searchBar.classList.toggle("hidden", !isList || !state.searchOpen);

  const todayCycle = getCycleForDate(state.todayStr, state.settings.cycleStartDay);
  el.cycleLabelText.textContent = formatCycleLabel(state.currentCycle);
  el.cycleResetIcon.classList.toggle("hidden", isSameCycle(state.currentCycle, todayCycle));

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const active = btn.dataset.tab === state.activeTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  document.querySelectorAll(".dropdown-item[data-view]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.view === state.settings.listView);
  });
}

function installmentReviewPlans() {
  if (typeof startEngine.inspectInstallmentStarts !== "function" ||
      typeof startEngine.previewInstallmentStart !== "function" ||
      typeof startDb.saveInstallmentStart !== "function" ||
      typeof modal.openInstallmentReview !== "function") return null;
  return startEngine.inspectInstallmentStarts(state);
}

function openInstallmentReview() {
  const plans = installmentReviewPlans();
  if (!plans) { showToast("Güncellemeyi uygulamak için uygulamayı yenileyin."); return; }
  modal.openInstallmentReview({
    plans, entries: state.entries, settings: state.settings,
    preview: startEngine.previewInstallmentStart,
    onSave: async (series, entries, index) => {
      await startDb.saveInstallmentStart(series, entries, index);
      await reloadFromDb();
      showToast("Taksit başlangıcı kaydedildi");
    },
  });
}

function refreshReminderStatus() {
  reminderStatusText = reminderApi?.reminderStatus().text ?? null;
  const status = document.getElementById("reminder-status");
  if (status && reminderStatusText) status.textContent = reminderStatusText;
}

async function syncPaymentReminders(force = false) {
  reminderApi ||= await reminderModule;
  if (!reminderApi) return;
  try {
    const data = reminderApi.reminderStatus().enabled ? await loadAll() : {};
    await reminderApi.syncReminders(data, force);
  }
  catch { /* Durum Ayarlar'da gösterilir; yerel ödeme kaydını engellemez. */ }
  refreshReminderStatus();
}

async function openPaymentReminders() {
  reminderApi ||= await reminderModule;
  if (!reminderApi) {showToast("Güncellemeyi uygulamak için yenileyin."); return;}
  const status = reminderApi.reminderStatus();
  modal.openSheet({
    title: "Ödeme Bildirimleri",
    bodyHtml: `
      <div class="hint-box">Ödenmemiş giderler için vadeden 1 gün önce ve vade günü saat 10.00 ve 22.00 (Türkiye saati). Aynı saatteki ödemeler tek bildirimde toplanır. Başlık ve tutar sunucuya gönderilmez. Telefon ve sunucu internete bağlı olmalıdır. Çevrimdışı ödeme değişiklikleri bağlantı gelince eşitlenir.</div>
      <div id="reminder-modal-status" class="hint-box"></div>
      ${status.enabled || status.pending ? "" : `
      <label class="field"><span class="field-label">Bildirim sunucusu HTTPS adresi</span><input id="rem-server" class="input" type="url" placeholder="https://…workers.dev/" autocomplete="off"></label>
      <label class="field"><span class="field-label">Eşleştirme kodu</span><input id="rem-token" class="input" type="password" autocomplete="new-password"></label>`}
      <div class="hint-box">Bildirim takvimi uygulama açıldıkça ve veriler değiştikçe gelecek 366 gün için yenilenir. Bir yıldan uzun süre açılmazsa yeniden eşitleyin.</div>
      <div id="rem-error" role="alert" style="color:var(--danger)"></div>
    `,
    footerHtml: status.enabled
      ? '<button type="button" class="btn btn-secondary" id="rem-disable">Kapat</button><button type="button" class="btn btn-secondary" id="rem-sync">Eşitle</button><button type="button" class="btn btn-primary" id="rem-test">Test bildirimi</button>'
      : status.pending
        ? '<button type="button" class="btn btn-primary" id="rem-sync">Silme işlemini tamamla</button>'
        : '<button type="button" class="btn btn-secondary" data-modal-close>Vazgeç</button><button type="button" class="btn btn-primary" id="rem-enable">Bildirimleri Aç</button>',
    onBind(sheet) {
      const $ = id => sheet.querySelector("#" + id);
      $("reminder-modal-status").textContent = status.text;
      const buttons = [...sheet.querySelectorAll("button[id]")];
      const bind = (id, fn, reopen = false) => $(id)?.addEventListener("click", async () => {
        buttons.forEach(b => b.disabled = true);
        $("rem-error").textContent = "";
        try {
          await fn();
          refreshReminderStatus();
          if (reopen) { modal.close(); await openPaymentReminders(); return; }
          $("reminder-modal-status").textContent = reminderApi.reminderStatus().text;
          if (id === "rem-test") $("reminder-modal-status").textContent = "Test bildirimi sunucu tarafından kabul edildi.";
        } catch (err) {
          refreshReminderStatus();
          $("rem-error").textContent = err.message;
          $("reminder-modal-status").textContent = reminderApi.reminderStatus().text;
        } finally { buttons.forEach(b => b.disabled = false); }
      });
      bind("rem-enable", () => reminderApi.enableReminders({
        server: $("rem-server").value.trim(), token: $("rem-token").value.trim(),
        data: {series:state.series,entries:state.entries},
      }), true);
      bind("rem-disable", () => reminderApi.disableReminders(), true);
      bind("rem-sync", async () => reminderApi.syncReminders(status.pending ? {} : await loadAll(), true), status.pending);
      bind("rem-test", () => reminderApi.testReminder());
    },
  });
}

function render() {
  syncChrome();

  if (state.activeTab === "expense" || state.activeTab === "income") {
    const type = state.activeTab;
    const items = projectCycleItems({
      series: state.series,
      entries: state.entries,
      cycle: state.currentCycle,
      type,
      todayStr: state.todayStr,
    });
    state.currentItemsCache = items;
    el.mainContent.innerHTML = renderListView({
      items,
      categories: state.categories,
      settings: state.settings,
      type,
      cycle: state.currentCycle,
      todayStr: state.todayStr,
      searchQuery: state.searchQuery,
      collapsedGroups: state.collapsedGroups,
      selectedCalDate: state.selectedCalDate,
    });
    return;
  }

  if (state.activeTab === "analytics") {
    const analytics = computeCycleAnalytics({
      series: state.series,
      entries: state.entries,
      categories: state.categories,
      cycle: state.currentCycle,
      todayStr: state.todayStr,
    });
    state.currentItemsCache = [...analytics.incomes, ...analytics.expenses];
    const trendPoints = computeTrend({
      series: state.series,
      entries: state.entries,
      baseCycle: state.currentCycle,
      monthsBack: state.trendMonths,
      todayStr: state.todayStr,
    });
    const lifetime = computeLifetimeSummary({
      series: state.series,
      entries: state.entries,
    });
    el.mainContent.innerHTML = renderAnalyticsView({
      analytics,
      lifetime,
      installmentReview: installmentReviewPlans()?.filter(p => p.source === "uncertain" && p.series.type === "expense").length,
      trendPoints,
      trendMonths: state.trendMonths,
      selectedTrendIdx: state.selectedTrendIdx,
      expandedCatId: state.expandedCatId,
      settings: state.settings,
    });
    return;
  }

  el.mainContent.innerHTML = renderSettingsView({
    settings: state.settings,
    storagePersisted: state.storagePersisted,
    swVersion: SW_VERSION,
    reminderStatus: reminderStatusText ?? "Kurulum veya eşitleme",
    installmentReview: installmentReviewPlans()?.filter(p => p.source === "uncertain").length,
    categoriesCount: state.categories.length,
    seriesCount: state.series.length,
    entryCount: state.entries.length,
  });
}

async function reloadFromDb({ resetCycle = false } = {}) {
  const data = await loadAll();
  state.settings = data.settings;
  state.categories = data.categories;
  state.series = data.series;
  state.entries = data.entries;
  state.todayStr = toISODate(new Date());
  if (!state.currentCycle || resetCycle) {
    state.currentCycle = getCycleForDate(state.todayStr, state.settings.cycleStartDay);
  }
  applyTheme(state.settings.theme);
  render();
  void syncPaymentReminders();
}

function findItemById(rawId) {
  const id = decodeURIComponent(rawId);
  return state.currentItemsCache.find((i) => i.id === id) || null;
}

// Eski planlarda ilk kaydı düzenlerken başlangıcı gösteren zaman bilgisini koru.
async function putEntry(entry) {
  const previous = state.entries.find((e) => e.id === entry.id);
  if (previous && !entry.createdAt) {
    const parent = state.series.find((s) => s.id === entry.seriesId);
    if (parent?.recurrence === "installment" && parent.startIndex == null &&
        parent.createdAt && (previous.createdAt ?? previous.updatedAt) === parent.createdAt) {
      return storeEntry({ ...entry, createdAt: parent.createdAt });
    }
  }
  return storeEntry(entry);
}

async function toggleItemPaid(item) {
  const previousEntry = item.entryId
    ? state.entries.find((e) => e.id === item.entryId) || null
    : null;
  const nowIso = new Date().toISOString();
  const nextPaid = !item.paid;

  const entryObj = previousEntry
    ? {
      ...previousEntry,
      paid: nextPaid,
      paidAt: nextPaid ? nowIso : null,
      updatedAt: nowIso,
    }
    : {
      id: generateId("ent"),
      seriesId: item.seriesId,
      index: item.index,
      type: item.type,
      title: item.title,
      categoryId: item.categoryId,
      dueDate: item.dueDate,
      amount: item.amount,
      paid: nextPaid,
      paidAt: nextPaid ? nowIso : null,
      deleted: false,
      notes: item.notes || "",
      updatedAt: nowIso,
    };

  await putEntry(entryObj);
  await reloadFromDb();

  const label = nextPaid
    ? (item.type === "income" ? "Alındı olarak işaretlendi" : "Ödendi olarak işaretlendi")
    : (item.type === "income" ? "Alınmadı olarak işaretlendi" : "Ödenmedi olarak işaretlendi");

  showToast(`${label}: ${item.title}`, {
    undoLabel: "Geri al",
    onUndo: async () => {
      if (previousEntry) {
        await putEntry(previousEntry);
      } else {
        await deleteEntry(entryObj.id);
      }
      await reloadFromDb();
    },
  });
}

function openCreateModal() {
  const type = state.activeTab === "income" ? "income" : "expense";
  const defaultDate = state.todayStr >= state.currentCycle.startDate && state.todayStr <= state.currentCycle.endDate
    ? state.todayStr
    : state.currentCycle.startDate;

  modal.openItemForm({
    mode: "create",
    categories: state.categories,
    initial: {
      type,
      title: "",
      amount: null,
      dueDate: defaultDate,
      recurrence: "once",
      totalCount: 6,
      variableAmount: false,
      paid: false,
      notes: "",
    },
    onSave: async (form) => {
      const nowIso = new Date().toISOString();
      const parsedDate = parseISODate(form.dueDate);
      const startIndex = form.startIndex || 1;
      const seriesStartDate = startIndex > 1
        ? addMonthsClamped(form.dueDate, -(startIndex - 1), parsedDate.day)
        : form.dueDate;

      const seriesObj = {
        id: generateId("ser"),
        type: form.type,
        title: form.title,
        categoryId: form.categoryId,
        defaultAmount: form.amount,
        variableAmount: form.variableAmount,
        recurrence: form.recurrence,
        totalCount: form.totalCount,
        dayOfMonth: parsedDate.day,
        startDate: seriesStartDate,
        startIndex,
        endAfterIndex: null,
        notes: form.notes,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await putSeries(seriesObj);

      // İlk / seçili dönem kaydını (ödendiyse, tek seferlikse, değişkense veya başlangıç no > 1 ise) somutlaştır
      if (form.paid || form.recurrence === "once" || form.variableAmount || startIndex > 1) {
        await putEntry({
          id: generateId("ent"),
          seriesId: seriesObj.id,
          index: startIndex,
          type: form.type,
          title: form.title,
          categoryId: form.categoryId,
          dueDate: form.dueDate,
          amount: form.amount,
          paid: form.paid,
          paidAt: form.paid ? nowIso : null,
          deleted: false,
          notes: form.notes,
          updatedAt: nowIso,
        });
      }

      modal.close();
      state.activeTab = form.type;
      state.currentCycle = getCycleForDate(form.dueDate, state.settings.cycleStartDay);
      await reloadFromDb();
      showToast("Kayıt eklendi");
    },
  });
}

function openEditModal(item) {
  const parentSeries = item.seriesId
    ? state.series.find((s) => s.id === item.seriesId) || null
    : null;
  const isRecurring = Boolean(parentSeries && parentSeries.recurrence !== "once");

  modal.openItemForm({
    mode: "edit",
    categories: state.categories,
    initial: item,
    onSave: async (form) => {
      const nowIso = new Date().toISOString();

      const applySingleEntry = async () => {
        const existing = item.entryId ? state.entries.find((e) => e.id === item.entryId) : null;
        await putEntry({
          id: existing ? existing.id : generateId("ent"),
          seriesId: item.seriesId,
          index: item.index,
          type: form.type,
          title: form.title,
          categoryId: form.categoryId,
          dueDate: form.dueDate,
          amount: form.amount,
          paid: form.paid,
          paidAt: form.paid ? (existing?.paidAt || nowIso) : null,
          deleted: false,
          notes: form.notes,
          updatedAt: nowIso,
        });
        await reloadFromDb();
        showToast("Dönem kaydı güncellendi");
      };

      const applyFutureSeries = async () => {
        if (!parentSeries) {
          await applySingleEntry();
          return;
        }
        const parsed = parseISODate(form.dueDate);
        await putSeries({
          ...parentSeries,
          type: form.type,
          title: form.title,
          categoryId: form.categoryId,
          defaultAmount: form.amount,
          variableAmount: form.variableAmount,
          recurrence: form.recurrence,
          totalCount: form.totalCount,
          dayOfMonth: parsed.day,
          notes: form.notes,
          updatedAt: nowIso,
        });
        // Gelecek dönemlerdeki somut entry kayıtlarını da tutarlı güncelle
        const futureEntries = state.entries.filter(
          (e) => e.seriesId === parentSeries.id && !e.deleted && e.index > item.index
        );
        for (const fe of futureEntries) {
          await putEntry({
            ...fe,
            type: form.type,
            title: form.title,
            categoryId: form.categoryId,
            amount: form.variableAmount ? fe.amount : form.amount,
            updatedAt: nowIso,
          });
        }
        await applySingleEntry();
        showToast("Bu ve sonraki dönemler güncellendi");
      };

      if (isRecurring) {
        modal.openScopePrompt({
          title: "Değişiklik Kapsamı",
          description: `"${item.title}" tekrarlayan bir kayıt (${item.badge}). Değişiklik nereye uygulansın?`,
          isDelete: false,
          onChoose: async (scope) => {
            if (scope === "single") await applySingleEntry();
            else await applyFutureSeries();
          },
        });
      } else {
        modal.close();
        if (parentSeries && form.recurrence !== "once") {
          await applyFutureSeries();
        } else {
          await applySingleEntry();
          if (parentSeries) {
            await putSeries({
              ...parentSeries,
              type: form.type,
              title: form.title,
              categoryId: form.categoryId,
              defaultAmount: form.amount,
              variableAmount: form.variableAmount,
              recurrence: form.recurrence,
              totalCount: form.totalCount,
              dayOfMonth: parseISODate(form.dueDate).day,
              startDate: form.dueDate,
              notes: form.notes,
              updatedAt: nowIso,
            });
            await reloadFromDb();
          }
        }
      }
    },
    onDelete: () => {
      const doDeleteSingle = async () => {
        const existing = item.entryId ? state.entries.find((e) => e.id === item.entryId) : null;
        if (!parentSeries) {
          if (existing) await deleteEntry(existing.id);
        } else if (parentSeries.recurrence === "once") {
          await deleteSeriesWithEntries(parentSeries.id);
        } else {
          await putEntry({
            id: existing ? existing.id : generateId("ent"),
            seriesId: item.seriesId,
            index: item.index,
            type: item.type,
            title: item.title,
            categoryId: item.categoryId,
            dueDate: item.dueDate,
            amount: item.amount,
            paid: false,
            paidAt: null,
            deleted: true,
            notes: item.notes || "",
            updatedAt: new Date().toISOString(),
          });
        }
        await reloadFromDb();
        showToast("Dönem kaydı silindi");
      };

      if (!isRecurring) {
        modal.openConfirm({
          title: "Kaydı Sil",
          message: `"${item.title}" kaydı kalıcı olarak silinecek.`,
          confirmLabel: "Sil",
          danger: true,
          onConfirm: doDeleteSingle,
        });
        return;
      }

      modal.openScopePrompt({
        title: "Silme Kapsamı",
        description: `"${item.title}" tekrarlayan bir kayıt (${item.badge}). Ne silinsin?`,
        isDelete: true,
        onChoose: async (scope) => {
          if (scope === "single") {
            await doDeleteSingle();
          } else if (scope === "future" && parentSeries) {
            await putSeries({
              ...parentSeries,
              endAfterIndex: Math.max(0, item.index - 1),
              updatedAt: new Date().toISOString(),
            });
            await reloadFromDb();
            showToast("Bu ve sonraki dönemler durduruldu");
          } else if (scope === "all" && parentSeries) {
            await deleteSeriesWithEntries(parentSeries.id);
            await reloadFromDb();
            showToast("Tüm seri silindi");
          }
        },
      });
    },
  });
}

async function downloadFile(filename, content, mimeType, allowShare = false) {
  const blob = new Blob([content], { type: mimeType });
  if (allowShare && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function handleExportJson() {
  const payload = await exportAllData();
  const stamp = toISODate(new Date());
  const filename = `onerfinans-yedek-${stamp}.json`;
  const json = JSON.stringify(payload, null, 2);
  await downloadFile(filename, json, "application/json", true);
  await saveSetting("lastBackupAt", new Date().toISOString());
  await reloadFromDb();
  showToast("JSON yedek hazırlandı");
}

async function handleExportCsv() {
  const incomes = projectCycleItems({
    series: state.series,
    entries: state.entries,
    cycle: state.currentCycle,
    type: "income",
    todayStr: state.todayStr,
  });
  const expenses = projectCycleItems({
    series: state.series,
    entries: state.entries,
    cycle: state.currentCycle,
    type: "expense",
    todayStr: state.todayStr,
  });
  const all = [...incomes, ...expenses].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const csv = exportToCsv(all, state.categories);
  const filename = `onerfinans-${state.currentCycle.startDate}_${state.currentCycle.endDate}.csv`;
  await downloadFile(filename, csv, "text/csv;charset=utf-8", true);
  showToast("CSV dışa aktarıldı");
}

function handleJsonFileSelected(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const payload = JSON.parse(String(reader.result || ""));
      const valid = validateBackupPayload(payload);
      modal.openImportPreview({
        title: "JSON Yedek Önizlemesi",
        stats: [
          { value: valid.series.length, label: "Seri" },
          { value: valid.entries.length, label: "Dönem Kaydı" },
          { value: valid.categories.length, label: "Kategori" },
          { value: payload.exportedAt ? new Date(payload.exportedAt).toLocaleDateString("tr-TR") : "—", label: "Yedek Tarihi" },
        ],
        allowModeChoice: true,
        onConfirm: async (mode) => {
          await importAllData(payload, mode);
          await reloadFromDb({ resetCycle: true });
          showToast(mode === "replace" ? "Yedek başarıyla yüklendi" : "Yedek birleştirildi");
        },
      });
    } catch (err) {
      showToast(`Hata: ${err.message}`);
    }
  };
  reader.readAsText(file, "utf-8");
}

function handleCsvFileSelected(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = parseOdedimmiCsv(String(reader.result || ""), state.categories);
      modal.openImportPreview({
        title: "CSV İçe Aktarma Önizlemesi",
        stats: [
          { value: parsed.summary.rowCount, label: "Okunan Satır" },
          { value: parsed.summary.seriesCount, label: "Seri" },
          { value: parsed.summary.newCategoriesCount, label: "Yeni Kategori" },
          { value: parsed.summary.skipped, label: "Atlanan" },
        ],
        allowModeChoice: false,
        onConfirm: async () => {
          await importAllData(
            {
              categories: parsed.categories,
              series: parsed.series,
              entries: parsed.entries,
            },
            "merge"
          );
          await reloadFromDb();
          showToast(`${parsed.summary.rowCount} satır içeri aktarıldı`);
        },
      });
    } catch (err) {
      showToast(`CSV hatası: ${err.message}`);
    }
  };
  reader.readAsText(file, "utf-8");
}

function bindEvents() {
  // Alt sekmeler
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      el.viewDropdown.classList.add("hidden");
      render();
    });
  });

  // Üst bar butonları
  el.btnSearchToggle.addEventListener("click", () => {
    state.searchOpen = !state.searchOpen;
    if (!state.searchOpen) {
      state.searchQuery = "";
      el.searchInput.value = "";
      el.btnSearchClear.classList.add("hidden");
    }
    syncChrome();
    if (state.searchOpen) {
      setTimeout(() => el.searchInput.focus(), 40);
    } else {
      render();
    }
  });

  el.searchInput.addEventListener("input", () => {
    state.searchQuery = el.searchInput.value;
    el.btnSearchClear.classList.toggle("hidden", !state.searchQuery);
    render();
  });

  el.btnSearchClear.addEventListener("click", () => {
    state.searchQuery = "";
    el.searchInput.value = "";
    el.btnSearchClear.classList.add("hidden");
    render();
  });

  el.btnPrivacy.addEventListener("click", async () => {
    state.settings.privacyMode = !state.settings.privacyMode;
    await saveSetting("privacyMode", state.settings.privacyMode);
    render();
  });

  el.btnViewMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    el.viewDropdown.classList.toggle("hidden");
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#view-menu-wrap")) {
      el.viewDropdown.classList.add("hidden");
    }
  });

  el.viewDropdown.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-view]");
    if (!btn) return;
    state.settings.listView = btn.dataset.view;
    await saveSetting("listView", state.settings.listView);
    el.viewDropdown.classList.add("hidden");
    render();
  });

  el.btnAdd.addEventListener("click", openCreateModal);
  el.btnExportTop.addEventListener("click", handleExportJson);

  // Dönem gezintisi
  el.btnPrevCycle.addEventListener("click", () => {
    state.currentCycle = shiftCycle(state.currentCycle, -1);
    state.selectedCalDate = null;
    state.selectedTrendIdx = null;
    render();
  });

  el.btnNextCycle.addEventListener("click", () => {
    state.currentCycle = shiftCycle(state.currentCycle, 1);
    state.selectedCalDate = null;
    state.selectedTrendIdx = null;
    render();
  });

  el.btnCycleLabel.addEventListener("click", () => {
    state.todayStr = toISODate(new Date());
    state.currentCycle = getCycleForDate(state.todayStr, state.settings.cycleStartDay);
    state.selectedCalDate = state.todayStr;
    state.selectedTrendIdx = null;
    render();
  });

  // Ana içerik olay delegasyonu
  el.mainContent.addEventListener("click", async (e) => {
    const togglePaidBtn = e.target.closest('[data-action="toggle-paid"]');
    if (togglePaidBtn) {
      const item = findItemById(togglePaidBtn.dataset.itemId);
      if (item) await toggleItemPaid(item);
      return;
    }

    const editBtn = e.target.closest('[data-action="edit-item"]');
    if (editBtn) {
      const item = findItemById(editBtn.dataset.itemId);
      if (item) openEditModal(item);
      return;
    }

    const bulkBtn = e.target.closest('[data-action="mark-group-paid"]');
    if (bulkBtn) {
      const targetStatus = bulkBtn.dataset.bulkStatus;
      const targets = state.currentItemsCache.filter((i) => i.status === targetStatus && !i.paid);
      if (targets.length === 0) return;
      const backups = targets.map((item) => ({
        item,
        prev: item.entryId ? state.entries.find((en) => en.id === item.entryId) || null : null,
      }));
      const createdIds = [];
      const nowIso = new Date().toISOString();
      for (const { item, prev } of backups) {
        const entryObj = prev
          ? { ...prev, paid: true, paidAt: nowIso, updatedAt: nowIso }
          : {
            id: generateId("ent"),
            seriesId: item.seriesId,
            index: item.index,
            type: item.type,
            title: item.title,
            categoryId: item.categoryId,
            dueDate: item.dueDate,
            amount: item.amount,
            paid: true,
            paidAt: nowIso,
            deleted: false,
            notes: item.notes || "",
            updatedAt: nowIso,
          };
        if (!prev) createdIds.push(entryObj.id);
        await putEntry(entryObj);
      }
      await reloadFromDb();
      showToast(`${targets.length} kayıt işaretlendi`, {
        undoLabel: "Geri al",
        onUndo: async () => {
          for (const { prev } of backups) {
            if (prev) await putEntry(prev);
          }
          for (const cid of createdIds) {
            await deleteEntry(cid);
          }
          await reloadFromDb();
        },
      });
      return;
    }

    if (e.target.closest('[data-action="print-report"]')) {
      window.print();
      return;
    }

    const toggleGroupBtn = e.target.closest('[data-action="toggle-group"]');
    if (toggleGroupBtn) {
      const key = toggleGroupBtn.dataset.groupKey;
      if (state.collapsedGroups.has(key)) state.collapsedGroups.delete(key);
      else state.collapsedGroups.add(key);
      render();
      return;
    }

    if (e.target.closest('[data-action="quick-add"]')) {
      openCreateModal();
      return;
    }

    const calBtn = e.target.closest('[data-action="select-cal-date"]');
    if (calBtn) {
      state.selectedCalDate = calBtn.dataset.date;
      render();
      return;
    }

    const catBarBtn = e.target.closest('[data-action="toggle-analytics-cat"]');
    if (catBarBtn) {
      const cid = catBarBtn.dataset.catId;
      state.expandedCatId = state.expandedCatId === cid ? null : cid;
      render();
      return;
    }

    const trendMonthsBtn = e.target.closest('[data-action="set-trend-months"]');
    if (trendMonthsBtn) {
      state.trendMonths = Number(trendMonthsBtn.dataset.months) || 6;
      state.selectedTrendIdx = null;
      render();
      return;
    }

    const trendBar = e.target.closest('[data-action="select-trend"]');
    if (trendBar) {
      state.selectedTrendIdx = Number(trendBar.dataset.trendIdx);
      render();
      return;
    }

    if (e.target.closest('[data-action="payment-reminders"]')) {
      await openPaymentReminders();
      return;
    }

    if (e.target.closest('[data-action="review-installment-starts"]')) {
      openInstallmentReview();
      return;
    }

    if (e.target.closest('[data-action="export-json"]')) {
      await handleExportJson();
      return;
    }

    if (e.target.closest('[data-action="export-csv"]')) {
      await handleExportCsv();
      return;
    }

    if (e.target.closest('[data-action="import-json-trigger"]')) {
      document.getElementById("hidden-json-input")?.click();
      return;
    }

    if (e.target.closest('[data-action="import-csv-trigger"]')) {
      document.getElementById("hidden-csv-input")?.click();
      return;
    }

    if (e.target.closest('[data-action="manage-categories"]')) {
      modal.openCategoryManager({
        categories: state.categories,
        onSaveCategory: async (cat) => {
          await putCategory(cat);
          await reloadFromDb();
        },
        onDeleteCategory: async (id) => {
          await deleteCategory(id);
          await reloadFromDb();
        },
      });
      return;
    }

    if (e.target.closest('[data-action="reset-all-data"]')) {
      modal.openConfirm({
        title: "Tüm Verileri Sıfırla",
        message: "Bu cihazdaki tüm gelir, gider ve özel kategoriler silinecek. Önce JSON yedek almanız önerilir.",
        confirmLabel: "Devam Et",
        danger: true,
        onConfirm: () => {
          modal.openConfirm({
            title: "Son Onay",
            message: "Bu işlem geri alınamaz. Tüm yerel veriler temizlensin mi?",
            confirmLabel: "Evet, Sıfırla",
            danger: true,
            onConfirm: async () => {
              await clearAllData();
              await reloadFromDb({ resetCycle: true });
              showToast("Tüm veriler sıfırlandı");
            },
          });
        },
      });
    }
  });

  el.mainContent.addEventListener("change", async (e) => {
    const settingEl = e.target.closest("[data-setting]");
    if (settingEl) {
      const key = settingEl.dataset.setting;
      const val = key === "cycleStartDay" ? Number(settingEl.value) : settingEl.value;
      state.settings[key] = val;
      await saveSetting(key, val);
      if (key === "cycleStartDay") {
        state.currentCycle = getCycleForDate(state.todayStr, val);
      }
      if (key === "theme") {
        applyTheme(val);
      }
      render();
      showToast("Ayar kaydedildi");
      return;
    }

    if (e.target.id === "hidden-json-input" && e.target.files?.[0]) {
      handleJsonFileSelected(e.target.files[0]);
      e.target.value = "";
      return;
    }

    if (e.target.id === "hidden-csv-input" && e.target.files?.[0]) {
      handleCsvFileSelected(e.target.files[0]);
      e.target.value = "";
    }
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (state.settings.theme === "system") applyTheme("system");
    });
  }
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const sw = navigator.serviceWorker;
    let controlled = Boolean(sw.controller);
    let reloading = false;
    sw.addEventListener("controllerchange", () => {
      if (!sw.controller || reloading) return;
      if (controlled) {
        reloading = true;
        window.location.reload();
      }
      controlled = true;
    });

    const reg = await sw.register("./sw.js", { updateViaCache: "none" });
    const showUpdate = () => el.swUpdateBanner.classList.remove("hidden");
    const watchInstalling = () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && sw.controller) showUpdate();
      });
    };
    reg.addEventListener("updatefound", watchInstalling);
    watchInstalling();
    if (reg.waiting) showUpdate();

    el.btnSwReload.addEventListener("click", () => {
      if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
      else window.location.reload();
    });

    // Mobilde uygulama yeniden açılmadan uzun süre arka planda kalabilir.
    const checkUpdate = () => {
      if (!reg.active || reg.installing || reg.waiting || !navigator.onLine) return;
      reg.update().catch((err) => console.warn("Sürüm kontrolü yapılamadı:", err));
    };
    window.addEventListener("online", checkUpdate);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkUpdate();
    });
    checkUpdate();
  } catch (err) {
    console.warn("Service worker kaydı atlandı:", err);
  }
}

async function bootstrap() {
  bindEvents();
  await reloadFromDb({ resetCycle: true });

  if (navigator.storage && typeof navigator.storage.persist === "function") {
    try {
      state.storagePersisted = await navigator.storage.persist();
      if (state.activeTab === "settings") render();
    } catch {
      state.storagePersisted = false;
    }
  }

  registerServiceWorker();
  window.addEventListener("online", () => { void syncPaymentReminders(true); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncPaymentReminders();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void syncPaymentReminders();
  }, 10 * 60 * 1000);
}

bootstrap().catch((err) => {
  console.error("ONERFINANS başlatılamadı:", err);
  el.mainContent.innerHTML = `<div class="empty-state"><h3 class="empty-title">Uygulama başlatılamadı</h3><p class="empty-desc">${err.message}</p></div>`;
});
