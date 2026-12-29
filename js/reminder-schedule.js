import { addDays } from "./cycle.js";
import { projectCycleItems } from "./engine.js";

export const REMINDER_HORIZON_DAYS = 366;
// Worker'ın sendDue sorgusuyla aynı, iki uç da dahil.
const RETRY_WINDOW = 15 * 60_000;
const HOURS = [10, 22];

function turkishDate(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Sadece UTC milisaniye listesi gönderilir. Başlık, tutar, kategori ve kayıt kimliği cihazda kalır.
export function buildReminderSchedule({ series = [], entries = [], now = new Date() } = {}) {
  const today = turkishDate(now);
  const end = addDays(today, REMINDER_HORIZON_DAYS);
  const items = projectCycleItems({
    series, entries, cycle: { startDate: today, endDate: end }, type: "expense", todayStr: today,
  });
  const earliest = now.getTime() - RETRY_WINDOW;
  const slots = new Set();
  for (const item of items) {
    if (item.paid || item.type !== "expense") continue;
    for (const date of [addDays(item.dueDate, -1), item.dueDate]) {
      for (const hour of HOURS) {
        // Türkiye UTC+03:00. Telefonun bölgesinden bağımsız planlanır.
        const at = Date.parse(`${date}T${String(hour).padStart(2,"0")}:00:00+03:00`);
        if (Number.isFinite(at) && at >= earliest) slots.add(at);
      }
    }
  }
  return [...slots].sort((a,b) => a-b);
}
