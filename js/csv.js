import { generateId, pad2, parseISODate } from "./cycle.js";

const TR_MONTH_MAP = {
  oca: 1, ocak: 1, jan: 1, january: 1,
  sub: 2, "şub": 2, subat: 2, "şubat": 2, feb: 2, february: 2,
  mar: 3, mart: 3, march: 3,
  nis: 4, nisan: 4, apr: 4, april: 4,
  may: 5, mayis: 5, "mayıs": 5,
  haz: 6, haziran: 6, jun: 6, june: 6,
  tem: 7, temmuz: 7, jul: 7, july: 7,
  agu: 8, "ağu": 8, agustos: 8, "ağustos": 8, aug: 8, august: 8,
  eyl: 9, eylul: 9, "eylül": 9, sep: 9, sept: 9, september: 9,
  eki: 10, ekim: 10, oct: 10, october: 10,
  kas: 11, kasim: 11, "kasım": 11, nov: 11, november: 11,
  ara: 12, aralik: 12, "aralık": 12, dec: 12, december: 12,
};

const PALETTE = [
  "#475569", "#8B5CF6", "#FACC15", "#65A30D", "#EF4444",
  "#3B82F6", "#10B981", "#22C55E", "#06B6D4", "#F97316",
  "#EC4899", "#6366F1",
];

function escapeCsvCell(value, delimiter = ";") {
  const str = value == null ? "" : String(value);
  if (str.includes(delimiter) || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Excel (Türkiye yerel ayarı) uyumlu UTF-8 BOM + ';' ayırıcılı CSV üretir.
 */
export function exportToCsv(items = [], categories = []) {
  const catNameById = new Map(categories.map((c) => [c.id, c.name]));
  const header = ["Tarih", "Tür", "Başlık", "Kategori", "Taksit/Tekrar", "Tutar", "Durum", "Not"];
  const lines = [header.join(";")];

  for (const item of items) {
    const amountNum = Number(item.amount) || 0;
    const amountStr = amountNum.toFixed(2).replace(".", ",");
    const row = [
      item.dueDate || "",
      item.type === "income" ? "Gelir" : "Gider",
      item.title || "",
      catNameById.get(item.categoryId) || "Diğer",
      item.badge || "1/1",
      amountStr,
      item.paid ? "Ödendi" : "Bekliyor",
      item.notes || "",
    ];
    lines.push(row.map((cell) => escapeCsvCell(cell, ";")).join(";"));
  }

  return "\uFEFF" + lines.join("\r\n");
}

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || "";
  const semi = (firstLine.match(/;/g) || []).length;
  const comma = (firstLine.match(/,/g) || []).length;
  const tab = (firstLine.match(/\t/g) || []).length;
  if (semi >= comma && semi >= tab && semi > 0) return ";";
  if (tab > comma && tab > semi) return "\t";
  return ",";
}

/**
 * Tırnak içi ayırıcı ve satır sonlarını destekleyen sağlam CSV ayrıştırıcı.
 */
export function parseCsvRows(rawText) {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  if (!text.trim()) return [];
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

/**
 * "12.345,67₺", "1.500 TL", "2150.00", "-3.000" gibi değerleri sayıya çevirir.
 */
export function parseTurkishNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  let str = String(raw || "").trim();
  if (!str) return 0;

  str = str.replace(/[₺$€£\s]/g, "").replace(/TL|TRY|USD|EUR/gi, "");
  const isNegative = str.startsWith("-") || (str.startsWith("(") && str.endsWith(")"));
  str = str.replace(/[()+-]/g, "");

  const hasComma = str.includes(",");
  const hasDot = str.includes(".");

  if (hasComma && hasDot) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      // Türkiye biçimi: 1.234,56
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      // US biçimi: 1,234.56
      str = str.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = str.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      str = `${parts[0]}.${parts[1]}`;
    } else {
      str = str.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = str.split(".");
    if (parts.length > 2) {
      str = str.replace(/\./g, "");
    } else if (parts.length === 2 && parts[1].length === 3) {
      // Binlik nokta (ör. 5.500)
      str = str.replace(".", "");
    }
  }

  const num = Number.parseFloat(str);
  if (!Number.isFinite(num)) return 0;
  return isNegative ? -Math.abs(num) : num;
}

/**
 * YYYY-MM-DD, DD.MM.YYYY, DD/MM/YYYY, "15 Ara 2026" gibi tarihleri YYYY-MM-DD'ye çevirir.
 */
export function parseFlexibleDate(raw) {
  const str = String(raw || "").trim();
  if (!str) return null;

  // YYYY-MM-DD veya YYYY/MM/DD
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(str);
  if (m) {
    return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  }

  // DD.MM.YYYY veya DD/MM/YYYY veya DD-MM-YYYY
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(str);
  if (m) {
    return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  }

  // "15 Ara 2026" / "15 Aralık 2026" / "15 Ara '26"
  m = /^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\.?\s+'?(\d{2,4})/.exec(str);
  if (m) {
    const day = Number(m[1]);
    const monKey = m[2].toLocaleLowerCase("tr");
    const month = TR_MONTH_MAP[monKey];
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

function normHeader(h) {
  return String(h || "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");
}

function findColumn(headers, candidates) {
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    if (candidates.some((c) => h === c || h.includes(c))) {
      return i;
    }
  }
  return -1;
}

function parseBadgeInfo(raw) {
  const str = String(raw || "").trim();
  if (!str) return null;
  let m = /^(\d+)\s*\/\s*(\d+)$/.exec(str);
  if (m) {
    const index = Number(m[1]);
    const total = Number(m[2]);
    return {
      index,
      recurrence: total <= 1 ? "once" : "installment",
      totalCount: total <= 1 ? 1 : total,
    };
  }
  m = /^(\d+)\s*\/\s*(?:∞|inf|sonsuz|suresiz|süresiz)$/i.exec(str);
  if (m) {
    return {
      index: Number(m[1]),
      recurrence: "infinite",
      totalCount: null,
    };
  }
  return null;
}

function isTruthyPaid(raw) {
  const s = normHeader(raw);
  if (!s) return false;
  return (
    s.includes("odendi") ||
    s.includes("alindi") ||
    s.includes("paid") ||
    s.includes("tamam") ||
    s === "evet" ||
    s === "yes" ||
    s === "true" ||
    s === "1"
  );
}

/**
 * Ödedim mi veya ONERFINANS CSV dosyasını ayrıştırıp { categories, series, entries, summary } üretir.
 */
export function parseOdedimmiCsv(csvText, existingCategories = []) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error("CSV dosyasında başlık veya veri satırı bulunamadı.");
  }

  const headers = rows[0].map(normHeader);
  const colDate = findColumn(headers, ["tarih", "date", "vade", "duedate", "gun"]);
  const colTitle = findColumn(headers, ["baslik", "aciklama", "ad", "isim", "odeme", "title", "name", "description"]);
  const colAmount = findColumn(headers, ["tutar", "miktar", "amount", "ucret", "fiyat", "value"]);
  const colType = findColumn(headers, ["tur", "tip", "type", "islem"]);
  const colCat = findColumn(headers, ["kategori", "category", "grup", "group"]);
  const colStatus = findColumn(headers, ["durum", "status", "odendi", "paid"]);
  const colBadge = findColumn(headers, ["taksit", "tekrar", "recurrence", "installment", "donem", "periyot", "badge"]);
  const colNotes = findColumn(headers, ["not", "notes", "detay", "memo"]);

  if (colTitle === -1 || colAmount === -1) {
    throw new Error("CSV sütunları tanınamadı. En az 'Başlık/Açıklama' ve 'Tutar' sütunları gereklidir.");
  }

  const catList = existingCategories.map((c) => ({ ...c }));
  const catByNorm = new Map(catList.map((c) => [normHeader(c.name), c]));
  const newCategoriesCount = { value: 0 };

  function getOrCreateCategory(rawName, type) {
    const clean = String(rawName || "").trim();
    if (!clean) {
      return type === "income"
        ? (catList.find((c) => c.id === "cat_maas")?.id || catList[0]?.id || "cat_diger")
        : (catList.find((c) => c.id === "cat_diger")?.id || catList[0]?.id || "cat_diger");
    }
    const key = normHeader(clean);
    if (catByNorm.has(key)) return catByNorm.get(key).id;
    const cat = {
      id: generateId("cat"),
      name: clean,
      type: type === "income" ? "income" : "expense",
      color: PALETTE[catList.length % PALETTE.length],
      order: catList.length + 1,
    };
    catList.push(cat);
    catByNorm.set(key, cat);
    newCategoriesCount.value += 1;
    return cat.id;
  }

  const rawItems = [];
  let skipped = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const title = r[colTitle] || "";
    if (!title) {
      skipped += 1;
      continue;
    }

    const rawAmount = parseTurkishNumber(r[colAmount]);
    const typeText = colType !== -1 ? normHeader(r[colType]) : "";
    let type = "expense";
    if (typeText.includes("gelir") || typeText.includes("income") || typeText.includes("tahsil")) {
      type = "income";
    } else if (typeText.includes("gider") || typeText.includes("expense") || typeText.includes("odeme")) {
      type = "expense";
    } else if (rawAmount > 0 && typeText === "" && colType === -1) {
      type = "expense";
    }

    const dueDate = colDate !== -1 ? parseFlexibleDate(r[colDate]) : null;
    if (!dueDate) {
      skipped += 1;
      continue;
    }

    const categoryId = getOrCreateCategory(colCat !== -1 ? r[colCat] : "", type);
    const paid = colStatus !== -1 ? isTruthyPaid(r[colStatus]) : false;
    const badgeInfo = colBadge !== -1 ? parseBadgeInfo(r[colBadge]) : null;
    const notes = colNotes !== -1 ? (r[colNotes] || "") : "";

    rawItems.push({
      title,
      type,
      amount: Math.abs(rawAmount),
      dueDate,
      categoryId,
      paid,
      badgeInfo,
      notes,
    });
  }

  // Aynı tür + başlık altındaki kayıtları serilere grupla
  const groups = new Map();
  for (const item of rawItems) {
    const key = `${item.type}::${normHeader(item.title)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const series = [];
  const entries = [];
  const nowIso = new Date().toISOString();

  for (const groupItems of groups.values()) {
    groupItems.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
    const first = groupItems[0];
    const last = groupItems[groupItems.length - 1];
    const parsedFirst = parseISODate(first.dueDate);

    // Eğer aynı ay içinde birden fazla satır varsa ayrı tekil seri olarak bırak
    const uniqueMonths = new Set(groupItems.map((it) => it.dueDate.slice(0, 7)));
    const badgeSample = groupItems.find((it) => it.badgeInfo)?.badgeInfo || null;

    if (groupItems.length > 1 && uniqueMonths.size === groupItems.length) {
      const seriesId = generateId("ser");
      const uniqueAmounts = new Set(groupItems.map((it) => Math.round(it.amount * 100)));
      const variableAmount = uniqueAmounts.size > 1;
      const recurrence = badgeSample ? badgeSample.recurrence : "infinite";
      const totalCount = recurrence === "installment" ? (badgeSample?.totalCount || groupItems.length) : null;

      series.push({
        id: seriesId,
        type: first.type,
        title: first.title,
        categoryId: first.categoryId,
        defaultAmount: last.amount,
        variableAmount,
        recurrence: recurrence === "once" ? "infinite" : recurrence,
        totalCount,
        dayOfMonth: parsedFirst.day,
        startDate: first.dueDate,
        endAfterIndex: null,
        notes: first.notes || "",
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      groupItems.forEach((it, idx) => {
        entries.push({
          id: generateId("ent"),
          seriesId,
          index: idx + 1,
          type: it.type,
          title: it.title,
          categoryId: it.categoryId,
          dueDate: it.dueDate,
          amount: it.amount,
          paid: it.paid,
          paidAt: it.paid ? `${it.dueDate}T12:00:00.000Z` : null,
          deleted: false,
          notes: it.notes || "",
          updatedAt: nowIso,
        });
      });
    } else {
      for (const it of groupItems) {
        const seriesId = generateId("ser");
        const p = parseISODate(it.dueDate);
        const rec = it.badgeInfo?.recurrence || "once";
        const idx = it.badgeInfo?.index || 1;
        const total = rec === "installment" ? (it.badgeInfo?.totalCount || idx) : rec === "once" ? 1 : null;

        series.push({
          id: seriesId,
          type: it.type,
          title: it.title,
          categoryId: it.categoryId,
          defaultAmount: it.amount,
          variableAmount: false,
          recurrence: rec,
          totalCount: total,
          dayOfMonth: p.day,
          startDate: it.dueDate,
          endAfterIndex: null,
          notes: it.notes || "",
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        entries.push({
          id: generateId("ent"),
          seriesId,
          index: 1,
          type: it.type,
          title: it.title,
          categoryId: it.categoryId,
          dueDate: it.dueDate,
          amount: it.amount,
          paid: it.paid,
          paidAt: it.paid ? `${it.dueDate}T12:00:00.000Z` : null,
          deleted: false,
          notes: it.notes || "",
          updatedAt: nowIso,
        });
      }
    }
  }

  return {
    categories: catList,
    series,
    entries,
    summary: {
      rowCount: rawItems.length,
      seriesCount: series.length,
      entryCount: entries.length,
      newCategoriesCount: newCategoriesCount.value,
      skipped,
    },
  };
}
