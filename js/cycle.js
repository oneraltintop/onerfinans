export const MONTHS_TR_SHORT = [
  "Oca", "Şub", "Mar", "Nis", "May", "Haz",
  "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara",
];

export const MONTHS_TR_FULL = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

export const WEEKDAYS_TR_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatISODateParts(year, month1, day) {
  return `${year}-${pad2(month1)}-${pad2(day)}`;
}

/**
 * YYYY-MM-DD dizesini saat dilimi kayması olmadan { year, month, day } nesnesine çevirir.
 */
export function parseISODate(dateStr) {
  if (typeof dateStr !== "string") {
    throw new Error(`Geçersiz tarih dizesi: ${dateStr}`);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Geçersiz tarih formatı (YYYY-MM-DD bekleniyor): ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    throw new Error(`Geçersiz ay: ${month}`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Geçersiz gün: ${day} (${year}-${pad2(month)})`);
  }
  return { year, month, day };
}

/**
 * Date nesnesini yerel takvim gününe göre YYYY-MM-DD dizesine çevirir.
 */
export function toISODate(date = new Date()) {
  if (typeof date === "string") {
    const p = parseISODate(date);
    return formatISODateParts(p.year, p.month, p.day);
  }
  return formatISODateParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/**
 * Verilen yıl ve 1-12 arası ay için gün sayısını döndürür (artık yıl destekli).
 */
export function daysInMonth(year, month1To12) {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * İki YYYY-MM-DD tarihi arasındaki gün farkını (b - a) DST hatasız döndürür.
 */
export function diffDays(aStr, bStr) {
  const a = parseISODate(aStr);
  const b = parseISODate(bStr);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

/**
 * YYYY-MM-DD tarihine gün ekler/çıkarır.
 */
export function addDays(dateStr, deltaDays) {
  const p = parseISODate(dateStr);
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day + deltaDays));
  return formatISODateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Pazartesi=0 ... Pazar=6 haftanın günü indeksini döndürür.
 */
export function getWeekdayMon0(dateStr) {
  const p = parseISODate(dateStr);
  const jsDay = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return (jsDay + 6) % 7;
}

/**
 * Başlangıç tarihine ay ekler; kısa aylarda preferredDay (varsayılan başlangıç günü)
 * ayın son gününe kenetlenir ve sonraki uzun aylarda tekrar korunur.
 */
export function addMonthsClamped(startDateStr, monthsOffset, preferredDay = null) {
  const p = parseISODate(startDateStr);
  const targetDay = preferredDay != null ? preferredDay : p.day;
  const totalMonths = p.year * 12 + (p.month - 1) + monthsOffset;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  const clampedDay = Math.min(Math.max(1, targetDay), daysInMonth(year, month));
  return formatISODateParts(year, month, clampedDay);
}

/**
 * İki ay (year, month) arasındaki tam ay farkını (b - a) döndürür.
 */
export function monthDiff(yearA, monthA, yearB, monthB) {
  return (yearB - yearA) * 12 + (monthB - monthA);
}

/**
 * Verilen tarih ve bütçe kesim günü (1-28) için dönemi döndürür.
 */
export function getCycleForDate(dateStr, startDay = 15) {
  const clampedStart = Math.min(28, Math.max(1, Math.round(Number(startDay) || 15)));
  const p = parseISODate(dateStr);

  let anchorYear = p.year;
  let anchorMonth = p.month;
  if (p.day < clampedStart) {
    anchorMonth -= 1;
    if (anchorMonth < 1) {
      anchorMonth = 12;
      anchorYear -= 1;
    }
  }

  const startDate = formatISODateParts(anchorYear, anchorMonth, clampedStart);
  const nextStart = addMonthsClamped(startDate, 1, clampedStart);
  const endDate = addDays(nextStart, -1);

  return {
    startDate,
    endDate,
    anchorYear,
    anchorMonth,
    startDay: clampedStart,
  };
}

/**
 * Bir bütçe dönemini deltaMonths kadar ileri/geri kaydırır.
 */
export function shiftCycle(cycle, deltaMonths) {
  const nextStart = addMonthsClamped(cycle.startDate, deltaMonths, cycle.startDay);
  return getCycleForDate(nextStart, cycle.startDay);
}

export function isSameCycle(a, b) {
  if (!a || !b) return false;
  return a.startDate === b.startDate && a.endDate === b.endDate;
}

export function isDateInCycle(dateStr, cycle) {
  return dateStr >= cycle.startDate && dateStr <= cycle.endDate;
}

/**
 * Örn: "15 Ara '26 - 14 Oca '27" veya "1 Ara '26 - 31 Ara '26"
 */
export function formatCycleLabel(cycle) {
  const s = parseISODate(cycle.startDate);
  const e = parseISODate(cycle.endDate);
  const sYr = String(s.year).slice(-2);
  const eYr = String(e.year).slice(-2);
  const sMon = MONTHS_TR_SHORT[s.month - 1];
  const eMon = MONTHS_TR_SHORT[e.month - 1];
  return `${s.day} ${sMon} '${sYr} - ${e.day} ${eMon} '${eYr}`;
}

export function formatCycleShortLabel(cycle) {
  const s = parseISODate(cycle.startDate);
  return MONTHS_TR_SHORT[s.month - 1];
}

export function formatShortDate(dateStr, includeYear = true) {
  const p = parseISODate(dateStr);
  const mon = MONTHS_TR_SHORT[p.month - 1];
  return includeYear ? `${p.day} ${mon} ${p.year}` : `${p.day} ${mon}`;
}

export function formatCurrency(amount, { privacy = false, currency = "TRY" } = {}) {
  const symbol = currency === "USD" ? "$" : currency === "EUR" ? "€" : "₺";
  if (privacy) {
    return `••••${symbol}`;
  }
  const value = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const rounded = Math.round(value * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  const formatted = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rounded);
  return `${formatted}${symbol}`;
}

export function generateId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
