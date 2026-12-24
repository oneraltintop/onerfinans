import test from "node:test";
import assert from "node:assert/strict";
import {
  addMonthsClamped,
  daysInMonth,
  diffDays,
  formatCurrency,
  formatCycleLabel,
  formatShortDate,
  getCycleForDate,
  shiftCycle,
} from "../js/cycle.js";

test("getCycleForDate ayın 15'i kesim gününe göre yıl geçişini doğru hesaplar", () => {
  const dec = getCycleForDate("2026-12-24", 15);
  assert.equal(dec.startDate, "2026-12-15");
  assert.equal(dec.endDate, "2027-01-14");
  assert.equal(formatCycleLabel(dec), "15 Ara '26 - 14 Oca '27");

  const earlyDec = getCycleForDate("2026-12-14", 15);
  assert.equal(earlyDec.startDate, "2026-11-15");
  assert.equal(earlyDec.endDate, "2026-12-14");
  assert.equal(formatCycleLabel(earlyDec), "15 Kas '26 - 14 Ara '26");

  const exactStart = getCycleForDate("2026-12-15", 15);
  assert.equal(exactStart.startDate, "2026-12-15");
  assert.equal(exactStart.endDate, "2027-01-14");
});

test("getCycleForDate ayın 1'i ve artık yıl Şubat sınırını doğru hesaplar", () => {
  const febLeap = getCycleForDate("2028-02-10", 1);
  assert.equal(febLeap.startDate, "2028-02-01");
  assert.equal(febLeap.endDate, "2028-02-29");

  const febNorm = getCycleForDate("2027-02-10", 1);
  assert.equal(febNorm.startDate, "2027-02-01");
  assert.equal(febNorm.endDate, "2027-02-28");
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2027, 2), 28);
});

test("shiftCycle ileri/geri dönemleri doğru kaydırır", () => {
  const base = getCycleForDate("2026-12-20", 15);
  const next = shiftCycle(base, 1);
  const prev = shiftCycle(base, -1);
  assert.equal(next.startDate, "2027-01-15");
  assert.equal(next.endDate, "2027-02-14");
  assert.equal(prev.startDate, "2026-11-15");
  assert.equal(prev.endDate, "2026-12-14");
});

test("addMonthsClamped kısa aylarda günü kenetler ve sonraki uzun ayda korur", () => {
  assert.equal(addMonthsClamped("2026-01-31", 1, 31), "2026-02-28");
  assert.equal(addMonthsClamped("2026-01-31", 2, 31), "2026-03-31");
  assert.equal(addMonthsClamped("2026-01-31", 3, 31), "2026-04-30");
  assert.equal(addMonthsClamped("2028-01-31", 1, 31), "2028-02-29");
});

test("diffDays DST geçişinden etkilenmeden tam gün farkı döner", () => {
  assert.equal(diffDays("2026-12-20", "2026-12-25"), 5);
  assert.equal(diffDays("2026-12-25", "2026-12-20"), -5);
  assert.equal(diffDays("2026-12-31", "2027-01-01"), 1);
});

test("formatCurrency ve formatShortDate Türkçe biçimlendirme ve gizlilik modu", () => {
  assert.equal(formatCurrency(12500), "12.500₺");
  assert.equal(formatCurrency(12500.5), "12.500,50₺");
  assert.equal(formatCurrency(12500, { privacy: true }), "••••₺");
  assert.equal(formatShortDate("2026-12-15"), "15 Ara 2026");
});
