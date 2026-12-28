import {
  addMonthsClamped,
  diffDays,
  formatCycleShortLabel,
  isDateInCycle,
  monthDiff,
  parseISODate,
  shiftCycle,
} from "./cycle.js";

/**
 * Bir serinin 1-tabanlı belirli indeksinin varsayılan vade tarihini üretir.
 */
export function buildOccurrenceDate(series, index) {
  const idx = Math.max(1, Math.round(Number(index) || 1));
  const startParsed = parseISODate(series.startDate);
  const preferredDay = series.dayOfMonth ?? startParsed.day;
  return addMonthsClamped(series.startDate, idx - 1, preferredDay);
}

/**
 * Taksit/tekrar rozetini biçimlendirir: "1/1", "3/9", "12/∞"
 */
export function formatBadge(recurrence, index, totalCount = null) {
  const idx = Math.max(1, Math.round(Number(index) || 1));
  if (recurrence === "once") return "1/1";
  if (recurrence === "installment") {
    const total = Math.max(idx, Math.round(Number(totalCount) || 1));
    return `${idx}/${total}`;
  }
  return `${idx}/∞`;
}

/**
 * Bir kalemin güncel durumunu belirler: paid | overdue | today | soon | upcoming
 */
export function classifyStatus(item, todayStr) {
  if (item.paid) return "paid";
  if (item.dueDate < todayStr) return "overdue";
  const delta = diffDays(todayStr, item.dueDate);
  if (delta === 0) return "today";
  if (delta >= 1 && delta <= 3) return "soon";
  return "upcoming";
}

function getSeriesMaxIndex(series) {
  let maxIdx = Infinity;
  if (series.recurrence === "once") {
    maxIdx = 1;
  } else if (series.recurrence === "installment") {
    maxIdx = Math.max(1, Math.round(Number(series.totalCount) || 1));
  }
  if (series.endAfterIndex != null && Number.isFinite(Number(series.endAfterIndex))) {
    maxIdx = Math.min(maxIdx, Math.max(0, Math.round(Number(series.endAfterIndex))));
  }
  return maxIdx;
}

// Başlangıcı yalnızca açıkça kaydedilen değer veya aynı anda oluşan ilk kayıt kanıtlar.
function startInfo(s, first) {
  const total = Number(s.totalCount);
  const valid = (n) => Number.isSafeInteger(total) && Number.isSafeInteger(n) && n >= 1 && n <= total;
  const start = Number(s.startIndex);
  if (Number.isSafeInteger(start) && start >= 1) return { index: start, source: valid(start) ? "explicit" : "uncertain" };
  if (s.startIndex == null && s.createdAt && first &&
      Number.isSafeInteger(Number(first.index)) && Number(first.index) >= 1 &&
      (first.createdAt ?? first.updatedAt) === s.createdAt) {
    return { index: Number(first.index), source: valid(Number(first.index)) ? "inferred" : "uncertain" };
  }
  return { index: 1, source: "uncertain" };
}

function indexSchedule(series, entries) {
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const entryByKey = new Map();
  const firstEntries = new Map();
  for (const e of entries) {
    if (!e.seriesId || e.index == null) continue;
    entryByKey.set(`${e.seriesId}#${e.index}`, e);
    const s = seriesById.get(e.seriesId);
    if (s?.recurrence !== "installment") continue;
    const idx = Number(e.index);
    const first = firstEntries.get(s.id);
    if (Number.isSafeInteger(idx) && idx >= 1 && (!first || idx < Number(first.index))) {
      firstEntries.set(s.id, e);
    }
  }
  const info = (s) => startInfo(s, firstEntries.get(s.id));
  const firstIndex = (s) => s.recurrence === "installment" ? info(s).index : 1;
  return { seriesById, entryByKey, firstIndex, info, firstEntries };
}

// İnceleme salt okunurdur. İlk görülen numara tek başına başlangıç kanıtı değildir.
export function inspectInstallmentStarts({ series = [], entries = [] }) {
  const schedule = indexSchedule(series, entries);
  return series.filter(s => s.recurrence === "installment").map(s => ({
    series: s,
    ...schedule.info(s),
    firstRecordIndex: schedule.firstEntries.has(s.id)
      ? Number(schedule.firstEntries.get(s.id).index) : null,
    firstRecordDate: schedule.firstEntries.get(s.id)?.dueDate ?? null,
  }));
}

// Sadece plan metadatası değişebilir; mevcut ödenmiş/açık somut kayıt korunur.
export function previewInstallmentStart(series, entries, index) {
  if (series?.recurrence !== "installment" ||
      !Number.isSafeInteger(index) || index < 1 ||
      !Number.isSafeInteger(Number(series.totalCount)) || index > Number(series.totalCount)) {
    throw new Error("Başlangıç, toplam taksit sayısı içinde bir tam sayı olmalı.");
  }
  const rows = entries.filter(e => e.seriesId === series.id);
  if (rows.some(e => !e.deleted && (!Number.isSafeInteger(Number(e.index)) ||
      Number(e.index) < index))) {
    throw new Error("Seçilen başlangıçtan önce kayıtlı taksit var. Ödeme geçmişini korumak için bu başlangıç kaydedilemez.");
  }
  const updated = { ...series, startIndex: index };
  // Gelir planlarında da aynı taksit sayma kurallarını göster.
  const summarize = s => computeLifetimeSummary({ series: [{ ...s, type: "expense" }], entries: rows });
  return { updated, before: summarize(series), after: summarize(updated) };
}

/**
 * Seçili döneme düşen tüm gider veya gelir kalemlerini (somut + sanal) projekte eder.
 */
export function projectCycleItems({ series = [], entries = [], cycle, type = "expense", todayStr }) {
  const { seriesById, entryByKey, firstIndex } = indexSchedule(series, entries);

  const result = [];
  const includedEntryIds = new Set();

  const cycleStart = parseISODate(cycle.startDate);
  const cycleEnd = parseISODate(cycle.endDate);

  for (const s of series) {
    if (type && s.type !== type) continue;
    const maxIdx = getSeriesMaxIndex(s);
    if (maxIdx < 1) continue;

    const startParsed = parseISODate(s.startDate);
    const minMonthOffset = monthDiff(startParsed.year, startParsed.month, cycleStart.year, cycleStart.month) - 1;
    const maxMonthOffset = monthDiff(startParsed.year, startParsed.month, cycleEnd.year, cycleEnd.month) + 1;

    const startIdx = Math.max(firstIndex(s), minMonthOffset + 1);
    const endIdx = Math.min(maxIdx, Math.max(0, maxMonthOffset + 1));

    for (let idx = startIdx; idx <= endIdx; idx += 1) {
      const key = `${s.id}#${idx}`;
      const existing = entryByKey.get(key);
      if (existing && existing.deleted) {
        includedEntryIds.add(existing.id);
        continue;
      }

      const defaultDue = buildOccurrenceDate(s, idx);
      const dueDate = existing?.dueDate || defaultDue;
      if (!isDateInCycle(dueDate, cycle)) continue;

      if (existing) includedEntryIds.add(existing.id);

      const amount = existing
        ? Number(existing.amount) || 0
        : s.variableAmount
          ? 0
          : Number(s.defaultAmount) || 0;

      const item = {
        id: existing ? existing.id : `virtual_${s.id}_${idx}`,
        entryId: existing ? existing.id : null,
        seriesId: s.id,
        index: idx,
        type: existing?.type || s.type,
        title: existing?.title || s.title,
        categoryId: existing?.categoryId || s.categoryId || "cat_diger",
        dueDate,
        amount,
        paid: Boolean(existing?.paid),
        paidAt: existing?.paidAt || null,
        notes: existing?.notes ?? s.notes ?? "",
        recurrence: s.recurrence,
        totalCount: s.totalCount ?? null,
        variableAmount: Boolean(s.variableAmount),
        defaultAmount: Number(s.defaultAmount) || 0,
        badge: formatBadge(s.recurrence, idx, s.totalCount),
        isMaterialized: Boolean(existing),
        status: "upcoming",
      };
      item.status = classifyStatus(item, todayStr);
      result.push(item);
    }
  }

  // Tarihi başka bir döneme taşınmış somut entry'ler veya serisi olmayan tekil entry'ler
  for (const e of entries) {
    if (e.deleted || includedEntryIds.has(e.id)) continue;
    const parentSeries = e.seriesId ? seriesById.get(e.seriesId) : null;
    const itemType = e.type || parentSeries?.type;
    if (type && itemType !== type) continue;
    if (!e.dueDate || !isDateInCycle(e.dueDate, cycle)) continue;

    const recurrence = parentSeries?.recurrence || "once";
    const totalCount = parentSeries?.totalCount ?? null;
    const idx = e.index ?? 1;

    const item = {
      id: e.id,
      entryId: e.id,
      seriesId: e.seriesId || null,
      index: idx,
      type: itemType,
      title: e.title || parentSeries?.title || "Adsız Kayıt",
      categoryId: e.categoryId || parentSeries?.categoryId || "cat_diger",
      dueDate: e.dueDate,
      amount: Number(e.amount) || 0,
      paid: Boolean(e.paid),
      paidAt: e.paidAt || null,
      notes: e.notes ?? parentSeries?.notes ?? "",
      recurrence,
      totalCount,
      variableAmount: Boolean(parentSeries?.variableAmount),
      defaultAmount: Number(parentSeries?.defaultAmount ?? e.amount) || 0,
      badge: formatBadge(recurrence, idx, totalCount),
      isMaterialized: true,
      status: "upcoming",
    };
    item.status = classifyStatus(item, todayStr);
    result.push(item);
  }

  result.sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return a.title.localeCompare(b.title, "tr");
  });

  return result;
}

/**
 * Seçili dönem için sade analiz metriklerini hesaplar.
 */
export function computeCycleAnalytics({ series = [], entries = [], categories = [], cycle, todayStr }) {
  const incomes = projectCycleItems({ series, entries, cycle, type: "income", todayStr });
  const expenses = projectCycleItems({ series, entries, cycle, type: "expense", todayStr });

  const incomeTotal = incomes.reduce((sum, i) => sum + i.amount, 0);
  const expenseTotal = expenses.reduce((sum, i) => sum + i.amount, 0);
  const paidIncomeTotal = incomes.filter((i) => i.paid).reduce((sum, i) => sum + i.amount, 0);
  const paidExpenseTotal = expenses.filter((i) => i.paid).reduce((sum, i) => sum + i.amount, 0);
  const unpaidExpenseTotal = Math.max(0, expenseTotal - paidExpenseTotal);
  const paidCount = expenses.filter((i) => i.paid).length;
  const totalCount = expenses.length;

  let paidRatio = 0;
  if (expenseTotal > 0) {
    paidRatio = Math.min(100, Math.round((paidExpenseTotal / expenseTotal) * 100));
  } else if (totalCount > 0) {
    paidRatio = Math.round((paidCount / totalCount) * 100);
  }

  const catMap = new Map();
  for (const c of categories) {
    catMap.set(c.id, c);
  }

  const buckets = new Map();
  for (const item of expenses) {
    const cid = item.categoryId || "cat_diger";
    if (!buckets.has(cid)) {
      const cat = catMap.get(cid) || { id: cid, name: "Diğer", color: "#6B7280" };
      buckets.set(cid, {
        categoryId: cid,
        name: cat.name,
        color: cat.color || "#6B7280",
        total: 0,
        count: 0,
        items: [],
      });
    }
    const b = buckets.get(cid);
    b.total += item.amount;
    b.count += 1;
    b.items.push(item);
  }

  const categoryBreakdown = [...buckets.values()]
    .map((b) => ({
      ...b,
      ratio: expenseTotal > 0 ? Math.round((b.total / expenseTotal) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "tr"));

  return {
    incomeTotal,
    expenseTotal,
    balance: incomeTotal - expenseTotal,
    paidIncomeTotal,
    unpaidIncomeTotal: Math.max(0, incomeTotal - paidIncomeTotal),
    paidExpenseTotal,
    unpaidExpenseTotal,
    paidRatio,
    paidCount,
    totalCount,
    overdueCount: expenses.filter((i) => i.status === "overdue").length,
    todayCount: expenses.filter((i) => i.status === "today").length,
    soonCount: expenses.filter((i) => i.status === "soon").length,
    categoryBreakdown,
    incomes,
    expenses,
  };
}

/**
 * Tüm zamanlar toplamları ve aktif taksitli planların kalan borç yükünü hesaplar.
 */
export function computeLifetimeSummary({ series = [], entries = [] }) {
  const { entryByKey, firstIndex } = indexSchedule(series, entries);

  let totalIncomeAllTime = 0;
  let totalExpenseAllTime = 0;
  let paidExpenseAllTime = 0;

  for (const e of entries) {
    if (e.deleted) continue;
    const amt = Number(e.amount) || 0;
    if (e.type === "income") {
      totalIncomeAllTime += amt;
    } else {
      totalExpenseAllTime += amt;
      if (e.paid) paidExpenseAllTime += amt;
    }
  }

  let remainingInstallmentTotal = 0;
  let remainingInstallmentCount = 0;
  let activeInstallmentPlans = 0;

  for (const s of series) {
    if (s.type !== "expense" || s.recurrence !== "installment") continue;
    const maxIdx = getSeriesMaxIndex(s);
    if (!Number.isFinite(maxIdx) || maxIdx < 1) continue;

    let planRemaining = 0;
    const startIdx = firstIndex(s);
    for (let idx = startIdx; idx <= maxIdx; idx += 1) {
      const existing = entryByKey.get(`${s.id}#${idx}`);
      if (existing?.deleted || existing?.paid) continue;
      // Vadenin geçmesi borcu kapatmaz. Sanal taksitler de plana dahildir.
      const amt = existing
        ? Number(existing.amount) || 0
        : s.variableAmount
          ? 0
          : Number(s.defaultAmount) || 0;
      remainingInstallmentTotal += amt;
      remainingInstallmentCount += 1;
      planRemaining += 1;
    }
    if (planRemaining > 0) activeInstallmentPlans += 1;
  }

  return {
    totalIncomeAllTime,
    totalExpenseAllTime,
    paidExpenseAllTime,
    remainingInstallmentTotal,
    remainingInstallmentCount,
    activeInstallmentPlans,
  };
}

/**
 * baseCycle dahil geriye doğru monthsBack kadar dönemin Gelir / Gider / Kalan serisini üretir.
 */
export function computeTrend({ series = [], entries = [], baseCycle, monthsBack = 6, todayStr }) {
  const count = Math.max(1, Math.min(24, Math.round(Number(monthsBack) || 6)));
  const points = [];
  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const cycle = shiftCycle(baseCycle, offset);
    const incomes = projectCycleItems({ series, entries, cycle, type: "income", todayStr });
    const expenses = projectCycleItems({ series, entries, cycle, type: "expense", todayStr });
    const incomeTotal = incomes.reduce((sum, i) => sum + i.amount, 0);
    const expenseTotal = expenses.reduce((sum, i) => sum + i.amount, 0);
    points.push({
      cycle,
      shortLabel: formatCycleShortLabel(cycle),
      incomeTotal,
      expenseTotal,
      balance: incomeTotal - expenseTotal,
    });
  }
  return points;
}
