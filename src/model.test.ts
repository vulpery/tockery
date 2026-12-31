import { expect, test } from 'vitest';
import { dayGaps, initialState, parseClock, recentTasks, shiftClock, type AppState, type Entry } from './model';

const at = (hour: number, minute = 0) => new Date(2026, 11, 22, hour, minute).getTime();
const entry = (start: number, end: number, docstatus = 0) => ({ start, end, remote: { docstatus } }) as Entry;
const gaps = (entries: Entry[], now: number, timer?: number) => dayGaps(entries, timer ? { start: timer } as AppState['timer'] : null, '2026-12-22', now);

test('finds gaps between entries and up to now or the running timer', () => {
  const entries = [entry(at(13), at(14)), entry(at(9), at(10)), entry(at(10, 3), at(12)), entry(at(12), at(13), 2)];
  expect(gaps(entries, at(16))).toEqual([{ start: at(12), end: at(13) }, { start: at(14), end: at(16) }]);
  expect(gaps(entries, at(16), at(15))).toEqual([{ start: at(12), end: at(13) }, { start: at(14), end: at(15) }]);
  expect(gaps(entries, at(16), at(14))).toEqual([{ start: at(12), end: at(13) }]);
});
test('reports no gap in the future', () => {
  expect(gaps([entry(at(9), at(10)), entry(at(18), at(19))], at(12))).toEqual([{ start: at(10), end: at(12) }]);
  expect(gaps([entry(at(18), at(19))], at(12))).toEqual([]);
});
test('reports no gap without entries or behind an entry that covers others', () => {
  expect(gaps([], at(16))).toEqual([]);
  expect(gaps([entry(at(9), at(15)), entry(at(10), at(11))], at(15))).toEqual([]);
});

test('offers earlier activities once, latest first and only while they are available', () => {
  const task = (start: number, description: string, project = 'P1', extra = {}) => ({ scope: 'local', project, activity: 'Dev', description, start, end: start + 1, status: 'local', ...extra });
  const state = { ...initialState(), projects: [{ id: 'P1', name: 'Webseite', customer: 'Kunde' }], activities: ['Dev'], entries: [task(1, 'Suche'), task(2, 'Daily'), task(3, 'Suche'), task(4, 'Alt', 'P9'), task(5, '')] } as AppState;
  expect(recentTasks(state).map(t => t.description)).toEqual(['Suche', 'Daily']);
  expect(recentTasks(state, 'dai').map(t => t.description)).toEqual(['Daily']);
  expect(recentTasks(state, 'kunde', 1)).toHaveLength(1);
});

test('reads times leniently and steps across midnight', () => {
  expect(['9', '930', '9:30', '13.45', '0005', ' 23 '].map(parseClock)).toEqual(['09:00', '09:30', '09:30', '13:45', '00:05', '23:00']);
  expect(['', '24', '9:75', '9:5', 'abc', '12345'].map(parseClock)).toEqual([null, null, null, null, null, null]);
  expect([shiftClock('23:58', 5), shiftClock('00:00', -5)]).toEqual(['00:03', '23:55']);
});
