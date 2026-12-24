import {
  addDays,
  formatCurrency,
  formatShortDate,
  getWeekdayMon0,
  parseISODate,
  WEEKDAYS_TR_SHORT,
} from "./cycle.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pillGlyph(status) {
  if (status === "paid") {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
  }
  if (status === "overdue") {
    return `<span aria-hidden="true">!</span>`;
  }
  if (status === "today" || status === "soon") {
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><polyline points="12 8 12 12 14.5 14"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="7" y1="12" x2="17" y2="12"/></svg>`;
}

function chevronSvg() {
  return `<svg class="group-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
}

function renderCycleSummaryCard(items, type, settings) {
  const fmt = (n) => formatCurrency(n, {
    privacy: settings.privacyMode,
    currency: settings.currency,
  });
  const total = items.reduce((s, i) => s + i.amount, 0);
  const done = items.filter((i) => i.paid).reduce((s, i) => s + i.amount, 0);
  const remaining = Math.max(0, total - done);

  const lTotal = type === "income" ? "Toplam Gelir" : "Toplam Gider";
  const lDone = type === "income" ? "Alınan" : "Ödenen";
  const lRem = type === "income" ? "Kalan Gelir" : "Kalan Gider";

  return `
    <section class="card hero-card list-summary-card" aria-label="Dönem özeti">
      <div class="summary-3col">
        <div class="summary-col">
          <div class="summary-label">${lTotal}</div>
          <div class="summary-value tabular">${escapeHtml(fmt(total))}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">${lDone}</div>
          <div class="summary-value income tabular">${escapeHtml(fmt(done))}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">${lRem}</div>
          <div class="summary-value ${remaining > 0 ? "positive" : ""} tabular">${escapeHtml(fmt(remaining))}</div>
        </div>
      </div>
    </section>
  `;
}

function renderItemRow(item, catMap, settings) {
  const cat = catMap.get(item.categoryId);
  const dotColor = cat?.color || "#6B7280";
  const actionLabel = item.paid
    ? (item.type === "income" ? "Alınmadı olarak işaretle" : "Ödenmedi olarak işaretle")
    : (item.type === "income" ? "Alındı olarak işaretle" : "Ödendi olarak işaretle");

  const varTag = item.variableAmount && item.amount === 0
    ? `<span class="var-tag">tutar gir</span>`
    : "";

  const encodedKey = encodeURIComponent(item.id);
  const amtText = formatCurrency(item.amount, {
    privacy: settings.privacyMode,
    currency: settings.currency,
  });

  return `
    <div class="item-row" data-item-id="${escapeHtml(encodedKey)}">
      <span class="cat-dot" style="background:${escapeHtml(dotColor)}" title="${escapeHtml(cat?.name || "Diğer")}"></span>
      <button type="button" class="status-pill-btn ${item.status}" data-action="toggle-paid" data-item-id="${escapeHtml(encodedKey)}" aria-label="${actionLabel}" title="${actionLabel}">
        ${pillGlyph(item.status)}
      </button>
      <button type="button" class="item-main-btn" data-action="edit-item" data-item-id="${escapeHtml(encodedKey)}">
        <div class="item-top">
          <span class="item-title">${escapeHtml(item.title)}</span>
        </div>
        <div class="item-bottom">
          <span class="item-meta">
            <span class="item-date">${escapeHtml(formatShortDate(item.dueDate))}</span>
            <span class="item-badge">${escapeHtml(item.badge)}</span>
            ${varTag}
          </span>
          <span class="item-amount tabular ${item.amount === 0 ? "is-zero" : ""}">${escapeHtml(amtText)}</span>
        </div>
      </button>
    </div>
  `;
}

function renderGroupCard({
  groupKey,
  title,
  items,
  catMap,
  settings,
  statusClass = "",
  dotColor = null,
  collapsedSet,
  bulkStatus = null,
}) {
  if (items.length === 0) return "";
  const total = items.reduce((sum, i) => sum + i.amount, 0);
  const isCollapsed = collapsedSet.has(groupKey);
  const amtText = formatCurrency(total, {
    privacy: settings.privacyMode,
    currency: settings.currency,
  });
  const dotHtml = dotColor
    ? `<span class="cat-dot" style="background:${escapeHtml(dotColor)}"></span>`
    : "";

  const bulkBtnHtml = bulkStatus && items.length > 1
    ? `<button type="button" class="bulk-mark-btn" data-action="mark-group-paid" data-bulk-status="${escapeHtml(bulkStatus)}" title="Tümünü işaretle">Tümünü ✓</button>`
    : "";

  return `
    <section class="group-card ${statusClass} ${isCollapsed ? "collapsed" : ""}" data-group-card="${escapeHtml(groupKey)}">
      <div class="group-header-wrap">
        <button type="button" class="group-header" data-action="toggle-group" data-group-key="${escapeHtml(groupKey)}" aria-expanded="${isCollapsed ? "false" : "true"}">
          <span class="group-head-left">
            <span class="group-title-row">
              ${dotHtml}
              <span class="group-title">${escapeHtml(title)}</span>
              <span class="group-count">${items.length}</span>
            </span>
            <span class="group-total tabular">${escapeHtml(amtText)}</span>
          </span>
          ${chevronSvg()}
        </button>
        ${bulkBtnHtml}
      </div>
      <div class="group-body">
        ${items.map((it) => renderItemRow(it, catMap, settings)).join("")}
      </div>
    </section>
  `;
}

function renderEmpty(type, isFiltered) {
  if (isFiltered) {
    return `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <h3 class="empty-title">Sonuç bulunamadı</h3>
        <p class="empty-desc">Arama filtrenizi değiştirerek tekrar deneyin.</p>
      </div>
    `;
  }
  return `
    <div class="empty-state">
      <div class="empty-icon">${type === "income" ? "💰" : "🧾"}</div>
      <h3 class="empty-title">Bu dönemde ${type === "income" ? "gelir" : "gider"} yok</h3>
      <p class="empty-desc">Sağ üstteki <strong>+</strong> butonuyla tek seferlik, taksitli veya aylık tekrarlayan kayıt ekleyebilirsiniz.</p>
      <button type="button" class="btn btn-primary" data-action="quick-add">+ ${type === "income" ? "Gelir Ekle" : "Gider Ekle"}</button>
    </div>
  `;
}

function renderCalendarView({ items, cycle, todayStr, selectedDate, catMap, settings }) {
  const days = [];
  let cursor = cycle.startDate;
  while (cursor <= cycle.endDate) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }

  const byDate = new Map();
  for (const it of items) {
    if (!byDate.has(it.dueDate)) byDate.set(it.dueDate, []);
    byDate.get(it.dueDate).push(it);
  }

  const activeDate = selectedDate && selectedDate >= cycle.startDate && selectedDate <= cycle.endDate
    ? selectedDate
    : (todayStr >= cycle.startDate && todayStr <= cycle.endDate ? todayStr : cycle.startDate);

  const leadingBlanks = getWeekdayMon0(cycle.startDate);
  const cells = [];
  for (let b = 0; b < leadingBlanks; b += 1) {
    cells.push(`<div class="cal-cell is-blank"></div>`);
  }

  for (const dateStr of days) {
    const p = parseISODate(dateStr);
    const dayItems = byDate.get(dateStr) || [];
    const classes = ["cal-cell"];
    if (dateStr === todayStr) classes.push("is-today");
    if (dateStr === activeDate) classes.push("is-selected");
    const showMonth = p.day === 1 || dateStr === cycle.startDate;
    const dots = dayItems.slice(0, 4).map((i) => `<span class="cal-dot ${i.status}"></span>`).join("");
    cells.push(`
      <button type="button" class="${classes.join(" ")}" data-action="select-cal-date" data-date="${dateStr}">
        <span class="cal-day-num tabular">${p.day}</span>
        ${showMonth ? `<span class="cal-day-mon">${escapeHtml(formatShortDate(dateStr, false).split(" ")[1])}</span>` : ""}
        <span class="cal-dots">${dots}</span>
      </button>
    `);
  }

  const selectedItems = byDate.get(activeDate) || [];
  const listHtml = selectedItems.length > 0
    ? renderGroupCard({
      groupKey: `cal_${activeDate}`,
      title: formatShortDate(activeDate),
      items: selectedItems,
      catMap,
      settings,
      collapsedSet: new Set(),
    })
    : `<div class="hint-box">${escapeHtml(formatShortDate(activeDate))} tarihinde planlı kayıt yok.</div>`;

  return `
    <div class="calendar-card">
      <div class="cal-weekdays">
        ${WEEKDAYS_TR_SHORT.map((d) => `<div class="cal-weekday">${d}</div>`).join("")}
      </div>
      <div class="cal-grid">
        ${cells.join("")}
      </div>
    </div>
    ${listHtml}
  `;
}

export function renderListView({
  items,
  categories,
  settings,
  type,
  cycle,
  todayStr,
  searchQuery,
  collapsedGroups,
  selectedCalDate,
}) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const query = String(searchQuery || "").trim().toLocaleLowerCase("tr");
  const filtered = query
    ? items.filter((it) => {
      const catName = (catMap.get(it.categoryId)?.name || "").toLocaleLowerCase("tr");
      return (
        it.title.toLocaleLowerCase("tr").includes(query) ||
        catName.includes(query) ||
        (it.notes || "").toLocaleLowerCase("tr").includes(query)
      );
    })
    : items;

  if (filtered.length === 0 && settings.listView !== "calendar") {
    return renderEmpty(type, Boolean(query));
  }

  const summaryHtml = renderCycleSummaryCard(filtered, type, settings);

  if (settings.listView === "calendar") {
    return summaryHtml + renderCalendarView({
      items: filtered,
      cycle,
      todayStr,
      selectedDate: selectedCalDate,
      catMap,
      settings,
    });
  }

  if (settings.listView === "category") {
    const groups = new Map();
    for (const it of filtered) {
      const cid = it.categoryId || "cat_diger";
      if (!groups.has(cid)) groups.set(cid, []);
      groups.get(cid).push(it);
    }
    const sorted = [...groups.entries()].sort((a, b) => {
      const sumA = a[1].reduce((s, x) => s + x.amount, 0);
      const sumB = b[1].reduce((s, x) => s + x.amount, 0);
      return sumB - sumA;
    });

    return summaryHtml + sorted
      .map(([cid, list]) => {
        const cat = catMap.get(cid);
        return renderGroupCard({
          groupKey: `cat_${type}_${cid}`,
          title: cat?.name || "Diğer",
          items: list,
          catMap,
          settings,
          dotColor: cat?.color || "#6B7280",
          collapsedSet: collapsedGroups,
        });
      })
      .join("");
  }

  // Duruma göre görünüm: Gecikmiş → Bugün → Yaklaşan → Gelecek → Ödenen / Alınan
  const overdue = filtered.filter((i) => i.status === "overdue");
  const today = filtered.filter((i) => i.status === "today");
  const soon = filtered.filter((i) => i.status === "soon");
  const upcoming = filtered.filter((i) => i.status === "upcoming");
  const paid = filtered.filter((i) => i.status === "paid");

  const alertChips = [];
  if (overdue.length > 0) {
    alertChips.push(`<span class="alert-chip overdue">● ${overdue.length} gecikmiş</span>`);
  }
  if (today.length > 0) {
    alertChips.push(`<span class="alert-chip soon">● ${today.length} bugün</span>`);
  }
  if (soon.length > 0) {
    alertChips.push(`<span class="alert-chip soon">● ${soon.length} yaklaşıyor</span>`);
  }
  const alertHtml = alertChips.length > 0
    ? `<div class="status-alert-strip">${alertChips.join("")}</div>`
    : "";

  const paidTitle = type === "income" ? "Alınan" : "Ödenen";
  return [
    summaryHtml,
    alertHtml,
    renderGroupCard({
      groupKey: `st_${type}_overdue`,
      title: "Gecikmiş",
      items: overdue,
      catMap,
      settings,
      statusClass: "status-overdue",
      collapsedSet: collapsedGroups,
      bulkStatus: "overdue",
    }),
    renderGroupCard({
      groupKey: `st_${type}_today`,
      title: "Bugün",
      items: today,
      catMap,
      settings,
      statusClass: "status-today",
      collapsedSet: collapsedGroups,
      bulkStatus: "today",
    }),
    renderGroupCard({
      groupKey: `st_${type}_soon`,
      title: "Yaklaşan",
      items: soon,
      catMap,
      settings,
      statusClass: "status-soon",
      collapsedSet: collapsedGroups,
    }),
    renderGroupCard({
      groupKey: `st_${type}_upcoming`,
      title: "Gelecek",
      items: upcoming,
      catMap,
      settings,
      statusClass: "status-upcoming",
      collapsedSet: collapsedGroups,
    }),
    renderGroupCard({
      groupKey: `st_${type}_paid`,
      title: paidTitle,
      items: paid,
      catMap,
      settings,
      statusClass: "status-paid",
      collapsedSet: collapsedGroups,
    }),
  ].join("");
}
