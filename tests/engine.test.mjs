import test from "node:test";
import assert from "node:assert/strict";
import { getCycleForDate } from "../js/cycle.js";
import {
  classifyStatus,
  computeCycleAnalytics,
  computeLifetimeSummary,
  computeTrend,
  projectCycleItems,
} from "../js/engine.js";

const SAMPLE_CATEGORIES = [
  { id: "cat_ev", name: "Ev & Kira", type: "both", color: "#EF4444" },
  { id: "cat_kk", name: "Kredi Kartı", type: "expense", color: "#475569" },
  { id: "cat_maas", name: "Maaş & Sabit", type: "income", color: "#22C55E" },
  { id: "cat_fatura", name: "Fatura & Abonelik", type: "expense", color: "#3B82F6" },
];

const SAMPLE_SERIES = [
  {
    id: "ser_once",
    type: "expense",
    title: "Örnek Tek Seferlik",
    categoryId: "cat_fatura",
    defaultAmount: 1000,
    variableAmount: false,
    recurrence: "once",
    totalCount: 1,
    dayOfMonth: 18,
    startDate: "2026-12-18",
    endAfterIndex: null,
  },
  {
    id: "ser_inst",
    type: "expense",
    title: "Örnek Taksit",
    categoryId: "cat_ev",
    defaultAmount: 2500,
    variableAmount: false,
    recurrence: "installment",
    totalCount: 3,
    dayOfMonth: 20,
    startDate: "2026-10-20",
    endAfterIndex: null,
  },
  {
    id: "ser_inf",
    type: "expense",
    title: "Örnek Değişken Kart",
    categoryId: "cat_kk",
    defaultAmount: 4000,
    variableAmount: true,
    recurrence: "infinite",
    totalCount: null,
    dayOfMonth: 22,
    startDate: "2026-11-22",
    endAfterIndex: null,
  },
  {
    id: "ser_stopped",
    type: "expense",
    title: "Örnek Durdurulan",
    categoryId: "cat_fatura",
    defaultAmount: 500,
    variableAmount: false,
    recurrence: "infinite",
    totalCount: null,
    dayOfMonth: 25,
    startDate: "2026-10-25",
    endAfterIndex: 2,
  },
  {
    id: "ser_inc",
    type: "income",
    title: "Örnek Gelir",
    categoryId: "cat_maas",
    defaultAmount: 20000,
    variableAmount: false,
    recurrence: "infinite",
    totalCount: null,
    dayOfMonth: 15,
    startDate: "2026-10-15",
    endAfterIndex: null,
  },
];

const SAMPLE_ENTRIES = [
  {
    id: "ent_inst_3",
    seriesId: "ser_inst",
    index: 3,
    type: "expense",
    dueDate: "2026-12-20",
    amount: 2500,
    paid: true,
    deleted: false,
  },
  {
    id: "ent_var_2",
    seriesId: "ser_inf",
    index: 2,
    type: "expense",
    dueDate: "2026-12-22",
    amount: 6200,
    paid: false,
    deleted: false,
  },
];

test("projectCycleItems 1/1, 3/3, 2/∞, değişken tutar ve endAfterIndex kurallarını uygular", () => {
  const decCycle = getCycleForDate("2026-12-24", 15);
  const items = projectCycleItems({
    series: SAMPLE_SERIES,
    entries: SAMPLE_ENTRIES,
    cycle: decCycle,
    type: "expense",
    todayStr: "2026-12-24",
  });

  // ser_stopped endAfterIndex: 2 olduğu için Aralık (index 3) döneminde çıkmamalı
  assert.equal(items.length, 3);
  const byTitle = new Map(items.map((i) => [i.title, i]));

  assert.equal(byTitle.get("Örnek Tek Seferlik").badge, "1/1");
  assert.equal(byTitle.get("Örnek Tek Seferlik").status, "overdue");

  assert.equal(byTitle.get("Örnek Taksit").badge, "3/3");
  assert.equal(byTitle.get("Örnek Taksit").status, "paid");

  assert.equal(byTitle.get("Örnek Değişken Kart").badge, "2/∞");
  assert.equal(byTitle.get("Örnek Değişken Kart").amount, 6200);
  assert.equal(byTitle.get("Örnek Değişken Kart").status, "overdue");

  // Ocak döneminde 1/1 ve 3/3 bitmiş olmalı, değişken kart 0₺ sanal açılmalı
  const janCycle = getCycleForDate("2027-01-20", 15);
  const janItems = projectCycleItems({
    series: SAMPLE_SERIES,
    entries: SAMPLE_ENTRIES,
    cycle: janCycle,
    type: "expense",
    todayStr: "2026-12-24",
  });
  assert.equal(janItems.length, 1);
  assert.equal(janItems[0].title, "Örnek Değişken Kart");
  assert.equal(janItems[0].badge, "3/∞");
  assert.equal(janItems[0].amount, 0);
  assert.equal(janItems[0].status, "upcoming");
});

test("projectCycleItems tombstone (deleted: true) kayıtlarını gizler ve soon durumunu saptar", () => {
  const decCycle = getCycleForDate("2026-12-24", 15);
  const entriesWithDelete = [
    ...SAMPLE_ENTRIES,
    {
      id: "ent_del_once",
      seriesId: "ser_once",
      index: 1,
      type: "expense",
      dueDate: "2026-12-18",
      amount: 1000,
      paid: false,
      deleted: true,
    },
  ];
  const items = projectCycleItems({
    series: SAMPLE_SERIES,
    entries: entriesWithDelete,
    cycle: decCycle,
    type: "expense",
    todayStr: "2026-12-21",
  });
  assert.equal(items.length, 2);
  const card = items.find((i) => i.title === "Örnek Değişken Kart");
  assert.equal(card.status, "soon"); // 21 Ara -> 22 Ara = 1 gün
});

test("computeCycleAnalytics ve computeTrend toplamları doğru hesaplar", () => {
  const decCycle = getCycleForDate("2026-12-24", 15);
  const analytics = computeCycleAnalytics({
    series: SAMPLE_SERIES,
    entries: SAMPLE_ENTRIES,
    categories: SAMPLE_CATEGORIES,
    cycle: decCycle,
    todayStr: "2026-12-24",
  });

  assert.equal(analytics.incomeTotal, 20000);
  assert.equal(analytics.expenseTotal, 9700); // 1000 + 2500 + 6200
  assert.equal(analytics.balance, 10300);
  assert.equal(analytics.paidExpenseTotal, 2500);
  assert.equal(analytics.unpaidExpenseTotal, 7200);
  assert.equal(analytics.paidRatio, 26); // round(2500/9700*100)
  assert.equal(analytics.paidCount, 1);
  assert.equal(analytics.totalCount, 3);
  assert.equal(analytics.categoryBreakdown[0].categoryId, "cat_kk");
  assert.equal(analytics.categoryBreakdown[0].total, 6200);

  const trend = computeTrend({
    series: SAMPLE_SERIES,
    entries: SAMPLE_ENTRIES,
    baseCycle: decCycle,
    monthsBack: 3,
    todayStr: "2026-12-24",
  });
  assert.equal(trend.length, 3);
  assert.equal(trend[0].shortLabel, "Eki");
  assert.equal(trend[1].shortLabel, "Kas");
  assert.equal(trend[2].shortLabel, "Ara");
  assert.equal(trend[2].expenseTotal, 9700);
});

test("classifyStatus today ve soon durumlarını ayrı sınıflandırır", () => {
  assert.equal(classifyStatus({ paid: true, dueDate: "2026-12-20" }, "2026-12-25"), "paid");
  assert.equal(classifyStatus({ paid: false, dueDate: "2026-12-24" }, "2026-12-25"), "overdue");
  assert.equal(classifyStatus({ paid: false, dueDate: "2026-12-25" }, "2026-12-25"), "today");
  assert.equal(classifyStatus({ paid: false, dueDate: "2026-12-27" }, "2026-12-25"), "soon");
  assert.equal(classifyStatus({ paid: false, dueDate: "2026-12-30" }, "2026-12-25"), "upcoming");
});

test("computeLifetimeSummary kalan taksit yükü ve tüm zamanlar ödenen toplamını hesaplar", () => {
  const life = computeLifetimeSummary({
    series: [
      {
        id: "ser_t",
        type: "expense",
        recurrence: "installment",
        totalCount: 4,
        defaultAmount: 1000,
        variableAmount: false,
        dayOfMonth: 15,
        startDate: "2026-11-15",
      },
    ],
    entries: [
      { id: "e1", seriesId: "ser_t", index: 1, type: "expense", dueDate: "2026-11-15", amount: 1000, paid: true, deleted: false },
      { id: "e2", seriesId: "ser_t", index: 2, type: "expense", dueDate: "2026-12-15", amount: 1000, paid: true, deleted: false },
    ],
    todayStr: "2026-12-25",
  });
  assert.equal(life.paidExpenseAllTime, 2000);
  assert.equal(life.remainingInstallmentCount, 2);
  assert.equal(life.remainingInstallmentTotal, 2000);
  assert.equal(life.activeInstallmentPlans, 1);
});
