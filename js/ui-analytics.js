import { formatCurrency, formatCycleLabel, formatShortDate } from "./cycle.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTrendSvg(trendPoints, selectedIdx, settings) {
  const count = trendPoints.length;
  const maxVal = Math.max(
    1,
    ...trendPoints.flatMap((p) => [p.incomeTotal, p.expenseTotal])
  );
  const width = Math.max(320, count * 52);
  const height = 160;
  const padTop = 14;
  const padBottom = 26;
  const plotH = height - padTop - padBottom;
  const slotW = width / count;
  const barW = Math.min(16, Math.max(8, (slotW - 14) / 2));

  const bars = trendPoints.map((p, idx) => {
    const cx = idx * slotW + slotW / 2;
    const incH = Math.max(p.incomeTotal > 0 ? 4 : 0, (p.incomeTotal / maxVal) * plotH);
    const expH = Math.max(p.expenseTotal > 0 ? 4 : 0, (p.expenseTotal / maxVal) * plotH);
    const incY = padTop + plotH - incH;
    const expY = padTop + plotH - expH;
    const isSel = idx === selectedIdx;

    return `
      <g class="trend-bar-group" data-action="select-trend" data-trend-idx="${idx}">
        ${isSel ? `<rect x="${cx - slotW / 2 + 2}" y="4" width="${slotW - 4}" height="${height - 6}" rx="10" fill="rgba(112,225,243,0.16)" />` : ""}
        <rect x="${cx - barW - 2}" y="${incY}" width="${barW}" height="${incH}" rx="4" fill="#c0fa67" opacity="${isSel ? 1 : 0.85}" />
        <rect x="${cx + 2}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="#ff6b6b" opacity="${isSel ? 1 : 0.85}" />
        <text x="${cx}" y="${height - 8}" text-anchor="middle" font-size="11" font-weight="${isSel ? 700 : 500}" fill="${isSel ? "#F5F7FA" : "#b8c7d3"}">${escapeHtml(p.shortLabel)}</text>
      </g>
    `;
  }).join("");

  const activePoint = trendPoints[selectedIdx] || trendPoints[trendPoints.length - 1];
  const fmt = (n) => formatCurrency(n, { privacy: settings.privacyMode, currency: settings.currency });

  return `
    <div class="trend-svg-wrap">
      <svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Aylık gelir ve gider trend grafiği">
        <line x1="0" y1="${padTop + plotH}" x2="${width}" y2="${padTop + plotH}" stroke="rgba(148,163,184,0.2)" stroke-width="1" />
        ${bars}
      </svg>
    </div>
    <div class="trend-legend">
      <span><i class="legend-box" style="background:#c0fa67"></i>Gelir</span>
      <span><i class="legend-box" style="background:#ff6b6b"></i>Gider</span>
    </div>
    ${activePoint ? `
      <div class="trend-detail-box">
        <strong>${escapeHtml(formatCycleLabel(activePoint.cycle))}</strong>
        <span class="tabular" style="color:var(--income)">+${escapeHtml(fmt(activePoint.incomeTotal))}</span>
        <span class="tabular" style="color:var(--expense)">-${escapeHtml(fmt(activePoint.expenseTotal))}</span>
        <span class="tabular" style="font-weight:800">Net: ${escapeHtml(fmt(activePoint.balance))}</span>
      </div>
    ` : ""}
  `;
}

function renderFlowCard(analytics, fmt) {
  const base = Math.max(analytics.incomeTotal, analytics.expenseTotal, 1);
  const segs = analytics.categoryBreakdown
    .filter((c) => c.total > 0)
    .map((c) => ({
      name: c.name,
      color: c.color,
      amount: c.total,
      pct: (c.total / base) * 100,
    }));

  if (analytics.balance > 0) {
    segs.push({
      name: "Kalan",
      color: "#70e1f3",
      amount: analytics.balance,
      pct: (analytics.balance / base) * 100,
    });
  }

  if (segs.length === 0) {
    return "";
  }

  return `
    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Nakit Akışı</h3>
        <span class="card-subtitle">Gelir → Kategoriler &amp; Kalan</span>
      </div>
      <div class="flow-bar" role="img" aria-label="Nakit akışı dağılım çubuğu">
        ${segs.map((s) => `<span class="flow-seg" style="width:${Math.max(1.5, s.pct).toFixed(2)}%; background:${escapeHtml(s.color)}" title="${escapeHtml(s.name)}: ${escapeHtml(fmt(s.amount))}"></span>`).join("")}
      </div>
      <div class="flow-legend">
        ${segs.slice(0, 6).map((s) => `
          <span class="flow-leg-item">
            <i class="legend-box" style="background:${escapeHtml(s.color)}"></i>
            ${escapeHtml(s.name)} <strong class="tabular">${escapeHtml(fmt(s.amount))}</strong>
          </span>
        `).join("")}
      </div>
    </section>
  `;
}

function renderLifetimeCard(lifetime, fmt) {
  if (!lifetime) return "";
  return `
    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Taksit Yükü &amp; Tüm Zamanlar</h3>
        <span class="card-subtitle">${lifetime.activeInstallmentPlans} aktif taksit planı</span>
      </div>
      <div class="summary-3col">
        <div class="summary-col">
          <div class="summary-label">Kalan Taksit</div>
          <div class="summary-value expense tabular">${escapeHtml(fmt(lifetime.remainingInstallmentTotal))}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">Kalan Adet</div>
          <div class="summary-value positive tabular">${lifetime.remainingInstallmentCount}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">Ödenen Toplam</div>
          <div class="summary-value income tabular">${escapeHtml(fmt(lifetime.paidExpenseAllTime))}</div>
        </div>
      </div>
    </section>
  `;
}

export function renderAnalyticsView({
  analytics,
  lifetime,
  installmentReview = 0,
  trendPoints,
  trendMonths,
  selectedTrendIdx,
  expandedCatId,
  settings,
}) {
  const fmt = (n) => formatCurrency(n, { privacy: settings.privacyMode, currency: settings.currency });
  const balClass = analytics.balance >= 0 ? "positive" : "negative";

  const catHtml = analytics.categoryBreakdown.length === 0
    ? `<div class="card-subtitle">Bu dönemde gider kaydı bulunmuyor.</div>`
    : `<div class="cat-bar-list">
        ${analytics.categoryBreakdown.map((cat) => {
          const isOpen = expandedCatId === cat.categoryId;
          const itemsHtml = isOpen
            ? `<div class="cat-bar-items">
                ${cat.items.map((it) => `
                  <div class="cat-mini-row">
                    <span>${escapeHtml(it.title)} <small style="color:var(--text-muted)">· ${escapeHtml(formatShortDate(it.dueDate, false))}</small></span>
                    <strong class="tabular">${escapeHtml(fmt(it.amount))}</strong>
                  </div>
                `).join("")}
              </div>`
            : "";

          return `
            <div>
              <button type="button" class="cat-bar-item" data-action="toggle-analytics-cat" data-cat-id="${escapeHtml(cat.categoryId)}">
                <div class="cat-bar-top">
                  <span class="cat-bar-name">
                    <span class="cat-dot" style="background:${escapeHtml(cat.color)}"></span>
                    ${escapeHtml(cat.name)}
                    <span class="group-count">${cat.count}</span>
                  </span>
                  <span class="cat-bar-val tabular">${escapeHtml(fmt(cat.total))} <small style="color:var(--text-muted)">%${cat.ratio}</small></span>
                </div>
                <div class="cat-bar-track">
                  <div class="cat-bar-fill" style="width:${Math.max(2, cat.ratio)}%; background:${escapeHtml(cat.color)}"></div>
                </div>
              </button>
              ${itemsHtml}
            </div>
          `;
        }).join("")}
      </div>`;

  const safeTrendIdx = selectedTrendIdx != null && selectedTrendIdx >= 0 && selectedTrendIdx < trendPoints.length
    ? selectedTrendIdx
    : trendPoints.length - 1;

  return `
    <!-- Gelir / Gider / Kalan -->
    <section class="card hero-card">
      <div class="summary-3col">
        <div class="summary-col">
          <div class="summary-label">Gelir</div>
          <div class="summary-value income tabular">${escapeHtml(fmt(analytics.incomeTotal))}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">Gider</div>
          <div class="summary-value expense tabular">${escapeHtml(fmt(analytics.expenseTotal))}</div>
        </div>
        <div class="summary-col">
          <div class="summary-label">Kalan</div>
          <div class="summary-value ${balClass} tabular">${escapeHtml(fmt(analytics.balance))}</div>
        </div>
      </div>
    </section>

    <!-- Ödeme Durumu -->
    <section class="card">
      <div class="progress-head">
        <div>
          <h3 class="card-title">Ödeme Durumu</h3>
          <span class="card-subtitle">${analytics.paidCount} / ${analytics.totalCount} gider ödendi</span>
        </div>
        <span class="progress-pct tabular">%${analytics.paidRatio}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${analytics.paidRatio}%"></div>
      </div>
      <div class="progress-meta tabular">
        <span>Ödenen: <strong style="color:var(--income)">${escapeHtml(fmt(analytics.paidExpenseTotal))}</strong></span>
        <span>Kalan: <strong>${escapeHtml(fmt(analytics.unpaidExpenseTotal))}</strong></span>
      </div>
    </section>

    <!-- Nakit Akışı -->
    ${renderFlowCard(analytics, fmt)}

    <!-- Taksit Yükü & Tüm Zamanlar -->
    ${renderLifetimeCard(lifetime, fmt)}
    ${installmentReview > 0 ? `<div class="card">
      <h3 class="card-title">Başlangıç numarası belirsiz</h3>
      <p>${installmentReview} taksitli gider planının başlangıcını kontrol edin. Kalan borç olduğundan yüksek görünebilir.</p>
      <button type="button" class="btn btn-secondary" data-action="review-installment-starts">Taksitleri İncele</button>
    </div>` : ""}

    <!-- Kategori Dağılımı -->
    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Kategori Dağılımı</h3>
        <span class="card-subtitle">Detay için dokun</span>
      </div>
      ${catHtml}
    </section>

    <!-- Aylık Trend -->
    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Aylık Trend</h3>
        <div class="segmented" role="group" aria-label="Trend aralığı">
          <button type="button" class="seg-btn ${trendMonths === 6 ? "active" : ""}" data-action="set-trend-months" data-months="6">6 Ay</button>
          <button type="button" class="seg-btn ${trendMonths === 12 ? "active" : ""}" data-action="set-trend-months" data-months="12">12 Ay</button>
        </div>
      </div>
      ${renderTrendSvg(trendPoints, safeTrendIdx, settings)}
    </section>

    <!-- Veriyi Dışa Aktar Kısayolları -->
    <button type="button" class="action-card-btn" data-action="export-json">
      <span class="action-icon-circle">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
      </span>
      <span class="action-card-text">
        <span class="action-card-title">JSON Yedek Al</span>
        <span class="action-card-sub">Tüm geçmiş ve ayarları tek dosyada yedekle</span>
      </span>
      <span aria-hidden="true" style="color:var(--text-muted)">›</span>
    </button>

    <button type="button" class="action-card-btn" data-action="export-csv">
      <span class="action-icon-circle">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
      </span>
      <span class="action-card-text">
        <span class="action-card-title">CSV Dışa Aktar</span>
        <span class="action-card-sub">Bu dönemi Excel uyumlu CSV olarak indir</span>
      </span>
      <span aria-hidden="true" style="color:var(--text-muted)">›</span>
    </button>

    <button type="button" class="action-card-btn" data-action="print-report">
      <span class="action-icon-circle">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
      </span>
      <span class="action-card-text">
        <span class="action-card-title">PDF / Yazdır</span>
        <span class="action-card-sub">Bu dönemin özet raporunu PDF olarak kaydet</span>
      </span>
      <span aria-hidden="true" style="color:var(--text-muted)">›</span>
    </button>
  `;
}
