import { expect, test } from 'vitest';
import { dayGaps, type AppState, type Entry } from './model';

const at = (hour: number, minute = 0) => new Date(2026, 11, 22, hour, minute).getTime();
const entry = (start: number, end: number, docstatus = 0) => ({ start, end, remote: { docstatus } }) as Entry;
const gaps = (entries: Entry[], now: number, timer?: number) => dayGaps(entries, timer ? { start: timer } as AppState['timer'] : null, '2026-12-22', now);

test('finds gaps between entries and up to now or the running timer', () => {
  const entries = [entry(at(13), at(14)), entry(at(9), at(10)), entry(at(10, 3), at(12)), entry(at(12), at(13), 2)];
  expect(gaps(entries, at(16))).toEqual([{ start: at(12), end: at(13) }, { start: at(14), end: at(16) }]);
  expect(gaps(entries, at(16), at(15))).toEqual([{ start: at(12), end: at(13) }, { start: at(14), end: at(15) }]);
  expect(gaps(entries, at(16), at(14))).toEqual([{ start: at(12), end: at(13) }]);
});
test('reports no gap without entries or behind an entry that covers others', () => {
  expect(gaps([], at(16))).toEqual([]);
  expect(gaps([entry(at(9), at(15)), entry(at(10), at(11))], at(15))).toEqual([]);
});
