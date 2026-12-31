import { beforeEach, expect, test, vi } from 'vitest';
import { deleteEntry, saveEntry } from './actions';
import { syncWorkspace, type Transport } from './erp';
import { initialState, scopeOf, type AppState } from './model';
import { refreshSharedTimer, startSharedTimer, stopSharedTimer } from './sharedTimer';
import { store } from './store';

const hour = 3600000;
const nov = Date.parse('2026-11-30T23:30:00Z'), dec = Date.parse('2026-12-01T10:00:00Z');
const fields = { project: 'P1', activity: 'Dev', description: 'Test' };
const account: AppState = { ...initialState(), timezone: 'UTC', connection: { server: 'https://erp.test', apiKey: 'k' },
  profile: { user: 'u', employee: 'E1', name: 'U', company: 'C' }, projects: ['P1', 'P2'].map(id => ({ id, name: id, customer: '' })), activities: ['Dev'] };
const P1 = 'TockeryMonth:2026-12|P1', P2 = 'TockeryMonth:2026-12|P2';

async function device(state: AppState = account) {
  const data = new Map([['tockery.workspace.v1', JSON.stringify(state)]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } });
  await store.load();
}
let docs: Map<string, any>;
let calls: string[];
let version: number;
/** Runs once before the next matching write; may throw to simulate a failure. */
let before: ((method: string, path: string) => void) | undefined;
let loseResponse: boolean;

function write(source: any) {
  const old = docs.get(source.name);
  if (old && old.modified !== source.modified) throw 'ERPNext HTTP 417 (TimestampMismatchError): geändert';
  if (JSON.stringify(source).includes('"custom_')) throw new Error('Custom field used');
  if (!source.time_logs.length) throw 'ERPNext HTTP 417 (MandatoryError): leer';
  for (const row of source.time_logs) for (const other of docs.values()) {
    if (other.name !== source.name && other.docstatus < 2 && other.time_logs.some((r: any) => r.to_time && row.to_time && r.from_time < row.to_time && r.to_time > row.from_time)) throw 'ERPNext HTTP 417 (OverlapError): Überschneidung';
  }
  version++;
  const name = source.name ?? `TS-${version}`;
  const doc = { docstatus: 0, owner: 'u', ...structuredClone(source), name, modified: String(version) };
  doc.time_logs.forEach((r: any, i: number) => { r.name ??= `r${version}-${i}`; });
  const from = doc.time_logs.map((r: any) => r.from_time.slice(0, 10)).sort(), to = doc.time_logs.map((r: any) => (r.to_time ?? r.from_time).slice(0, 10)).sort();
  Object.assign(doc, { start_date: from[0], end_date: to.at(-1), total_hours: doc.time_logs.some((r: any) => r.to_time) ? 1 : 0, creation: old?.creation ?? String(version).padStart(4, '0') });
  docs.set(name, doc);
  return doc;
}
const api = (async (_c: unknown, method: string, path: string, payload: any) => {
  if (path.endsWith('get_logged_user')) return 'u';
  if (path.endsWith('get_list')) {
    return [...docs.values()].filter(d => payload.filters.every((f: any[]) => {
      if (f[1] === '=') return d[f[0]] === f[2];
      if (f[1] === '<') return d[f[0]] < f[2];
      if (f[1] === '<=') return d[f[0]] <= f[2];
      if (f[1] === '>=') return d[f[0]] >= f[2];
      if (f[1] === 'like') return (d[f[0]] ?? '').includes(f[2].replace(/%/g, ''));
      throw new Error(`Unknown filter ${f}`);
    })).map(d => ({ name: d.name, note: d.note }));
  }
  if (path.endsWith('client.get')) {
    if (!docs.has(payload.name)) throw 'ERPNext HTTP 404 (DoesNotExistError): weg';
    return structuredClone(docs.get(payload.name));
  }
  calls.push(`${method} ${path}`);
  const hook = before; before = undefined; hook?.(method, path);
  if (method === 'DELETE') {
    const name = path.split('/').pop()!;
    if (!docs.delete(name)) throw 'ERPNext HTTP 404 (DoesNotExistError): weg';
    return 'ok';
  }
  const doc = write(path.endsWith('client.save') ? payload.doc : payload);
  if (loseResponse) { loseResponse = false; throw 'ERPNext ist nicht erreichbar.'; }
  return structuredClone(doc);
}) as Transport;

const sheets = () => [...docs.values()];
const entries = () => store.get().entries;
const add = (start: number, patch = {}) => saveEntry({ ...fields, ...patch }, { start, end: start + hour });
const otherRow = (n: number) => ({ name: `x${n}`, project: 'P1', activity_type: 'Dev', description: 'Anderes Gerät', from_time: `2026-12-02 0${n}:00:00`, to_time: `2026-12-02 0${n}:30:00` });
function otherDeviceAdds(n: number) {
  const doc = sheets()[0];
  write({ ...doc, time_logs: [...doc.time_logs, otherRow(n)] });
}
beforeEach(async () => { docs = new Map(); calls = []; version = 0; before = undefined; loseResponse = false; await device(); });

test('collects entries per project and month of the start', async () => {
  await add(nov); await add(dec); await add(dec + hour); await add(dec + 2 * hour, { project: 'P2' });
  await syncWorkspace(api);
  expect(sheets().map(d => [d.note, d.time_logs.length])).toEqual([['TockeryMonth:2026-11|P1', 1], [P1, 2], [P2, 1]]);
  expect(entries()).toHaveLength(4);
  expect(entries().every(e => e.status === 'synced')).toBe(true);
});
test('repeats appending when another device saved in between', async () => {
  await add(dec); await syncWorkspace(api);
  await add(dec + hour);
  before = () => otherDeviceAdds(1);
  await syncWorkspace(api);
  expect(sheets()[0].time_logs).toHaveLength(3);
  expect(entries().map(e => e.status)).toEqual(['synced', 'synced', 'synced']);
});
test('devices settle on one draft after creating two at the same time', async () => {
  await add(dec);
  before = () => write({ employee: 'E1', note: P1, time_logs: [otherRow(1)] });
  await syncWorkspace(api);
  expect(sheets()).toHaveLength(2);
  await add(dec + hour); await add(dec + 2 * hour); await syncWorkspace(api);
  expect(sheets().map(d => d.time_logs.length)).toEqual([3, 1]);
  expect(entries().every(e => e.status === 'synced')).toBe(true);
});
test('finds the draft when the note was edited in ERPNext', async () => {
  await add(dec); await syncWorkspace(api);
  sheets()[0].note = `<div class="ql-editor"><p>${P1}</p><p>Hinweis</p></div>`;
  await add(dec + hour); await syncWorkspace(api);
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0].time_logs).toHaveLength(2);
});
test('a lost append response is recovered by its row', async () => {
  await add(dec); await syncWorkspace(api);
  await add(dec + hour);
  loseResponse = true;
  await syncWorkspace(api);
  expect(entries().map(e => e.status).sort()).toEqual(['synced', 'uncertain']);
  await syncWorkspace(api);
  expect(sheets()[0].time_logs).toHaveLength(2);
  expect(entries().map(e => e.status)).toEqual(['synced', 'synced']);
});
test('equal entries keep their own rows, also after a lost response', async () => {
  await add(dec); await syncWorkspace(api);
  await add(dec); await syncWorkspace(api);
  expect(sheets()[0].time_logs).toHaveLength(2);
  await add(dec); await add(dec);
  loseResponse = true;
  await syncWorkspace(api);
  expect(entries()).toHaveLength(4);
  await syncWorkspace(api);
  expect(sheets()[0].time_logs).toHaveLength(4);
  expect(entries().map(e => e.status)).toEqual(['synced', 'synced', 'synced', 'synced']);
  expect(new Set(entries().map(e => e.remote!.row)).size).toBe(4);
});
test('an equal entry that ERPNext rejects stays next to the uploaded one', async () => {
  await add(dec); await syncWorkspace(api);
  await add(dec);
  before = () => { throw 'ERPNext HTTP 417 (OverlapError): Überschneidung'; };
  await syncWorkspace(api);
  expect(entries().map(e => e.status).sort()).toEqual(['pending', 'synced']);
});
test('edits its row despite foreign changes but detects changes to the same row', async () => {
  await add(dec); await syncWorkspace(api);
  const { id } = entries()[0];
  otherDeviceAdds(1);
  await saveEntry({ ...fields, description: 'Neu' }, { start: dec, end: dec + hour }, id);
  await syncWorkspace(api);
  expect(sheets()[0].time_logs.map((r: any) => r.description)).toEqual(['Neu', 'Anderes Gerät']);
  const doc = structuredClone(sheets()[0]);
  doc.time_logs[0].description = 'In ERPNext';
  write(doc);
  await saveEntry({ ...fields, description: 'Lokal' }, { start: dec, end: dec + hour }, id);
  await syncWorkspace(api);
  expect(entries().find(e => e.id === id)).toMatchObject({ status: 'conflict', description: 'Lokal' });
});
test('moves an entry when its project changes', async () => {
  await add(dec); await add(dec + hour); await syncWorkspace(api);
  const { id } = entries()[0];
  await saveEntry({ ...fields, project: 'P2' }, { start: dec, end: dec + hour }, id);
  await syncWorkspace(api);
  expect(sheets().map(d => [d.note, d.time_logs.length])).toEqual([[P1, 1], [P2, 1]]);
  expect(entries()).toHaveLength(2);
  expect(entries().find(e => e.id === id)).toMatchObject({ project: 'P2', status: 'synced' });
});
test.each([['client.save', 'before'], ['Timesheet', 'before'], ['client.save', 'after']])('a move interrupted %s %s loses and duplicates nothing', async (path, when) => {
  await add(dec); await add(dec + hour); await syncWorkspace(api);
  const { id } = entries()[0];
  await saveEntry({ ...fields, project: 'P2' }, { start: dec, end: dec + hour }, id);
  if (when === 'after') loseResponse = true;
  else {
    const fail = (_m: string, p: string) => { if (p.endsWith(path)) throw 'ERPNext HTTP 417 (ValidationError): Fehler'; before = fail; };
    before = fail;
  }
  await syncWorkspace(api);
  expect(entries().find(e => e.id === id)).toMatchObject({ project: 'P2', status: 'pending' });
  await syncWorkspace(api);
  expect(sheets().map(d => d.time_logs.length)).toEqual([1, 1]);
  expect(entries().map(e => e.status)).toEqual(['synced', 'synced']);
});
test('deletes only its own row and the timesheet with the last one', async () => {
  await add(dec); await add(dec + hour); await syncWorkspace(api);
  await deleteEntry(entries()[0].id); await syncWorkspace(api);
  expect(sheets()[0].time_logs).toHaveLength(1);
  await deleteEntry(entries()[0].id); await syncWorkspace(api);
  expect(sheets()).toHaveLength(0);
  expect(entries()).toHaveLength(0);
});
test('keeps a row another device adds while the last own row is deleted', async () => {
  await add(dec); await syncWorkspace(api);
  await deleteEntry(entries()[0].id);
  before = () => otherDeviceAdds(1);
  await syncWorkspace(api);
  expect(sheets()[0].time_logs).toMatchObject([{ name: 'x1' }]);
  expect(entries()).toMatchObject([{ description: 'Anderes Gerät' }]);
});
test('late entries go to a supplement after submission', async () => {
  await add(dec); await syncWorkspace(api);
  sheets()[0].docstatus = 1;
  await add(dec + hour); await add(dec + 2 * hour); await syncWorkspace(api);
  expect(sheets().map(d => [d.note, d.time_logs.length])).toEqual([[P1, 1], [P1, 2]]);
});
test('existing single timesheets stay where they are', async () => {
  write({ employee: 'E1', note: 'Tockery:old', time_logs: [{ project: 'P1', activity_type: 'Dev', from_time: '2026-12-01 10:00:00', to_time: '2026-12-01 11:00:00' }] });
  await syncWorkspace(api);
  await saveEntry({ ...fields, project: 'P2' }, { start: dec, end: dec + hour }, entries()[0].id);
  await syncWorkspace(api);
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0].time_logs[0].project).toBe('P2');
});
test('project names with special characters keep their own timesheet', async () => {
  await add(dec, { project: 'A' }); await add(dec + hour, { project: 'A & <B>|%' }); await add(dec + 2 * hour, { project: 'A & <B>|%' });
  await syncWorkspace(api);
  expect(sheets().map(d => d.time_logs.length)).toEqual([1, 2]);
});

async function finishTimerOnTwoDevices() {
  const shared = { ...account, sharedTimerScopes: [scopeOf(account)] };
  await device(shared);
  await startSharedTimer(fields, api);
  const running = structuredClone(store.get());
  sheets()[0].time_logs[0].from_time = '2026-12-01 10:00:00';
  await stopSharedTimer(api);
  const first = structuredClone(store.get());
  await device(running);
  await stopSharedTimer(api);
  const second = structuredClone(store.get());
  return [first, second];
}
test('a finished shared timer moves once, even when two devices noticed', async () => {
  for (const state of await finishTimerOnTwoDevices()) {
    await device(state);
    await syncWorkspace(api);
    expect(entries()).toMatchObject([{ status: 'synced' }]);
  }
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0].note).toBe(P1);
  expect(sheets()[0].time_logs).toHaveLength(1);
});
test('a timer stays in its own timesheet without delete permission', async () => {
  const [first] = await finishTimerOnTwoDevices();
  await device(first);
  before = () => { throw 'ERPNext HTTP 403 (PermissionError): verboten'; };
  await syncWorkspace(api);
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0].note).toContain('TockeryTimer:');
  expect(entries()).toMatchObject([{ status: 'synced' }]);
});

const timerDoc = (from: number) => ({ employee: 'E1', note: 'TockeryTimer:other', time_logs: [{ project: 'P2', activity_type: 'Dev', from_time: new Date(from).toISOString().replace('T', ' ').slice(0, 19), completed: 0 }] });
test('simultaneous starts keep only the earlier timer on both devices', async () => {
  const shared = { ...account, sharedTimerScopes: [scopeOf(account)] };
  await device(shared);
  before = () => write(timerDoc(Date.now() - 1000));
  await startSharedTimer(fields, api);
  expect(sheets()).toHaveLength(1);
  expect(store.get().timer).toMatchObject({ project: 'P2' });
  await device(shared);
  await refreshSharedTimer(api);
  expect(store.get().timer).toMatchObject({ project: 'P2' });
});
test('a device whose timer was discarded switches to the winner', async () => {
  await device({ ...account, sharedTimerScopes: [scopeOf(account)] });
  await startSharedTimer(fields, api);
  write(timerDoc(Date.now() - 1000));
  await refreshSharedTimer(api);
  expect(sheets()).toHaveLength(1);
  expect(store.get().timer).toMatchObject({ project: 'P2' });
});
test('never discards timers that started far apart', async () => {
  await device({ ...account, sharedTimerScopes: [scopeOf(account)] });
  write(timerDoc(Date.now() - 2 * hour)); write(timerDoc(Date.now() - hour));
  await expect(refreshSharedTimer(api)).rejects.toThrow('Mehrere laufende Timer');
  expect(sheets()).toHaveLength(2);
});
test('a timer stopped while being discarded is kept', async () => {
  await device({ ...account, sharedTimerScopes: [scopeOf(account)] });
  write(timerDoc(Date.now() - 2000)); write(timerDoc(Date.now() - 1000));
  before = () => { const loser = structuredClone(sheets()[1]); Object.assign(loser.time_logs[0], { to_time: '2099-01-01 00:00:00', completed: 1 }); write(loser); };
  await refreshSharedTimer(api);
  expect(sheets()).toHaveLength(2);
  expect(sheets()[1].time_logs[0].completed).toBe(1);
});
