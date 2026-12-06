const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

const weekdayInLosAngeles = (at: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short" }).format(at);

/** Whole weekdays (in Los Angeles) that have passed since `from`: Friday noon to the next Tuesday noon is 2. */
export function businessDaysSince(from: Date, now: Date): number {
  let days = 0;
  for (let at = from.getTime() + DAY_MS; at <= now.getTime(); at += DAY_MS) {
    if (WEEKDAYS.has(weekdayInLosAngeles(new Date(at)))) days += 1;
  }
  return days;
}
