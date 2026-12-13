import { describe, expect, it } from 'vitest';
import {
  dayKeyInZone,
  formatTimeOfDay,
  isAlignedToSlot,
  isSlotFree,
  isValidDayKey,
  isWithinBusinessHours,
  isWithinWindows,
  nextDayKey,
  parseTimeOfDay,
  resolveWindows,
  shiftDayKey,
  slotsCovering,
  startSlots,
  startSlotsInWindows,
  weekdayOf,
  zonedTimeToUtc,
  type BusinessHours,
  type DayAvailabilityConfig,
} from './availability.js';

const hours: BusinessHours = {
  timeZone: 'Asia/Bangkok',
  openMinutes: 9 * 60,
  closeMinutes: 18 * 60,
  slotMinutes: 15,
};

describe('time zone helpers', () => {
  it('turns a wall-clock time in Bangkok into UTC', () => {
    expect(
      zonedTimeToUtc('2026-12-15', 9 * 60, 'Asia/Bangkok').toISOString(),
    ).toBe('2026-12-15T02:00:00.000Z');
    expect(
      zonedTimeToUtc('2026-12-15', 18 * 60, 'Asia/Bangkok').toISOString(),
    ).toBe('2026-12-15T11:00:00.000Z');
  });

  it('reports the local day of a UTC instant', () => {
    // 2026-12-15T20:00Z is already the 16th in Bangkok.
    expect(
      dayKeyInZone(new Date('2026-12-15T20:00:00.000Z'), 'Asia/Bangkok'),
    ).toBe('2026-12-16');
  });

  it('rolls over months and validates calendar dates', () => {
    expect(nextDayKey('2026-12-31')).toBe('2027-01-01');
    expect(shiftDayKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(isValidDayKey('2026-12-15')).toBe(true);
    expect(isValidDayKey('2026-02-30')).toBe(false);
    expect(isValidDayKey('15-12-2026')).toBe(false);
  });

  it('round-trips times of day', () => {
    expect(parseTimeOfDay('09:00')).toBe(540);
    expect(parseTimeOfDay('23:59')).toBe(1439);
    expect(parseTimeOfDay('24:00')).toBeNull();
    expect(parseTimeOfDay('9:00')).toBeNull();
    expect(formatTimeOfDay(540)).toBe('09:00');
    expect(formatTimeOfDay(1439)).toBe('23:59');
  });
});

describe('per-resource schedules', () => {
  const thursday = '2026-12-17';
  const friday = '2026-12-18';

  const follow: DayAvailabilityConfig = {
    storeClosed: false,
    resourceClosed: false,
    followBusinessHours: true,
    weekly: [],
  };

  it('knows the weekday of a calendar day', () => {
    expect(weekdayOf(thursday)).toBe(4);
    expect(weekdayOf(friday)).toBe(5);
  });

  it('uses the store hours when the resource follows them', () => {
    expect(
      resolveWindows(thursday, hours, {
        ...follow,
        weekly: [{ weekday: 4, startMinutes: 10 * 60, endMinutes: 12 * 60 }],
      }),
    ).toEqual([{ startMinutes: 9 * 60, endMinutes: 18 * 60 }]);
  });

  it('keeps only the resource window for that weekday, clipped to the store', () => {
    const config: DayAvailabilityConfig = {
      ...follow,
      followBusinessHours: false,
      weekly: [
        // The shop closes at 18:00, so 17:00–20:00 becomes 17:00–18:00.
        { weekday: 4, startMinutes: 17 * 60, endMinutes: 20 * 60 },
        { weekday: 4, startMinutes: 8 * 60, endMinutes: 10 * 60 },
        { weekday: 5, startMinutes: 9 * 60, endMinutes: 12 * 60 },
      ],
    };
    expect(resolveWindows(thursday, hours, config)).toEqual([
      { startMinutes: 9 * 60, endMinutes: 10 * 60 },
      { startMinutes: 17 * 60, endMinutes: 18 * 60 },
    ]);
    // Friday has its own single window, and a day not listed is closed.
    expect(resolveWindows(friday, hours, config)).toEqual([
      { startMinutes: 9 * 60, endMinutes: 12 * 60 },
    ]);
    expect(resolveWindows('2026-12-19', hours, config)).toEqual([]);
  });

  it('closes the day for a store closure or a staff day off', () => {
    expect(
      resolveWindows(thursday, hours, { ...follow, storeClosed: true }),
    ).toEqual([]);
    expect(
      resolveWindows(thursday, hours, { ...follow, resourceClosed: true }),
    ).toEqual([]);
  });

  it('only offers starts that fit inside a window', () => {
    const slots = startSlotsInWindows(
      thursday,
      45,
      [{ startMinutes: 10 * 60, endMinutes: 12 * 60 }],
      hours,
    );
    expect(slots.map((slot) => slot.toISOString())).toEqual([
      '2026-12-17T03:00:00.000Z',
      '2026-12-17T03:15:00.000Z',
      '2026-12-17T03:30:00.000Z',
      '2026-12-17T03:45:00.000Z',
      '2026-12-17T04:00:00.000Z',
      '2026-12-17T04:15:00.000Z',
    ]);
  });

  it('accepts a booking only inside a window, on its slot grid', () => {
    const windows = [
      { startMinutes: 10 * 60, endMinutes: 12 * 60 },
      { startMinutes: 15 * 60, endMinutes: 18 * 60 },
    ];
    const at = (minutes: number) =>
      zonedTimeToUtc(thursday, minutes, hours.timeZone);

    expect(isWithinWindows(at(10 * 60), 45, windows, hours)).toBe(true);
    expect(isWithinWindows(at(11 * 60 + 30), 45, windows, hours)).toBe(false);
    // A gap between two windows is not bookable.
    expect(isWithinWindows(at(14 * 60), 30, windows, hours)).toBe(false);
    // Inside a window but off the slot grid.
    expect(isWithinWindows(at(10 * 60 + 5), 30, windows, hours)).toBe(false);
    // The second window opens at 15:00: 15:00 counts, 15:15 starts late.
    expect(isWithinWindows(at(15 * 60), 30, windows, hours)).toBe(true);
  });
});

describe('slot grid', () => {
  it('offers every start that fits the opening hours', () => {
    const thirtyMinuteStarts = startSlots('2026-12-15', 30, hours);
    expect(thirtyMinuteStarts).toHaveLength(35);
    expect(thirtyMinuteStarts[0].toISOString()).toBe(
      '2026-12-15T02:00:00.000Z',
    );
    // The last start leaves exactly 30 minutes before closing (18:00).
    expect(thirtyMinuteStarts.at(-1)?.toISOString()).toBe(
      '2026-12-15T10:30:00.000Z',
    );

    expect(startSlots('2026-12-15', 45, hours)).toHaveLength(34);
  });

  it('splits a booking into slot-size chunks', () => {
    const start = zonedTimeToUtc('2026-12-15', 10 * 60, hours.timeZone);
    expect(
      slotsCovering(start, 45, 15).map((slot) => slot.toISOString()),
    ).toEqual([
      '2026-12-15T03:00:00.000Z',
      '2026-12-15T03:15:00.000Z',
      '2026-12-15T03:30:00.000Z',
    ]);
  });

  it('accepts only slot-aligned instants in local time', () => {
    expect(
      isAlignedToSlot(
        zonedTimeToUtc('2026-12-15', 10 * 60 + 15, hours.timeZone),
        hours,
      ),
    ).toBe(true);
    expect(
      isAlignedToSlot(
        zonedTimeToUtc('2026-12-15', 10 * 60 + 7, hours.timeZone),
        hours,
      ),
    ).toBe(false);
    // 03:00Z is 10:00 in Bangkok, but the UTC minute is also 0; a non-multiple
    // of the slot must still be rejected: 10:10 local.
    expect(isAlignedToSlot(new Date('2026-12-15T03:10:00.000Z'), hours)).toBe(
      false,
    );
  });

  it('keeps bookings inside the opening hours', () => {
    const lastFullSlot = zonedTimeToUtc(
      '2026-12-15',
      17 * 60 + 30,
      hours.timeZone,
    );
    expect(isWithinBusinessHours(lastFullSlot, 30, hours)).toBe(true);
    expect(isWithinBusinessHours(lastFullSlot, 45, hours)).toBe(false);
    expect(
      isWithinBusinessHours(
        zonedTimeToUtc('2026-12-15', 8 * 60 + 45, hours.timeZone),
        30,
        hours,
      ),
    ).toBe(false);
  });

  it('treats a start as taken when any of its chunks is taken', () => {
    const start = zonedTimeToUtc('2026-12-15', 10 * 60, hours.timeZone);
    const taken = new Set([
      zonedTimeToUtc('2026-12-15', 10 * 60 + 15, hours.timeZone).getTime(),
    ]);
    expect(isSlotFree(start, 30, 15, taken)).toBe(false);
    expect(isSlotFree(start, 15, 15, taken)).toBe(true);
    expect(
      isSlotFree(
        zonedTimeToUtc('2026-12-15', 11 * 60, hours.timeZone),
        45,
        15,
        taken,
      ),
    ).toBe(true);
  });
});
