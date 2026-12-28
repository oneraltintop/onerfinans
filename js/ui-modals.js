import { formatCurrency, formatShortDate } from "./cycle.js";
import { parseTurkishNumber } from "./csv.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderSettingsView({ settings, storagePersisted, swVersion, categoriesCount, seriesCount, entryCount, installmentReview, reminderStatus }) {
  const backupText = settings.lastBackupAt
    ? `Son yedek: ${new Date(settings.lastBackupAt).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" })}`
    : "Henüz yedek alınmadı";

  const dayOptions = Array.from({ length: 28 }, (_, i) => i + 1)
    .map((d) => `<option value="${d}" ${Number(settings.cycleStartDay) === d ? "selected" : ""}>Ayın ${d}'i</option>`)
    .join("");

  return `
    <div class="settings-section-label">Görünüm ve Dönem</div>
    <div class="settings-group">
      <div class="settings-row">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="4" width="18" height="17" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </span>
          <div>
            <div class="settings-title">Dönem Başlangıç Günü</div>
            <div class="settings-sub">Aylık bütçe aralığının ilk günü</div>
          </div>
        </div>
        <select class="settings-select" data-setting="cycleStartDay" aria-label="Dönem başlangıç günü">
          ${dayOptions}
        </select>
      </div>

      <div class="settings-row">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/></svg>
          </span>
          <div>
            <div class="settings-title">Tema</div>
            <div class="settings-sub">Arayüz renk düzeni</div>
          </div>
        </div>
        <select class="settings-select" data-setting="theme" aria-label="Tema seçimi">
          <option value="dark" ${settings.theme === "dark" ? "selected" : ""}>Koyu</option>
          <option value="light" ${settings.theme === "light" ? "selected" : ""}>Açık</option>
          <option value="system" ${settings.theme === "system" ? "selected" : ""}>Sistem</option>
        </select>
      </div>

      <div class="settings-row">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
          </span>
          <div>
            <div class="settings-title">Varsayılan Liste Görünümü</div>
            <div class="settings-sub">Gider ve Gelir sekmelerinde</div>
          </div>
        </div>
        <select class="settings-select" data-setting="listView" aria-label="Varsayılan görünüm">
          <option value="status" ${settings.listView === "status" ? "selected" : ""}>Duruma göre</option>
          <option value="category" ${settings.listView === "category" ? "selected" : ""}>Kategorilere göre</option>
          <option value="calendar" ${settings.listView === "calendar" ? "selected" : ""}>Takvim</option>
        </select>
      </div>

      <button type="button" class="settings-row" data-action="manage-categories">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="7" cy="7" r="3"/><circle cx="17" cy="7" r="3"/><circle cx="7" cy="17" r="3"/><circle cx="17" cy="17" r="3"/></svg>
          </span>
          <div>
            <div class="settings-title">Kategorileri Yönet</div>
            <div class="settings-sub">${categoriesCount} kategori tanımlı</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>
    </div>

    ${installmentReview == null ? "" : `<div class="settings-section-label">Taksitler</div>
    <div class="settings-group">
      <button type="button" class="settings-row" data-action="review-installment-starts">
        <div class="settings-row-left"><div>
          <div class="settings-title">Taksit Başlangıçlarını İncele</div>
          <div class="settings-sub">${installmentReview} başlangıcı belirsiz plan · Kayıtları kontrol et</div>
        </div></div><span aria-hidden="true">›</span>
      </button>
    </div>`}
    ${reminderStatus == null ? "" : `<div class="settings-section-label">Bildirimler</div>
    <div class="settings-group">
      <button type="button" class="settings-row" data-action="payment-reminders">
        <div class="settings-row-left"><div>
          <div class="settings-title">Ödeme Bildirimleri</div>
          <div class="settings-sub" id="reminder-status">${escapeHtml(reminderStatus)}</div>
        </div></div><span aria-hidden="true">›</span>
      </button>
    </div>`}
    <div class="settings-section-label">Yedekleme ve Veri Aktarımı</div>
    <div class="settings-group">
      <button type="button" class="settings-row" data-action="export-json">
        <div class="settings-row-left">
          <span class="settings-icon green">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
          </span>
          <div>
            <div class="settings-title">JSON Yedek Al</div>
            <div class="settings-sub">${escapeHtml(backupText)}</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>

      <button type="button" class="settings-row" data-action="import-json-trigger">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M12 21V9"/><polyline points="7 14 12 9 17 14"/><path d="M5 5h14"/></svg>
          </span>
          <div>
            <div class="settings-title">JSON Yedek Yükle</div>
            <div class="settings-sub">Yedek dosyasından geri yükle veya birleştir</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>

      <button type="button" class="settings-row" data-action="import-csv-trigger">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/></svg>
          </span>
          <div>
            <div class="settings-title">Ödedim mi CSV İçe Aktar</div>
            <div class="settings-sub">CSV çıktısını önizleyerek içeri al</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>

      <button type="button" class="settings-row" data-action="export-csv">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          </span>
          <div>
            <div class="settings-title">CSV Dışa Aktar</div>
            <div class="action-card-sub">Aktif dönemi Excel uyumlu indir</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>
    </div>

    <div class="settings-section-label">Cihaz ve Depolama</div>
    <div class="settings-group">
      <div class="settings-row">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
          </span>
          <div>
            <div class="settings-title">Yerel IndexedDB Durumu</div>
            <div class="settings-sub">${seriesCount} seri · ${entryCount} dönem kaydı · ${storagePersisted ? "Kalıcı koruma aktif" : "Standart koruma"}</div>
          </div>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-left">
          <span class="settings-icon">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg>
          </span>
          <div>
            <div class="settings-title">ONERFINANS</div>
            <div class="settings-sub">Sürüm ${escapeHtml(swVersion)} · Tamamen çevrimdışı yerel PWA</div>
          </div>
        </div>
      </div>
      <button type="button" class="settings-row" data-action="reset-all-data">
        <div class="settings-row-left">
          <span class="settings-icon danger">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
          </span>
          <div>
            <div class="settings-title" style="color:var(--danger)">Tüm Verileri Sıfırla</div>
            <div class="settings-sub">Bu cihazdaki tüm kayıtlar silinir</div>
          </div>
        </div>
        <span aria-hidden="true" style="color:var(--text-muted)">›</span>
      </button>
    </div>

    <input type="file" id="hidden-json-input" accept=".json,application/json" class="hidden" />
    <input type="file" id="hidden-csv-input" accept=".csv,text/csv,text/plain" class="hidden" />
  `;
}

export function createModalController(modalRoot) {
  function close() {
    modalRoot.classList.add("hidden");
    modalRoot.setAttribute("aria-hidden", "true");
    modalRoot.innerHTML = "";
  }

  function openSheet({ title, bodyHtml, footerHtml = "", onBind = null }) {
    modalRoot.innerHTML = `
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">${escapeHtml(title)}</h2>
          <button type="button" class="sheet-close" data-modal-close aria-label="Kapat">×</button>
        </div>
        <div class="sheet-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="sheet-footer">${footerHtml}</div>` : ""}
      </div>
    `;
    modalRoot.classList.remove("hidden");
    modalRoot.setAttribute("aria-hidden", "false");

    modalRoot.onclick = (e) => {
      if (e.target === modalRoot || e.target.closest("[data-modal-close]")) {
        close();
      }
    };

    if (onBind) {
      onBind(modalRoot.querySelector(".sheet"), close);
    }
  }

  function openItemForm({ mode, initial, categories, onSave, onDelete }) {
    const state = {
      type: initial.type || "expense",
      categoryId: initial.categoryId || categories.find((c) => c.type === initial.type || c.type === "both")?.id || categories[0]?.id || "cat_diger",
      recurrence: initial.recurrence || "once",
    };

    function renderCategoryChips() {
      return categories
        .filter((c) => c.type === "both" || c.type === state.type || c.id === state.categoryId)
        .map((c) => `
          <button type="button" class="cat-chip ${c.id === state.categoryId ? "selected" : ""}" data-cat-pick="${escapeHtml(c.id)}">
            <span class="cat-chip-dot" style="background:${escapeHtml(c.color)}"></span>
            ${escapeHtml(c.name)}
          </button>
        `)
        .join("");
    }

    const isEdit = mode === "edit";
    const bodyHtml = `
      <div class="type-toggle" role="group" aria-label="Kayıt türü">
        <button type="button" class="type-toggle-btn ${state.type === "expense" ? "active-expense" : ""}" data-type-pick="expense">Gider</button>
        <button type="button" class="type-toggle-btn ${state.type === "income" ? "active-income" : ""}" data-type-pick="income">Gelir</button>
      </div>

      <label class="field">
        <span class="field-label">Başlık</span>
        <input type="text" id="f-title" class="input" placeholder="Örn. Kira, Elektrik, Servis..." value="${escapeHtml(initial.title || "")}" required />
      </label>

      <div class="field-row-2">
        <label class="field">
          <span class="field-label">Tutar (₺)</span>
          <input type="text" id="f-amount" class="input tabular" inputmode="decimal" placeholder="0" value="${initial.amount != null ? escapeHtml(String(initial.amount).replace(".", ",")) : ""}" />
        </label>
        <label class="field">
          <span class="field-label">Tarih</span>
          <input type="date" id="f-date" class="input tabular" value="${escapeHtml(initial.dueDate)}" required />
        </label>
      </div>

      <div class="field">
        <span class="field-label">Kategori</span>
        <div class="chip-grid" id="f-cat-grid">${renderCategoryChips()}</div>
      </div>

      <div class="field">
        <span class="field-label">Tekrarlama ${isEdit ? `<small style="color:var(--text-subtle)">(${escapeHtml(initial.badge || "1/1")})</small>` : ""}</span>
        <div class="rec-tabs">
          <button type="button" class="rec-btn ${state.recurrence === "once" ? "active" : ""}" data-rec-pick="once">Tek (1/1)</button>
          <button type="button" class="rec-btn ${state.recurrence === "installment" ? "active" : ""}" data-rec-pick="installment">Taksitli</button>
          <button type="button" class="rec-btn ${state.recurrence === "infinite" ? "active" : ""}" data-rec-pick="infinite">Süresiz (∞)</button>
        </div>
      </div>

      <div class="field-row-2 ${state.recurrence === "once" ? "hidden" : ""}" id="f-rec-extra-wrap">
        <label class="field ${state.recurrence === "installment" ? "" : "hidden"}" id="f-total-wrap">
          <span class="field-label">Toplam Taksit (ay)</span>
          <input type="number" id="f-total-count" class="input tabular" min="2" max="120" value="${escapeHtml(String(initial.totalCount || 6))}" />
        </label>
        <label class="field ${isEdit ? "hidden" : ""}" id="f-start-idx-wrap">
          <span class="field-label">Başlangıç No (kaçıncı?)</span>
          <input type="number" id="f-start-index" class="input tabular" min="1" max="120" value="${escapeHtml(String(initial.index || 1))}" />
        </label>
      </div>

      <label class="switch-row">
        <span class="switch-row-text">
          <span class="switch-title">Her ay tutarı değişir</span>
          <span class="switch-sub">Gelecek aylar 0₺ açılır (kredi kartı, KMH vb.)</span>
        </span>
        <input type="checkbox" id="f-variable" class="toggle-switch" ${initial.variableAmount ? "checked" : ""} />
      </label>

      <label class="switch-row">
        <span class="switch-row-text">
          <span class="switch-title">${state.type === "income" ? "Alındı olarak işaretle" : "Ödendi olarak işaretle"}</span>
          <span class="switch-sub">${escapeHtml(formatShortDate(initial.dueDate))}</span>
        </span>
        <input type="checkbox" id="f-paid" class="toggle-switch" ${initial.paid ? "checked" : ""} />
      </label>

      <label class="field">
        <span class="field-label">Not (isteğe bağlı)</span>
        <textarea id="f-notes" class="textarea" rows="2" placeholder="Kısa açıklama...">${escapeHtml(initial.notes || "")}</textarea>
      </label>
    `;

    const footerHtml = isEdit
      ? `<button type="button" class="btn btn-danger" id="f-delete-btn">Sil</button><button type="button" class="btn btn-primary" id="f-save-btn">Kaydet</button>`
      : `<button type="button" class="btn btn-secondary" data-modal-close>İptal</button><button type="button" class="btn btn-primary" id="f-save-btn">Kaydet</button>`;

    openSheet({
      title: isEdit ? "Kaydı Düzenle" : (state.type === "income" ? "Yeni Gelir" : "Yeni Gider"),
      bodyHtml,
      footerHtml,
      onBind(sheet) {
        const titleInput = sheet.querySelector("#f-title");
        const amountInput = sheet.querySelector("#f-amount");
        const dateInput = sheet.querySelector("#f-date");
        const catGrid = sheet.querySelector("#f-cat-grid");
        const recExtraWrap = sheet.querySelector("#f-rec-extra-wrap");
        const totalWrap = sheet.querySelector("#f-total-wrap");
        const totalInput = sheet.querySelector("#f-total-count");
        const startIndexInput = sheet.querySelector("#f-start-index");
        const varInput = sheet.querySelector("#f-variable");
        const paidInput = sheet.querySelector("#f-paid");
        const notesInput = sheet.querySelector("#f-notes");

        sheet.querySelectorAll("[data-type-pick]").forEach((btn) => {
          btn.addEventListener("click", () => {
            state.type = btn.dataset.typePick;
            sheet.querySelectorAll("[data-type-pick]").forEach((b) => {
              b.classList.remove("active-expense", "active-income");
            });
            btn.classList.add(state.type === "income" ? "active-income" : "active-expense");
            catGrid.innerHTML = renderCategoryChips();
          });
        });

        catGrid.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-cat-pick]");
          if (!btn) return;
          state.categoryId = btn.dataset.catPick;
          catGrid.querySelectorAll("[data-cat-pick]").forEach((b) => {
            b.classList.toggle("selected", b.dataset.catPick === state.categoryId);
          });
        });

        sheet.querySelectorAll("[data-rec-pick]").forEach((btn) => {
          btn.addEventListener("click", () => {
            state.recurrence = btn.dataset.recPick;
            sheet.querySelectorAll("[data-rec-pick]").forEach((b) => {
              b.classList.toggle("active", b.dataset.recPick === state.recurrence);
            });
            recExtraWrap.classList.toggle("hidden", state.recurrence === "once");
            totalWrap.classList.toggle("hidden", state.recurrence !== "installment");
          });
        });

        sheet.querySelector("#f-save-btn").addEventListener("click", () => {
          const title = titleInput.value.trim();
          if (!title) {
            titleInput.focus();
            titleInput.style.borderColor = "#ef4444";
            return;
          }
          const rawAmt = amountInput.value.trim();
          const amount = rawAmt === "" ? 0 : Math.max(0, Math.abs(parseTurkishNumber(rawAmt)));
          const dueDate = dateInput.value || initial.dueDate;
          const rawStartIdx = startIndexInput ? Number.parseInt(startIndexInput.value, 10) : 1;
          const startIndex = state.recurrence === "once" ? 1 : Math.max(1, Math.min(120, rawStartIdx || 1));
          const totalCount = state.recurrence === "installment"
            ? Math.max(startIndex, Math.max(2, Math.min(120, Number.parseInt(totalInput.value, 10) || 2)))
            : state.recurrence === "once"
              ? 1
              : null;

          onSave({
            type: state.type,
            title,
            amount,
            dueDate,
            categoryId: state.categoryId,
            recurrence: state.recurrence,
            totalCount,
            startIndex,
            variableAmount: varInput.checked,
            paid: paidInput.checked,
            notes: notesInput.value.trim(),
          });
        });

        const delBtn = sheet.querySelector("#f-delete-btn");
        if (delBtn && onDelete) {
          delBtn.addEventListener("click", () => onDelete());
        }

        if (!isEdit) {
          setTimeout(() => titleInput.focus(), 60);
        } else if (initial.variableAmount && Number(initial.amount) === 0) {
          setTimeout(() => {
            amountInput.focus();
            amountInput.select();
          }, 60);
        }
      },
    });
  }

  function openScopePrompt({ title, description, isDelete = false, onChoose }) {
    const bodyHtml = `
      <div class="hint-box">${escapeHtml(description)}</div>
      <div class="scope-list">
        <button type="button" class="scope-btn ${isDelete ? "danger" : ""}" data-scope="single">
          <strong>Yalnızca bu dönem</strong>
          <small style="color:var(--text-muted)">Diğer aylar ve geçmiş kayıtlar etkilenmez.</small>
        </button>
        <button type="button" class="scope-btn ${isDelete ? "danger" : ""}" data-scope="future">
          <strong>Bu ve sonraki dönemler</strong>
          <small style="color:var(--text-muted)">Geçmiş ödenmiş aylar korunur.</small>
        </button>
        ${isDelete ? `
          <button type="button" class="scope-btn danger" data-scope="all">
            <strong>Tüm seri (geçmiş dahil)</strong>
            <small style="color:var(--text-muted)">Bu seriye ait tüm dönem kayıtları kalıcı silinir.</small>
          </button>
        ` : ""}
      </div>
    `;
    openSheet({
      title,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-secondary btn-block" data-modal-close>Vazgeç</button>`,
      onBind(sheet) {
        sheet.querySelectorAll("[data-scope]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const scope = btn.dataset.scope;
            close();
            onChoose(scope);
          });
        });
      },
    });
  }

  function openCategoryManager({ categories, onSaveCategory, onDeleteCategory }) {
    const renderRows = (list) => list.map((c) => `
      <div class="cat-mgr-row" data-cm-id="${escapeHtml(c.id)}">
        <input type="color" class="color-input" data-cm-color value="${escapeHtml(c.color || "#6B7280")}" aria-label="Renk" />
        <span class="cat-mgr-name">${escapeHtml(c.name)}</span>
        <span class="group-count">${c.type === "income" ? "Gelir" : c.type === "expense" ? "Gider" : "Tümü"}</span>
        <button type="button" class="search-clear-btn" data-cm-del="${escapeHtml(c.id)}" title="Sil" aria-label="Kategoriyi sil">×</button>
      </div>
    `).join("");

    const bodyHtml = `
      <div class="scope-list" id="cm-list">${renderRows(categories)}</div>
      <div class="field" style="padding-top:8px; border-top:1px solid var(--border)">
        <span class="field-label">Yeni Kategori Ekle</span>
        <div style="display:flex; gap:8px; align-items:center">
          <input type="color" id="cm-new-color" class="color-input" value="#3B82F6" />
          <input type="text" id="cm-new-name" class="input" placeholder="Kategori adı..." style="flex:1" />
        </div>
        <select id="cm-new-type" class="select">
          <option value="expense">Gider</option>
          <option value="income">Gelir</option>
          <option value="both">Gider ve Gelir</option>
        </select>
        <button type="button" class="btn btn-primary" id="cm-add-btn">Kategori Ekle</button>
      </div>
    `;

    openSheet({
      title: "Kategorileri Yönet",
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-secondary btn-block" data-modal-close>Kapat</button>`,
      onBind(sheet) {
        let current = [...categories];
        const listEl = sheet.querySelector("#cm-list");

        listEl.addEventListener("change", async (e) => {
          if (!e.target.matches("[data-cm-color]")) return;
          const row = e.target.closest("[data-cm-id]");
          const id = row.dataset.cmId;
          const cat = current.find((c) => c.id === id);
          if (!cat) return;
          cat.color = e.target.value;
          await onSaveCategory(cat);
        });

        listEl.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-cm-del]");
          if (!btn) return;
          const id = btn.dataset.cmDel;
          if (current.length <= 1) return;
          await onDeleteCategory(id);
          current = current.filter((c) => c.id !== id);
          listEl.innerHTML = renderRows(current);
        });

        sheet.querySelector("#cm-add-btn").addEventListener("click", async () => {
          const nameEl = sheet.querySelector("#cm-new-name");
          const name = nameEl.value.trim();
          if (!name) return;
          const cat = {
            id: `cat_${Date.now().toString(36)}`,
            name,
            type: sheet.querySelector("#cm-new-type").value,
            color: sheet.querySelector("#cm-new-color").value,
            order: current.length + 1,
          };
          await onSaveCategory(cat);
          current.push(cat);
          listEl.innerHTML = renderRows(current);
          nameEl.value = "";
        });
      },
    });
  }

  function openInstallmentReview({ plans, entries, settings, preview, onSave }) {
    const fmt = n => formatCurrency(n, { privacy: settings.privacyMode, currency: settings.currency });
    const ordered = [...plans].sort((a,b) => Number(b.source === "uncertain") - Number(a.source === "uncertain"));
    if (!ordered.length) {
      openSheet({ title: "Taksit Başlangıçları", bodyHtml: '<div class="hint-box">Taksitli plan yok.</div>' });
      return;
    }
    const labels = { explicit: "Kayıtlı", inferred: "Oluşturma zamanı eşleşti", uncertain: "Belirsiz" };
    openSheet({
      title: "Taksit Başlangıçları",
      bodyHtml: `
        <div class="hint-box">Ekstre veya ilk kayıt tarihine göre başlangıç numarasını doğrulayın. Daha sonraki ödeme tek başına önceki taksitlerin ödendiğini göstermez. Kaydedene kadar mevcut hesap değişmez.</div>
        <label class="field"><span class="field-label">Plan</span>
          <select class="input" id="is-plan">${ordered.map((p,i) =>
            `<option value="${i}">${escapeHtml(p.series.title || p.series.id)} · ${p.series.type === "income" ? "Gelir" : "Gider"} · ${escapeHtml(p.series.startDate || "")} · ${labels[p.source]}</option>`).join("")}</select>
        </label>
        <div class="hint-box" id="is-detail"></div>
        <label class="field"><span class="field-label">Doğrulanan başlangıç taksiti</span>
          <input type="number" class="input tabular" id="is-index" min="1" step="1" required>
        </label>
        <div class="hint-box" id="is-preview" role="status"></div>
        <label class="field"><span><input type="checkbox" id="is-confirm"> Başlangıcı kontrol ettim, bu numarayı kaydetmek istiyorum.</span></label>
        <div id="is-error" role="alert" style="color:var(--danger)"></div>
      `,
      footerHtml: '<button type="button" class="btn btn-secondary" data-modal-close>Vazgeç</button><button type="button" class="btn btn-primary" id="is-save" disabled>Kaydet</button>',
      onBind(sheet) {
        const get = id => sheet.querySelector("#is-" + id);
        const select = get("plan"), input = get("index"), confirm = get("confirm"), save = get("save");
        let selected, busy = false;
        function refresh() {
          get("error").textContent = "";
          save.disabled = true;
          try {
            const result = preview(selected.series, entries, input.valueAsNumber);
            const {before, after} = result;
            get("preview").textContent =
              `Kalan taksit: ${before.remainingInstallmentCount} → ${after.remainingInstallmentCount}. Tutar: ${fmt(before.remainingInstallmentTotal)} → ${fmt(after.remainingInstallmentTotal)}. Fark: ${fmt(before.remainingInstallmentTotal - after.remainingInstallmentTotal)}.`;
            save.disabled = busy || !confirm.checked;
            return result;
          } catch (error) {
            get("preview").textContent = error.message;
            return null;
          }
        }
        function load() {
          selected = ordered[Number(select.value)];
          input.max = Number(selected.series.totalCount);
          input.value = selected.index;
          confirm.checked = false;
          get("detail").textContent = `Durum: ${labels[selected.source]}. Hesap başlangıcı: ${selected.index}/${selected.series.totalCount}. En küçük kayıt: ${selected.firstRecordIndex ?? "yok"} (${selected.firstRecordDate ?? "tarih yok"}). 1. taksit için plan tarihi: ${selected.series.startDate || "yok"}.`;
          refresh();
        }
        select.addEventListener("change", load);
        input.addEventListener("input", () => { confirm.checked = false; refresh(); });
        confirm.addEventListener("change", refresh);
        save.addEventListener("click", async () => {
          if (busy || !confirm.checked || !refresh()) return;
          busy = true; save.disabled = true; input.disabled = select.disabled = confirm.disabled = true;
          try {
            await onSave(selected.series, entries, input.valueAsNumber);
            close();
          } catch (error) {
            busy = false; input.disabled = select.disabled = confirm.disabled = false;
            confirm.checked = false; refresh();
            get("error").textContent = error.message;
          }
        });
        load();
      },
    });
  }

  function openImportPreview({ title, stats, allowModeChoice = true, onConfirm }) {
    const statsHtml = stats
      .map((s) => `<div class="preview-stat"><strong>${escapeHtml(s.value)}</strong><span>${escapeHtml(s.label)}</span></div>`)
      .join("");
    const bodyHtml = `
      <div class="preview-stats">${statsHtml}</div>
      <div class="hint-box">
        ${allowModeChoice
          ? "Mevcut verilerinizin üzerine mi yazmak istersiniz, yoksa bu dosyayı mevcut kayıtlarla birleştirmek mi?"
          : "İçe aktarılan kayıtlar cihazınızdaki IndexedDB deposuna eklenecektir."}
      </div>
    `;
    const footerHtml = allowModeChoice
      ? `<button type="button" class="btn btn-secondary" id="imp-merge">Birleştir</button><button type="button" class="btn btn-primary" id="imp-replace">Üstüne Yaz</button>`
      : `<button type="button" class="btn btn-secondary" data-modal-close>İptal</button><button type="button" class="btn btn-primary" id="imp-merge">İçe Aktar</button>`;

    openSheet({
      title,
      bodyHtml,
      footerHtml,
      onBind(sheet) {
        sheet.querySelector("#imp-merge")?.addEventListener("click", () => {
          close();
          onConfirm("merge");
        });
        sheet.querySelector("#imp-replace")?.addEventListener("click", () => {
          close();
          onConfirm("replace");
        });
      },
    });
  }

  function openConfirm({ title, message, confirmLabel = "Onayla", danger = false, onConfirm }) {
    openSheet({
      title,
      bodyHtml: `<div class="hint-box">${escapeHtml(message)}</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Vazgeç</button><button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" id="cfm-ok">${escapeHtml(confirmLabel)}</button>`,
      onBind(sheet) {
        sheet.querySelector("#cfm-ok").addEventListener("click", () => {
          close();
          onConfirm();
        });
      },
    });
  }

  return {
    close,
    openSheet,
    openItemForm,
    openScopePrompt,
    openCategoryManager,
    openInstallmentReview,
    openImportPreview,
    openConfirm,
  };
}
