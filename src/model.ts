import { z } from 'zod';

const projectSchema = z.object({ id: z.string(), name: z.string(), customer: z.string().default('') });
const fieldsSchema = z.object({ project: z.string(), activity: z.string(), description: z.string() });
export const entrySchema = fieldsSchema.extend({
  id: z.string(), scope: z.string(), start: z.number().finite(), end: z.number().finite(),
  status: z.literal('local'),
});
export const stateSchema = z.object({
  version: z.literal(1),
  projects: z.array(projectSchema), activities: z.array(z.string()), entries: z.array(entrySchema),
  timer: fieldsSchema.extend({ start: z.number().finite(), scope: z.string() }).nullable(),
  draft: fieldsSchema, recentProjects: z.array(z.string()),
  theme: z.enum(['light', 'dark', 'system']),
});
export type AppState = z.infer<typeof stateSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Fields = z.infer<typeof fieldsSchema>;
export type Entry = z.infer<typeof entrySchema>;
export const localProjects: Project[] = [{ id: 'local-tockery', name: 'Tockery', customer: 'Vulpery' }, { id: 'local-intern', name: 'Internes', customer: 'Vulpery' }];
export const localActivities = ['Entwicklung', 'Konzeption', 'Besprechung', 'Organisation'];
export function initialState(): AppState {
  return { version: 1, projects: localProjects, activities: localActivities,
    entries: [], timer: null, draft: { project: '', activity: 'Entwicklung', description: '' }, recentProjects: [],
    theme: 'light' };
}
export function entriesOf(s: AppState): Entry[] { return s.entries; }
export function duration(ms: number, seconds = false): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(total / 3600)).padStart(2, '0')}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}${seconds ? `:${String(total % 60).padStart(2, '0')}` : ''}`;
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
  const [start, end] = dayBounds(key); return entries.reduce((sum, e) => sum + inRange(e, start, end), 0);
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
export function validateEntry(entry: Pick<Entry, 'project' | 'activity' | 'start' | 'end'>, entries: Entry[], exclude?: string): void {
  if (!entry.project || !entry.activity) throw new Error('Bitte Projekt und Tätigkeit auswählen.');
  if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) || entry.end <= entry.start) throw new Error('Das Ende muss nach dem Beginn liegen.');
  if (entry.end > Date.now() + 1000) throw new Error('Zeiten dürfen nicht in der Zukunft liegen.');
  if (entries.some(e => e.id !== exclude && e.start < entry.end && e.end > entry.start)) throw new Error('Dieser Zeitraum überschneidet sich mit einem vorhandenen Eintrag.');
}
export function projectColor(id: string): string {
  const colors = ['#7b66b4', '#d4855b', '#528a78', '#638eae', '#ae768f'];
  return colors[Array.from(id).reduce((sum, c) => sum + c.charCodeAt(0), 0) % colors.length];
}
