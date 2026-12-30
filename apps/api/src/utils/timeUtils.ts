/**
 * Formats a Date into YYYY-MM-DD in the specified IANA timezone.
 */
export function formatDateInTimezone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Formats a Date into HH:MM (24-hour) in the specified IANA timezone.
 */
export function formatTimeInTimezone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

/**
 * Computes UTC SQLite datetime bounds [startIso, endIso) corresponding to a local calendar date YYYY-MM-DD in a given timezone.
 * Uses binary/hour scan over +-26h around noon UTC to handle DST transitions accurately without external tz libraries.
 */
export function getUtcBoundsForLocalDate(
  localDate: string,
  timeZone: string
): { startUtcSqlite: string; endUtcSqlite: string } {
  const [y, m, d] = localDate.split('-').map(Number);
  const approxCenter = Date.UTC(y, m - 1, d, 12, 0, 0);

  const toSqliteUtc = (ms: number): string =>
    new Date(ms).toISOString().replace('T', ' ').slice(0, 19);

  // Find exact minute boundary where formatDateInTimezone === localDate
  let startMs = approxCenter - 24 * 3600 * 1000;
  while (startMs < approxCenter + 24 * 3600 * 1000) {
    if (formatDateInTimezone(new Date(startMs), timeZone) === localDate) {
      break;
    }
    startMs += 60 * 1000;
  }

  let endMs = startMs;
  while (endMs < startMs + 28 * 3600 * 1000) {
    if (formatDateInTimezone(new Date(endMs), timeZone) !== localDate) {
      break;
    }
    endMs += 60 * 1000;
  }

  return {
    startUtcSqlite: toSqliteUtc(startMs),
    endUtcSqlite: toSqliteUtc(endMs),
  };
}

export function addDaysToLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getIsoWeekday(localDate: string): number {
  const [y, m, d] = localDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day; // 1=Mon .. 7=Sun
}

export function getIsoWeekKey(mondayLocalDate: string): string {
  const [y, m, d] = mondayLocalDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const weekNo =
    1 +
    Math.round(
      ((date.getTime() - firstThursday.getTime()) / 86_400_000 -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7
    );
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Returns the last COMPLETED period range (Monday-Sunday for WEEKLY, 1st-last for MONTHLY, yesterday for DAILY).
 * Never returns an incomplete future or in-progress period.
 */
export function getCompletedPeriodBounds(
  reportType: 'DAILY' | 'WEEKLY' | 'MONTHLY',
  now: Date,
  timeZone: string
): {
  periodKey: string;
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
} {
  const today = formatDateInTimezone(now, timeZone);

  if (reportType === 'DAILY') {
    const yesterday = addDaysToLocalDate(today, -1);
    const dayBefore = addDaysToLocalDate(yesterday, -1);
    return {
      periodKey: yesterday,
      startDate: yesterday,
      endDate: yesterday,
      prevStartDate: dayBefore,
      prevEndDate: dayBefore,
    };
  }

  if (reportType === 'WEEKLY') {
    const weekday = getIsoWeekday(today); // 1=Mon..7=Sun
    const thisMonday = addDaysToLocalDate(today, -(weekday - 1));
    const lastMonday = addDaysToLocalDate(thisMonday, -7);
    const lastSunday = addDaysToLocalDate(thisMonday, -1);
    const prevMonday = addDaysToLocalDate(lastMonday, -7);
    const prevSunday = addDaysToLocalDate(lastMonday, -1);
    return {
      periodKey: getIsoWeekKey(lastMonday),
      startDate: lastMonday,
      endDate: lastSunday,
      prevStartDate: prevMonday,
      prevEndDate: prevSunday,
    };
  }

  // MONTHLY: last completed calendar month
  const [y, m] = today.split('-').map(Number);
  const firstOfLastMonth = new Date(Date.UTC(y, m - 2, 1));
  const lastOfLastMonth = new Date(Date.UTC(y, m - 1, 0));
  const firstOfPrevMonth = new Date(Date.UTC(y, m - 3, 1));
  const lastOfPrevMonth = new Date(Date.UTC(y, m - 2, 0));

  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;

  return {
    periodKey: `${firstOfLastMonth.getUTCFullYear()}-${String(firstOfLastMonth.getUTCMonth() + 1).padStart(2, '0')}`,
    startDate: fmt(firstOfLastMonth),
    endDate: fmt(lastOfLastMonth),
    prevStartDate: fmt(firstOfPrevMonth),
    prevEndDate: fmt(lastOfPrevMonth),
  };
}
