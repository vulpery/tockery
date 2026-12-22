import { entriesOf, validateEntry, type AppState, type Entry, type Fields } from './model';
import { store } from './store';

export type Times = { start: number; end: number };
const second = (ms: number) => Math.floor(ms / 1000) * 1000;
const fieldsOf = ({ project, activity, description }: Fields): Fields => ({ project, activity, description });
const recent = (s: AppState, project: string) => [project, ...s.recentProjects.filter(p => p !== project)].slice(0, 8);
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function newEntry(fields: Fields, times: Times): Entry {
  return { ...fieldsOf(fields), ...times, id: crypto.randomUUID(), scope: 'local', status: 'local' };
}
function findEditable(s: AppState, id: string): Entry {
  const entry = s.entries.find(e => e.id === id);
  if (!entry) throw new Error('Der Eintrag ist nicht mehr verfügbar.');
  return entry;
}

export function setFields(patch: Partial<Fields>) {
  return store.update(s => s.timer ? { ...s, timer: { ...s.timer, ...patch } } : { ...s, draft: { ...s.draft, ...patch } });
}
export function startTimer(fields?: Fields) {
  return store.update(s => {
    if (s.timer) throw new Error('Es läuft bereits ein Timer.');
    const next = fieldsOf(fields ?? s.draft);
    if (!s.projects.some(p => p.id === next.project) || !s.activities.includes(next.activity)) throw new Error('Bitte ein verfügbares Projekt und eine Tätigkeit auswählen.');
    return { ...s, timer: { ...next, start: second(Date.now()), scope: 'local' }, draft: next, recentProjects: recent(s, next.project) };
  });
}
export function stopTimer(override?: Fields & Times) {
  return store.update(s => {
    if (!s.timer) throw new Error('Es läuft kein Timer.');
    const times = override ?? { start: s.timer.start, end: Math.max(second(Date.now()), s.timer.start + 1000) };
    const entry = newEntry(override ?? s.timer, { start: times.start, end: times.end });
    validateEntry(entry, entriesOf(s));
    return { ...s, timer: null, entries: [...s.entries, entry], draft: { ...fieldsOf(entry), description: '' }, recentProjects: recent(s, entry.project) };
  });
}
export function discardTimer() { return store.update(s => ({ ...s, timer: null })); }

export function saveEntry(fields: Fields, times: Times, id?: string) {
  return store.update(s => {
    const previous = id ? findEditable(s, id) : undefined;
    const base = newEntry(fields, times);
    const entry: Entry = previous ? { ...base, id: previous.id, scope: previous.scope } : base;
    validateEntry(entry, entriesOf(s), id);
    if (s.timer && entry.end > s.timer.start) throw new Error('Dieser Zeitraum überschneidet sich mit dem laufenden Timer.');
    return { ...s, entries: previous ? s.entries.map(e => e.id === id ? entry : e) : [...s.entries, entry], recentProjects: recent(s, entry.project) };
  });
}
export function deleteEntry(id: string) {
  return store.update(s => {
    const entry = findEditable(s, id);
    return { ...s, entries: s.entries.filter(e => e.id !== entry.id) };
  });
}
