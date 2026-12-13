/**
 * Time arithmetic for a business that runs on wall-clock hours in one time
 * zone (e.g. 09:00–18:00 in Asia/Bangkok) while everything is stored in UTC.
 * Kept free of Nest and Drizzle so it can be unit tested on its own.
 */

export interface BusinessHours {
  timeZone: string;
  /** Minutes from local midnight, e.g. 09:00 -> 540. */
  openMinutes: number;
  closeMinutes: number;
  slotMinutes: number;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface Window {
  startMinutes: number;
  endMinutes: number;
}

export interface WeeklyWindow extends Window {
  /** 0 = Sunday … 6 = Saturday, in the store's time zone. */
  weekday: number;
}

export interface DayAvailabilityConfig {
  storeClosed: boolean;
  resourceClosed: boolean;
  /** true: use the store's opening hours whatever `weekly` says. */
  followBusinessHours: boolean;
  weekly: WeeklyWindow[];
}

/** 0 = Sunday … 6 = Saturday for a `YYYY-MM-DD` calendar day. */
export function weekdayOf(dayKey: string): number {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function dayKeyInZone(instant: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(instant, timeZone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function isValidDayKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function nextDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

export function shiftDayKey(dayKey: string, days: number): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** Offset of `timeZone` at that instant, in milliseconds (UTC+7 -> +25200000). */
export function timeZoneOffsetMs(instantMs: number, timeZone: string): number {
  const parts = zonedParts(new Date(instantMs), timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/** 2026-12-15 + 540 in Asia/Bangkok -> 2026-12-15T02:00:00.000Z */
export function zonedTimeToUtc(
  dayKey: string,
  minutesOfDay: number,
  timeZone: string,
): Date {
  const [year, month, day] = dayKey.split('-').map(Number);
  const target = Date.UTC(
    year,
    month - 1,
    day,
    Math.floor(minutesOfDay / 60),
    minutesOfDay % 60,
  );
  // Two passes: the first offset is taken at the wrong instant when a DST
  // change sits between the guess and the real time.
  const firstGuess = target - timeZoneOffsetMs(target, timeZone);
  const offset = timeZoneOffsetMs(firstGuess, timeZone);
  return new Date(target - offset);
}

export function minutesOfDayInZone(instant: Date, timeZone: string): number {
  const { hour, minute } = zonedParts(instant, timeZone);
  return hour * 60 + minute;
}

/** Human-readable local time, e.g. "15 ธ.ค. 2569 10:00" for the customer. */
export function formatDateTimeInZone(
  instant: Date,
  timeZone: string,
  locale = 'th-TH',
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(instant);
}

/** Every start time that fits a service of that length into the opening hours. */
export function startSlots(
  dayKey: string,
  durationMinutes: number,
  hours: BusinessHours,
): Date[] {
  return startSlotsInWindows(
    dayKey,
    durationMinutes,
    [{ startMinutes: hours.openMinutes, endMinutes: hours.closeMinutes }],
    hours,
  );
}

/** Every start time that fits the service into one of the day's windows. */
export function startSlotsInWindows(
  dayKey: string,
  durationMinutes: number,
  windows: Window[],
  hours: BusinessHours,
): Date[] {
  const slots: Date[] = [];
  for (const window of windows) {
    for (
      let minutes = window.startMinutes;
      minutes + durationMinutes <= window.endMinutes;
      minutes += hours.slotMinutes
    ) {
      slots.push(zonedTimeToUtc(dayKey, minutes, hours.timeZone));
    }
  }
  return slots;
}

/** The hours a resource actually works on one day, after closures and schedules. */
export function resolveWindows(
  dayKey: string,
  hours: BusinessHours,
  config: DayAvailabilityConfig,
): Window[] {
  if (config.storeClosed || config.resourceClosed) return [];
  if (config.followBusinessHours) {
    return [
      { startMinutes: hours.openMinutes, endMinutes: hours.closeMinutes },
    ];
  }
  const weekday = weekdayOf(dayKey);
  return (
    config.weekly
      .filter((window) => window.weekday === weekday)
      // A resource never works outside the store's opening hours, even if its
      // own schedule says so.
      .map(({ startMinutes, endMinutes }) => ({
        startMinutes: Math.max(startMinutes, hours.openMinutes),
        endMinutes: Math.min(endMinutes, hours.closeMinutes),
      }))
      .filter((window) => window.startMinutes < window.endMinutes)
      .sort((a, b) => a.startMinutes - b.startMinutes)
  );
}

/** "09:00" -> 540, or null when the string is not a valid time of day. */
export function parseTimeOfDay(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatTimeOfDay(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** The slot-size chunks a booking occupies: 10:00 + 45 min @15 -> 10:00, 10:15, 10:30. */
export function slotsCovering(
  startAt: Date,
  durationMinutes: number,
  slotMinutes: number,
): Date[] {
  const slots: Date[] = [];
  for (let offset = 0; offset < durationMinutes; offset += slotMinutes) {
    slots.push(new Date(startAt.getTime() + offset * 60_000));
  }
  return slots;
}

export function isAlignedToSlot(instant: Date, hours: BusinessHours): boolean {
  if (instant.getMilliseconds() !== 0) return false;
  const parts = zonedParts(instant, hours.timeZone);
  return parts.second === 0 && parts.minute % hours.slotMinutes === 0;
}

/** Whether the booking fits one of the day's windows and starts on its slot grid. */
export function isWithinWindows(
  startAt: Date,
  durationMinutes: number,
  windows: Window[],
  hours: BusinessHours,
): boolean {
  if (startAt.getMilliseconds() !== 0) return false;
  const parts = zonedParts(startAt, hours.timeZone);
  if (parts.second !== 0) return false;
  const start = parts.hour * 60 + parts.minute;
  return windows.some(
    (window) =>
      start >= window.startMinutes &&
      start + durationMinutes <= window.endMinutes &&
      (start - window.startMinutes) % hours.slotMinutes === 0,
  );
}

export function isWithinBusinessHours(
  startAt: Date,
  durationMinutes: number,
  hours: BusinessHours,
): boolean {
  const start = minutesOfDayInZone(startAt, hours.timeZone);
  return (
    start >= hours.openMinutes && start + durationMinutes <= hours.closeMinutes
  );
}

export function isSlotFree(
  startAt: Date,
  durationMinutes: number,
  slotMinutes: number,
  takenSlotStarts: ReadonlySet<number>,
): boolean {
  return slotsCovering(startAt, durationMinutes, slotMinutes).every(
    (slot) => !takenSlotStarts.has(slot.getTime()),
  );
}
