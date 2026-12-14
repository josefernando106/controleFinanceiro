/** Parses a "YYYY-MM-DD" (or ISO datetime) string as local calendar date
 * components, avoiding the UTC-midnight-vs-local-timezone shift that
 * `new Date("YYYY-MM-DD")` introduces (it can roll the 1st of a month back
 * to the last day of the previous month in negative UTC offsets). */
export function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Formats a "YYYY-MM-DD" (or ISO datetime) string as pt-BR (DD/MM/AAAA). */
export function formatDateBR(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString("pt-BR");
}

/** Today's date as "YYYY-MM-DD" in the local timezone. `new Date().toISOString()`
 * would use UTC and return tomorrow after 21h in Brazil (UTC-3). */
export function todayLocalISO(): string {
  const d = new Date();
  return `${d.getFullYear().toString().padStart(4, "0")}-${(d.getMonth() + 1)
    .toString()
    .padStart(2, "0")}-${d.getDate().toString().padStart(2, "0")}`;
}

/** Adds `days` days to a "YYYY-MM-DD" date (calendar arithmetic, no timezone shift). */
export function addDaysISO(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

/** Adds `months` calendar months to a "YYYY-MM-DD" date, clamping to the
 * target month's last day instead of rolling over (e.g. Jan 31 + 1 month
 * lands on Feb 28/29, not Mar 3). */
export function addMonthsClamped(dateStr: string, months: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const targetMonthFirst = new Date(year, month - 1 + months, 1);
  const lastDayOfTargetMonth = new Date(
    targetMonthFirst.getFullYear(),
    targetMonthFirst.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  const resultYear = targetMonthFirst.getFullYear();
  const resultMonth = targetMonthFirst.getMonth() + 1;
  return `${resultYear.toString().padStart(4, "0")}-${resultMonth.toString().padStart(2, "0")}-${clampedDay
    .toString()
    .padStart(2, "0")}`;
}
