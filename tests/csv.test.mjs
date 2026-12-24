import test from "node:test";
import assert from "node:assert/strict";
import {
  exportToCsv,
  parseCsvRows,
  parseFlexibleDate,
  parseOdedimmiCsv,
  parseTurkishNumber,
} from "../js/csv.js";

test("parseTurkishNumber farklı para biçimlerini doğru çözer", () => {
  assert.equal(parseTurkishNumber("12.345,67₺"), 12345.67);
  assert.equal(parseTurkishNumber("1.500 TL"), 1500);
  assert.equal(parseTurkishNumber("2150.00"), 2150);
  assert.equal(parseTurkishNumber("1,234.56"), 1234.56);
  assert.equal(parseTurkishNumber("-3.000"), -3000);
  assert.equal(parseTurkishNumber("0₺"), 0);
});

test("parseFlexibleDate Türkçe ve ISO tarihleri YYYY-MM-DD yapar", () => {
  assert.equal(parseFlexibleDate("2026-12-15"), "2026-12-15");
  assert.equal(parseFlexibleDate("15.12.2026"), "2026-12-15");
  assert.equal(parseFlexibleDate("05/01/2027"), "2027-01-05");
  assert.equal(parseFlexibleDate("18 Ara 2026"), "2026-12-18");
  assert.equal(parseFlexibleDate("3 Şub 2027"), "2027-02-03");
});

test("exportToCsv ve parseOdedimmiCsv gidiş-dönüş tutarlı çalışır", () => {
  const categories = [
    { id: "cat_ev", name: "Ev & Kira", type: "both", color: "#EF4444", order: 1 },
    { id: "cat_maas", name: "Maaş & Sabit", type: "income", color: "#22C55E", order: 2 },
  ];
  const sampleItems = [
    {
      dueDate: "2026-11-15",
      type: "expense",
      title: "Örnek Abonelik",
      categoryId: "cat_ev",
      badge: "1/∞",
      amount: 1200,
      paid: true,
      notes: "Otomatik; deneme",
    },
    {
      dueDate: "2026-12-15",
      type: "expense",
      title: "Örnek Abonelik",
      categoryId: "cat_ev",
      badge: "2/∞",
      amount: 1350.5,
      paid: false,
      notes: "",
    },
    {
      dueDate: "2026-12-15",
      type: "income",
      title: "Örnek Aylık Gelir",
      categoryId: "cat_maas",
      badge: "1/∞",
      amount: 25000,
      paid: true,
      notes: "",
    },
  ];

  const csv = exportToCsv(sampleItems, categories);
  assert.ok(csv.startsWith("\uFEFF"));
  const parsedRows = parseCsvRows(csv);
  assert.equal(parsedRows.length, 4);
  assert.equal(parsedRows[1][7], "Otomatik; deneme");

  const imported = parseOdedimmiCsv(csv, categories);
  assert.equal(imported.summary.rowCount, 3);
  assert.equal(imported.summary.seriesCount, 2); // İki aylık abonelik tek seride gruplandı
  assert.equal(imported.summary.entryCount, 3);
  assert.equal(imported.summary.skipped, 0);

  const subSeries = imported.series.find((s) => s.title === "Örnek Abonelik");
  assert.ok(subSeries);
  assert.equal(subSeries.variableAmount, true);
  assert.equal(subSeries.defaultAmount, 1350.5);
});
