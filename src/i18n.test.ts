import { afterEach, expect, test } from 'vitest';
import { en } from './en';
import { setLanguage, t, translateError } from './i18n';

afterEach(() => setLanguage('de'));

test('fills placeholders in both languages', () => {
  expect(t('{name} löschen', { name: 'Daily' })).toBe('Daily löschen');
  setLanguage('en');
  expect(t('{name} löschen', { name: 'Daily' })).toBe('Delete Daily');
});

test('translates the known parts of an error and keeps the details', () => {
  const overlap = 'ERPNext HTTP 417 (OverlapError): Der Zeitraum überschneidet sich mit einem bestehenden Timesheet.';
  expect(translateError(overlap)).toBe(overlap);
  setLanguage('en');
  expect(translateError(overlap)).toBe('ERPNext HTTP 417 (OverlapError): The period overlaps with an existing timesheet.');
  expect(translateError('ERPNext HTTP 417 (ValidationError): Row 5: Activity Type X is disabled')).toBe('ERPNext HTTP 417 (ValidationError): Row 5: Activity Type X is disabled');
  expect(translateError('Der Mini-Tracker konnte nicht geöffnet werden: os error 5')).toBe('Could not open the mini tracker: os error 5');
  expect(translateError('Konflikt: Zeitzeile wurde in ERPNext gelöscht.')).toContain('Conflict: The time row');
});

test('keeps all placeholders in English', () => {
  const names = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
  for (const [key, text] of Object.entries(en)) expect(names(text), key).toEqual(names(key));
});

test('has an English text for every German one', () => {
  const app = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.ts', '!./en.ts', '!./i18n.ts', '!./components/ui/**'], { query: '?raw', import: 'default', eager: true });
  const native = import.meta.glob<string>('../src-tauri/src/*.rs', { query: '?raw', import: 'default', eager: true });
  const used = Object.values(app).flatMap(source => [/\bt\('([^']+)'/g, /new Error\('([^']+)'/g, /'([^'\n]*[äöüÄÖÜß][^'\n]*)'/g].flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1])));
  // Only errors reach the app. Texts of the tray and the browser page are translated in Rust.
  const errors = Object.values(native).flatMap(source => [...source.split(/#\[cfg\((?:all\()?test/)[0].matchAll(/(?:Err\(|\|_\| ?|\|\| ?|ok_or\(|unwrap_or\(|unavailable = |=> |\{)\s*"([A-ZÄÖÜ][^"]* [^"]*\.)"/g)].map(match => match[1]));
  expect(used.length).toBeGreaterThan(200);
  expect(errors.length).toBeGreaterThan(30);
  expect([...new Set([...used, ...errors])].filter(text => !(text in en))).toEqual([]);
});
