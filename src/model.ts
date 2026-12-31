import { t } from './i18n';
import { z } from 'zod';

const connectionSchema = z.union([
  z.object({ server: z.string(), clientId: z.string() }),
  z.object({ server: z.string(), apiKey: z.string() }),
]);
const profileSchema = z.object({ user: z.string(), employee: z.string(), name: z.string(), company: z.string() });
const projectSchema = z.object({ id: z.string(), name: z.string(), customer: z.string().default('') });
const fieldsSchema = z.object({ project: z.string(), activity: z.string(), description: z.string(), task: z.string().optional() });
const remoteSchema = z.object({ name: z.string(), row: z.string(), modified: z.string(), docstatus: z.number(), owner: z.string(), workflow: z.string().optional(), base: z.string().optional(),
  /** A draft that waits for someone else in the approval workflow. */
  locked: z.boolean().optional() });
export const entrySchema = fieldsSchema.extend({
  id: z.string(), scope: z.string(), start: z.number().finite(), end: z.number().finite(),
  status: z.enum(['local', 'pending', 'synced', 'uncertain', 'conflict', 'deleting']),
  remote: remoteSchema.optional(), error: z.string().optional(),
  /** Leaving its current timesheet for the matching monthly one. */
  moving: z.boolean().optional(),
});
export const stateSchema = z.object({
  version: z.literal(1), browserClients: z.record(z.string(), z.string()).default({}), connection: connectionSchema.nullable(), profile: profileSchema.nullable(),
  projects: z.array(projectSchema), activities: z.array(z.string()), entries: z.array(entrySchema),
  timer: fieldsSchema.extend({
    start: z.number().finite(), scope: z.string(),
    shared: z.object({ name: z.string(), row: z.string() }).optional(),
  }).nullable(),
  sharedTimerScopes: z.array(z.string()).default([]),
  /** Workflow state of newly created timesheets per scope. */
  workflowStart: z.record(z.string(), z.string()).default({}),
  draft: fieldsSchema, recentProjects: z.array(z.string()),
  favoriteProjects: z.record(z.string(), z.array(z.string())).default({}),
  theme: z.enum(['light', 'dark', 'system']), language: z.enum(['system', 'de', 'en']).default('system'), timezone: z.string(), lastSync: z.number().nullable(),
  onboarded: z.boolean().default(false),
  /** Global shortcut that toggles the timer, desktop only. */
  shortcut: z.string().nullable().default(null),
  /** Global shortcut that shows or hides the window, desktop only. */
  windowShortcut: z.string().nullable().default(null),
  /** Mini tracker window, desktop only. */
  mini: z.object({ open: z.boolean(), position: z.tuple([z.number(), z.number()]).optional() }).default({ open: false }),
});
export type AppState = z.infer<typeof stateSchema>;
export type RunningTimer = NonNullable<AppState['timer']>;
export function sharedTimerEnabled(s: AppState): boolean {
  return !!s.connection && !!s.profile && s.sharedTimerScopes.includes(scopeOf(s));
}
export type Connection = z.infer<typeof connectionSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Fields = z.infer<typeof fieldsSchema>;
export type Entry = z.infer<typeof entrySchema>;
export const localProjects = (): Project[] => [{ id: 'local-tockery', name: 'Tockery', customer: '' }, { id: 'local-intern', name: t('Internes'), customer: '' }];
export const localActivities = () => ['Entwicklung', 'Konzeption', 'Besprechung', 'Organisation'].map(name => t(name));
export function initialState(): AppState {
  return { version: 1, browserClients: {}, connection: null, profile: null, projects: localProjects(), activities: localActivities(),
    entries: [], timer: null, sharedTimerScopes: [], workflowStart: {}, draft: { project: '', activity: localActivities()[0], description: '' }, recentProjects: [], favoriteProjects: {},
    theme: 'light', language: 'system', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin', lastSync: null, onboarded: false, shortcut: null, windowShortcut: null, mini: { open: false } };
}
export function scopeOf(s: AppState): string { return s.connection && s.profile ? `${s.connection.server}|${s.profile.user}` : 'local'; }
export function entriesOf(s: AppState): Entry[] { return s.entries.filter(e => e.scope === scopeOf(s) && e.status !== 'deleting'); }
export function duration(ms: number, seconds = false): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(total / 3600)).padStart(2, '0')}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}${seconds ? `:${String(total % 60).padStart(2, '0')}` : ''}`;
}
/** Accepts H:MM, H:MM:SS, decimal hours (1,5) and whole minutes (90). */
export function parseDuration(text: string): number {
  const value = text.trim();
  const time = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  const ms = time ? (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) * 1000
    : /^\d+$/.test(value) ? Number(value) * 60000
    : /^\d*[.,]\d+$/.test(value) ? Math.round(Number(value.replace(',', '.')) * 3600) * 1000 : 0;
  if (!ms) throw new Error('Bitte eine Dauer wie 1:30, 1,5 (Stunden) oder 90 (Minuten) angeben.');
  return ms;
}
export function dayKey(date: number | Date): string {
  const d = new Date(date); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dayBounds(key: string): [number, number] {
  const start = new Date(`${key}T00:00:00`); const end = new Date(start); end.setDate(end.getDate() + 1);
  return [start.getTime(), end.getTime()];
}
export function inRange(entry: Pick<Entry, 'start' | 'end'>, start: number, end: number): number {
  return Math.max(0, Math.min(entry.end, end) - Math.max(entry.start, start));
}
export function totalFor(entries: Entry[], key: string): number {
  const [start, end] = dayBounds(key); return entries.reduce((sum, e) => sum + (e.remote?.docstatus === 2 ? 0 : inRange(e, start, end)), 0);
}
/** Earlier activities that can be started again, latest first and without duplicates. */
export function recentTasks(s: AppState, query = '', limit = 5): Fields[] {
  const needle = query.trim().toLowerCase();
  const found = new Map<string, Fields>();
  for (const { project, activity, description, task } of entriesOf(s).sort((a, b) => b.start - a.start)) {
    if (found.size === limit) break;
    const known = s.projects.find(p => p.id === project);
    if (!known || !s.activities.includes(activity) || !description.trim()) continue;
    if (!`${description} ${known.name} ${known.customer}`.toLowerCase().includes(needle)) continue;
    const key = JSON.stringify([project, activity, description, task]);
    if (!found.has(key)) found.set(key, { project, activity, description, task });
  }
  return [...found.values()];
}
const MIN_GAP = 5 * 60000;
/** Untracked time between the first entry of a day and now, or the start of the running timer. */
export function dayGaps(entries: Entry[], timer: AppState['timer'], day: string, now: number): { start: number; end: number }[] {
  const [from, to] = dayBounds(day);
  const limit = Math.min(now, timer?.start ?? now, to);
  const busy = entries.filter(e => e.remote?.docstatus !== 2 && e.start < limit && inRange(e, from, to) > 0).sort((a, b) => a.start - b.start);
  const gaps: { start: number; end: number }[] = [];
  let free = busy[0]?.start ?? limit;
  for (const { start, end } of [...busy, { start: limit, end: limit }]) {
    if (start - free >= MIN_GAP) gaps.push({ start: free, end: Math.floor(start / 1000) * 1000 });
    free = Math.max(free, end);
  }
  return gaps;
}
export function weekDays(anchor: string): string[] {
  const day = new Date(`${anchor}T12:00:00`); day.setDate(day.getDate() - (day.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(day); d.setDate(day.getDate() + i); return dayKey(d); });
}
export function shiftDay(key: string, delta: number): string {
  const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + delta); return dayKey(d);
}
export function dateInput(ms: number): string {
  const d = new Date(ms); return `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}
/** Entries under one second are rounded up, so quick timer changes may end slightly in the future. */
export const CLOCK_TOLERANCE = 5000;
/** Accepts 9, 930, 9:30 and 9.30 and returns HH:MM, or null if it is not a time. */
export function parseClock(text: string): string | null {
  const match = /^(\d{1,2})(?:[:., ]?(\d{2}))?$/.exec(text.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2] ?? 0) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2] ?? '00'}`;
}
export function shiftClock(clock: string, minutes: number): string {
  const [h, m] = clock.split(':').map(Number);
  const total = (h * 60 + m + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
export function validateEntry(entry: Pick<Entry, 'project' | 'activity' | 'start' | 'end'>): void {
  if (!entry.project || !entry.activity) throw new Error('Bitte Projekt und Tätigkeit auswählen.');
  if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) || entry.end <= entry.start) throw new Error('Das Ende muss nach dem Beginn liegen.');
}
/** Entries that share time with the given period. ERPNext decides whether that is allowed. */
export function overlapping(entries: Entry[], { start, end }: Pick<Entry, 'start' | 'end'>, exclude?: string): Entry[] {
  return entries.filter(e => e.id !== exclude && e.status !== 'deleting' && e.remote?.docstatus !== 2 && e.start < end && e.end > start).sort((a, b) => a.start - b.start);
}
export function editable(e: Entry, user?: string): boolean {
  return !['uncertain', 'conflict', 'deleting'].includes(e.status) && (!e.remote || (e.remote.docstatus === 0 && !e.remote.locked && e.remote.owner === user));
}
export function toServerTime(ms: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(ms);
  const get = (type: string) => parts.find(p => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}
export function fromServerTime(text: string, timezone: string): number {
  const normalized = text.replace('T', ' ').slice(0, 19).padEnd(19, ':00');
  const wall = Date.parse(normalized.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(wall)) throw new Error('Ungültiger ERPNext-Zeitstempel.');
  let guess = wall;
  for (let i = 0; i < 4; i++) guess += wall - Date.parse(toServerTime(guess, timezone).replace(' ', 'T') + 'Z');
  if (toServerTime(guess, timezone) !== normalized) throw new Error('ERPNext-Zeit liegt in einer Zeitumstellungslücke.');
  // Frappe uses naive local timestamps, so fall-back DST hours are ambiguous.
  if ([guess - 3600000, guess + 3600000].some(t => toServerTime(t, timezone) === normalized)) throw new Error('Mehrdeutige ERPNext-Zeit bei der Zeitumstellung. Bitte in ERPNext prüfen.');
  return guess;
}
export function projectColor(id: string): string {
  const colors = ['#7b66b4', '#d4855b', '#528a78', '#638eae', '#ae768f'];
  return colors[Array.from(id).reduce((sum, c) => sum + c.charCodeAt(0), 0) % colors.length];
}
