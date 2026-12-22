import type { CalendarEvent } from './types';
import { minutesOf } from './dates';

/** Pairs of events on the same day whose time ranges overlap. */
export function findConflicts(events: CalendarEvent[]): [CalendarEvent, CalendarEvent][] {
  const sorted = [...events].sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  const out: [CalendarEvent, CalendarEvent][] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (minutesOf(sorted[j].start) >= minutesOf(sorted[i].end)) break;
      out.push([sorted[i], sorted[j]]);
    }
  }
  return out;
}

/** Largest free block between dayStart and dayEnd (HH:MM), given events. Returns minutes. */
export function largestFreeBlock(events: CalendarEvent[], dayStart = '07:00', dayEnd = '23:00'): { minutes: number; from: string } {
  const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const busy = events
    .map((e) => [minutesOf(e.start), minutesOf(e.end)] as const)
    .sort((a, b) => a[0] - b[0]);
  let cursor = minutesOf(dayStart);
  const end = minutesOf(dayEnd);
  let best = { minutes: 0, from: dayStart };
  for (const [s, e] of busy) {
    if (s > cursor) {
      const len = Math.min(s, end) - cursor;
      if (len > best.minutes) best = { minutes: len, from: toHHMM(cursor) };
    }
    cursor = Math.max(cursor, e);
  }
  if (end > cursor && end - cursor > best.minutes) best = { minutes: end - cursor, from: toHHMM(cursor) };
  return best;
}
