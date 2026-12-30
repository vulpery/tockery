import { beforeEach, expect, test, vi } from 'vitest';
import { deleteEntry, retryEntry, saveEntry, setFields, setTimerDuration, skipOnboarding, startTimer, stopTimer } from './actions';
import { monthNote, syncWorkspace, type Transport } from './erp';
import { initialState, parseDuration, type AppState } from './model';
import { store } from './store';

const fields = { project: 'P1', activity: 'Dev', description: 'Test' };
const hour = 3600000;
const base = Math.floor(Date.now() / 1000) * 1000 - 10 * hour;
const connected: Partial<AppState> = { timezone: 'UTC', connection: { server: 'https://erp.test', apiKey: 'k' }, profile: { user: 'u', employee: 'E1', name: 'U', company: 'C' } };

async function reset(patch: Partial<AppState> = {}) {
  const data = new Map([['tockery.workspace.v1', JSON.stringify({ ...initialState(), projects: [{ id: 'P1', name: 'Projekt', customer: '' }], activities: ['Dev'], ...patch })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } });
  await store.load();
}
/** Minimal in-memory ERPNext. */
function server() {
  const docs = new Map<string, any>();
  const calls: string[] = [];
  let loseResponse = false;
  const api = (async (_c: unknown, method: string, path: string, payload: any) => {
    calls.push(`${method} ${path}`);
    if (path.endsWith('get_logged_user')) return 'u';
    if (path.endsWith('get_list')) {
      const note = payload.filters.find((f: string[]) => f[0] === 'note')?.[2].replace(/%/g, '');
      return [...docs.values()].filter(d => !note || d.note.includes(note)).map(d => ({ name: d.name, note: d.note }));
    }
    if (path.endsWith('client.get')) {
      if (!docs.has(payload.name)) throw 'ERPNext HTTP 404 (DoesNotExistError): weg';
      return structuredClone(docs.get(payload.name));
    }
    if (method === 'DELETE') { docs.delete(decodeURIComponent(path.split('/').pop()!)); return 'ok'; }
    const source = path.endsWith('client.save') ? payload.doc : payload;
    const name = source.name ?? `TS-${docs.size + 1}`;
    const doc = { docstatus: 0, owner: 'u', ...source, name, modified: String(calls.length), time_logs: source.time_logs.map((r: any, i: number) => ({ name: `r${i}`, ...r })) };
    docs.set(name, doc);
    if (loseResponse) { loseResponse = false; throw 'ERPNext ist nicht erreichbar.'; }
    return structuredClone(doc);
  }) as Transport;
  return { api, docs, calls, loseNext: () => { loseResponse = true; } };
}
beforeEach(() => reset());

test('timer survives a reload and becomes an entry', async () => {
  await startTimer(fields);
  await store.load();
  expect(store.get().timer?.project).toBe('P1');
  await stopTimer();
  expect(store.get().timer).toBeNull();
  expect(store.get().entries).toMatchObject([{ ...fields, status: 'local' }]);
});
test('rejects a missing project and overlaps', async () => {
  await expect(startTimer({ ...fields, project: '' })).rejects.toThrow('Projekt');
  await saveEntry(fields, { start: base, end: base + hour });
  await expect(saveEntry(fields, { start: base + 1000, end: base + 2 * hour })).rejects.toThrow('überschneidet');
  expect(store.get().entries).toHaveLength(1);
});
test('manual entries may not overlap the running timer', async () => {
  await reset({ timer: { ...fields, start: base, scope: 'local' } });
  await expect(saveEntry(fields, { start: base, end: base + hour })).rejects.toThrow('laufenden Timer');
});
test('parses durations', () => {
  expect(['1:30', '1:30:15', '1,5', '90'].map(parseDuration)).toEqual([5400000, 5415000, 5400000, 5400000]);
  for (const text of ['', '0', '1:75', 'abc', '-5']) expect(() => parseDuration(text)).toThrow('Dauer');
});
test('changing the running duration moves the start without overlapping entries', async () => {
  await saveEntry(fields, { start: base, end: base + hour });
  await startTimer(fields);
  await setTimerDuration(2 * hour);
  expect(Math.abs(Date.now() - 2 * hour - store.get().timer!.start)).toBeLessThan(2000);
  await expect(setTimerDuration(9.5 * hour)).rejects.toThrow('überschneidet');
});
test('creates, updates and deletes in ERPNext', async () => {
  await reset(connected);
  const erp = server();
  await saveEntry(fields, { start: base, end: base + hour });
  const { id } = store.get().entries[0];
  await syncWorkspace(erp.api);
  expect(store.get().entries).toMatchObject([{ id, status: 'synced', start: base, end: base + hour }]);
  expect([...erp.docs.values()][0].note).toBe(monthNote({ project: 'P1', start: base }, 'UTC'));
  await saveEntry({ ...fields, description: 'Neu' }, { start: base, end: base + hour }, id);
  await syncWorkspace(erp.api);
  expect([...erp.docs.values()][0].time_logs[0].description).toBe('Neu');
  await deleteEntry(id);
  await syncWorkspace(erp.api);
  expect(erp.docs.size).toBe(0);
  expect(store.get().entries).toHaveLength(0);
});
test('a lost response never creates a duplicate', async () => {
  await reset(connected);
  const erp = server();
  await saveEntry(fields, { start: base, end: base + hour });
  erp.loseNext();
  await syncWorkspace(erp.api);
  expect(store.get().entries).toMatchObject([{ status: 'uncertain' }]);
  await retryEntry(store.get().entries[0].id);
  await syncWorkspace(erp.api);
  expect(erp.calls.filter(c => c === 'POST api/resource/Timesheet')).toHaveLength(1);
  expect(store.get().entries).toMatchObject([{ status: 'synced' }]);
});
test('a timesheet deleted in ERPNext does not block sync', async () => {
  await reset(connected);
  const erp = server();
  await saveEntry(fields, { start: base, end: base + hour });
  await syncWorkspace(erp.api);
  erp.docs.clear();
  await syncWorkspace(erp.api);
  expect(store.get().entries).toHaveLength(0);
  expect(store.get().lastSync).not.toBeNull();
});

test('switching projects clears the task, even with a running timer', async () => {
  await startTimer({ ...fields, task: 'TASK-1' });
  await store.load();
  expect(store.get().timer?.task).toBe('TASK-1');
  await setFields({ project: 'P1' });
  expect(store.get().timer?.task).toBe('TASK-1');
  await setFields({ project: 'P2' });
  expect(store.get().timer?.task).toBeUndefined();
});

test('skipping the welcome screen persists', async () => {
  await reset();
  expect(store.get().onboarded).toBe(false);
  await skipOnboarding();
  await store.load();
  expect(store.get().onboarded).toBe(true);
});

test('switches from the running timer to another activity without a gap or overlap', async () => {
  await reset({ projects: [{ id: 'P1', name: 'Eins', customer: '' }, { id: 'P2', name: 'Zwei', customer: '' }] });
  await startTimer(fields);
  await stopTimer(undefined, { ...fields, project: 'P2', description: 'Weiter' });
  const { entries, timer, recentProjects } = store.get();
  expect(entries).toMatchObject([fields]);
  expect(timer).toMatchObject({ project: 'P2', description: 'Weiter', start: entries[0].end });
  expect(recentProjects).toEqual(['P2', 'P1']);
});
test('keeps the running timer when the switch is not possible', async () => {
  await saveEntry(fields, { start: base, end: base + hour });
  await store.update(s => ({ ...s, timer: { ...fields, start: base, scope: 'local' } }));
  await expect(stopTimer(undefined, fields)).rejects.toThrow('überschneidet');
  await expect(stopTimer(undefined, { ...fields, project: 'weg' })).rejects.toThrow('verfügbares Projekt');
  expect(store.get().timer?.start).toBe(base);
  expect(store.get().entries).toHaveLength(1);
});
test('stopping and starting within one second does not overlap', async () => {
  await startTimer(fields);
  await stopTimer();
  await startTimer(fields);
  await stopTimer(undefined, fields);
  await stopTimer();
  expect(store.get().entries).toHaveLength(3);
});
test('taking over an earlier activity keeps its task', async () => {
  await setFields({ project: 'P2', activity: 'Dev', description: 'Alt', task: 'TASK-2' });
  expect(store.get().draft.task).toBe('TASK-2');
});
