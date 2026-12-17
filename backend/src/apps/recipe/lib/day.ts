// All "day" logic (daily menu, AI quota reset) runs on one wall clock:
// RECIPES_TZ, default Europe/Kyiv. Days are stored as YYYY-MM-DD strings.

export function recipesTz(): string {
  return process.env.RECIPES_TZ || 'Europe/Kyiv';
}

export function dayString(date: Date = new Date(), tz: string = recipesTz()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function shiftDay(day: string, deltaDays: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Next local midnight in `tz`, as a Date — for "resets at" hints. */
export function nextMidnight(now: Date = new Date(), tz: string = recipesTz()): Date {
  const today = dayString(now, tz);
  const tomorrow = shiftDay(today, 1);
  // Walk forward in 15-minute steps from now until the local day flips;
  // avoids pulling in a tz library for one hint.
  let t = new Date(now.getTime());
  for (let i = 0; i < 26 * 4; i++) {
    t = new Date(t.getTime() + 15 * 60 * 1000);
    if (dayString(t, tz) === tomorrow) {
      t.setUTCSeconds(0, 0);
      return new Date(t.getTime() - (t.getUTCMinutes() % 15) * 60 * 1000);
    }
  }
  return t;
}

/** Midnight of today in the recipes timezone (Kyiv), as an instant, whatever the server's own TZ. */
export function startOfDay(now: Date = new Date(), tz: string = recipesTz()): Date {
  const day = dayString(now, tz);
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  // tz offset at that moment: wall-clock time in tz, read as if it were UTC, minus the instant
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, Number(p.value)]),
  );
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return new Date(guess - (wall - guess));
}
