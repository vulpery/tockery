import { beforeEach, expect, test, vi } from 'vitest';
import { saveEntry } from './actions';
import { syncWorkspace, type Transport } from './erp';
import { editable, initialState, scopeOf, type AppState } from './model';
import { store } from './store';
import { groupActions, monthProjects, sheetGroups, shiftMonth, submitBlocker, submitGroup } from './timesheets';

const hour = 3600000, dec = Date.parse('2026-12-01T10:00:00Z');
const fields = { project: 'P1', activity: 'Dev', description: 'Test' };
const account: AppState = { ...initialState(), timezone: 'UTC', connection: { server: 'https://erp.test', apiKey: 'k' },
  profile: { user: 'u', employee: 'E1', name: 'U', company: 'C' }, projects: ['P1', 'P2'].map(id => ({ id, name: id, customer: '' })), activities: ['Dev'] };
/** Actions of the employee per workflow state. */
const workflow: Record<string, string[]> = { Offen: ['Zur Freigabe'], Wartet: [], Abgelehnt: ['Erneut senden'] };

let docs: Map<string, any>, version: number, withWorkflow: boolean, failSubmit: 'before' | 'after' | undefined, submits: number;
const api = (async (_c: unknown, method: string, path: string, payload: any) => {
  if (path.endsWith('get_logged_user')) return 'u';
  if (path.endsWith('get_list')) return [...docs.values()].filter(d => payload.filters.every((f: any[]) =>
    f[1] === 'like' ? (d[f[0]] ?? '').includes(f[2].replace(/%/g, '')) : f[1] === '=' ? d[f[0]] === f[2] : true)).map(d => ({ name: d.name, note: d.note }));
  if (path.endsWith('client.get')) return structuredClone(docs.get(payload.name));
  if (path.endsWith('get_transitions')) return workflow[docs.get(payload.doc.name).workflow_state].map(action => ({ action }));
  if (path.endsWith('client.submit') || path.endsWith('apply_workflow')) {
    submits++;
    if (failSubmit === 'before') throw 'ERPNext HTTP 417 (ValidationError): abgelehnt';
    const doc = docs.get(payload.doc.name);
    if (path.endsWith('client.submit')) doc.docstatus = 1; else doc.workflow_state = 'Wartet';
    doc.modified = String(++version);
    if (failSubmit === 'after') throw 'ERPNext ist nicht erreichbar.';
    return doc;
  }
  if (method === 'DELETE') { docs.delete(path.split('/').pop()!); return 'ok'; }
  const source = structuredClone(path.endsWith('client.save') ? payload.doc : payload);
  const name = source.name ?? `TS-${++version}`;
  const doc = { docstatus: 0, owner: 'u', ...(withWorkflow && { workflow_state: 'Offen' }), ...source, name, modified: String(++version) };
  doc.time_logs.forEach((r: any, i: number) => { r.name ??= `r${version}-${i}`; });
  docs.set(name, doc);
  return structuredClone(doc);
}) as Transport;

const month = '2026-12';
const groups = () => sheetGroups(store.get(), month, 'P1');
const add = (start: number, patch = {}) => saveEntry({ ...fields, ...patch }, { start, end: start + hour });
const submit = async (key = groups()[0].key) => submitGroup(month, 'P1', key, (await groupActions(groups()[0], api))[0], api);

beforeEach(async () => {
  docs = new Map(); version = submits = 0; withWorkflow = false; failSubmit = undefined;
  const data = new Map([['tockery.workspace.v1', JSON.stringify(account)]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } });
  await store.load();
});

test('shifts months across years', () => {
  expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12']);
});
test('submits the month and protects its entries', async () => {
  await add(dec); await add(dec + hour); await add(dec + 2 * hour, { project: 'P2' });
  await syncWorkspace(api);
  expect(monthProjects(store.get(), month)).toEqual([{ id: 'P1', total: 2 * hour }, { id: 'P2', total: hour }]);
  await submit();
  expect([...docs.values()].map(d => d.docstatus)).toEqual([1, 0]);
  expect(groups()).toMatchObject([{ docstatus: 1, total: 2 * hour }]);
  expect(store.get().entries.filter(e => e.project === 'P1').some(e => editable(e, 'u'))).toBe(false);
  await add(dec + 4 * hour); await syncWorkspace(api);
  expect(groups()).toMatchObject([{ docstatus: 0, total: hour }, { docstatus: 1, total: 2 * hour }]);
});
test('waits for unsynced entries and the running timer', async () => {
  await add(dec); await syncWorkspace(api);
  const { key } = groups()[0];
  await add(dec + hour);
  await expect(submit(key)).rejects.toThrow('abgeglichen');
  await syncWorkspace(api);
  const timer = { ...fields, start: dec + 5 * hour, scope: scopeOf(account) };
  expect(submitBlocker({ ...store.get(), timer }, month, 'P1')).toContain('Timer');
  expect(submitBlocker({ ...store.get(), timer: { ...timer, project: 'P2' } }, month, 'P1')).toBeNull();
  expect(submits).toBe(0);
});
test('never submits rows the user has not seen', async () => {
  await add(dec); await syncWorkspace(api);
  docs.values().next().value.time_logs.push({ name: 'x', project: 'P1', activity_type: 'Dev', from_time: '2026-12-02 10:00:00', to_time: '2026-12-02 11:00:00' });
  await expect(submit()).rejects.toThrow('geändert');
  expect(submits).toBe(0);
});
test('reports a rejection but recognizes a submit whose response was lost', async () => {
  await add(dec); await syncWorkspace(api);
  failSubmit = 'before';
  await expect(submit()).rejects.toContain('ValidationError');
  expect(groups()).toMatchObject([{ docstatus: 0 }]);
  failSubmit = 'after';
  await submit();
  expect(groups()).toMatchObject([{ docstatus: 1 }]);
});
test('leaves timesheets with other projects to ERPNext', async () => {
  await add(dec); await syncWorkspace(api);
  docs.values().next().value.time_logs.push({ name: 'x', project: 'P2', activity_type: 'Dev', from_time: '2026-12-02 10:00:00', to_time: '2026-12-02 11:00:00' });
  await syncWorkspace(api);
  expect(groups()).toMatchObject([{ mixed: true, total: hour }]);
  expect(await groupActions(groups()[0], api)).toEqual([]);
});
test('follows the workflow and closes a draft that waits for approval', async () => {
  withWorkflow = true;
  await add(dec); await syncWorkspace(api);
  expect(await groupActions(groups()[0], api)).toEqual(['Zur Freigabe']);
  await submit();
  expect(groups()).toMatchObject([{ docstatus: 0, workflow: 'Wartet', locked: true }]);
  expect(editable(store.get().entries[0], 'u')).toBe(false);
  await add(dec + hour); await add(dec + 2 * hour); await syncWorkspace(api);
  expect([...docs.values()].map(d => [d.workflow_state, d.time_logs.length])).toEqual([['Wartet', 1], ['Offen', 2]]);

  [...docs.values()][0].workflow_state = 'Abgelehnt';
  await syncWorkspace(api);
  expect(store.get().entries.every(e => editable(e, 'u'))).toBe(true);
});
test('a workflow without actions for the employee does not split the month', async () => {
  withWorkflow = true;
  workflow.Offen = [];
  try {
    await add(dec); await syncWorkspace(api);
    await add(dec + hour); await syncWorkspace(api);
    expect(docs.size).toBe(1);
    expect(store.get().entries.every(e => editable(e, 'u'))).toBe(true);
  } finally { workflow.Offen = ['Zur Freigabe']; }
});
