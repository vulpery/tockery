import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, scopeOf, type AppState, type Entry } from './model';
import { listProjectTasks, syncWorkspace, type Timesheet, type Transport } from './erp';

const mock = vi.hoisted(() => ({ state: null as unknown as AppState }));
vi.mock('./store', () => ({
  store: {
    get: () => mock.state,
    update: async (change: (state: AppState) => AppState) => (mock.state = change(mock.state)),
  },
}));

describe('ERPNext sync', () => {
  let entry: Entry;
  let doc: Timesheet | undefined;
  let creates: number;
  let updates: number;
  let loseResponse: boolean;
  let rejectCreate: boolean;
  const api: Transport = async <T>(_connection: unknown, method: string, path: string, data: unknown): Promise<T> => {
    const payload = data as Record<string, unknown>;
    if (path.endsWith('get_logged_user')) return 'anna@example.test' as T;
    if (path.endsWith('get_list') && payload.doctype === 'Task') {
      expect(payload.filters).toContainEqual(['project', '=', 'PRJ-01']);
      return [{ name: 'TASK-1', subject: 'Angebot erstellen' }] as T;
    }
    if (path.endsWith('get_list')) return (doc ? [{ name: doc.name, note: doc.note }] : []) as T;
    if (path.endsWith('client.get') && doc) return structuredClone(doc) as T;
    if (path === 'api/resource/Timesheet' && method === 'POST') {
      creates++;
      if (rejectCreate) throw new Error('ERPNext HTTP 417 (OverlapError): Überschneidung');
      expect(payload.note).toBe('TockeryMonth:2026-12|PRJ-01');
      const rows = payload.time_logs as Timesheet['time_logs'];
      expect(rows[0]).not.toHaveProperty('is_billable');
      expect(rows[0]).not.toHaveProperty('billing_rate');
      doc = { name: 'TS-1', employee: 'EMP-01', owner: 'anna@example.test', modified: 'v1', docstatus: 0,
        note: payload.note as string, time_logs: [{ ...rows[0], name: 'row-1' }] };
      if (loseResponse) throw new Error('Verbindung abgebrochen');
      return structuredClone(doc) as T;
    }
    if (path.endsWith('client.save')) {
      updates++;
      doc = { ...(payload.doc as Timesheet), modified: 'v2' };
      return structuredClone(doc) as T;
    }
    throw new Error(`Unexpected request ${method} ${path}`);
  };
  beforeEach(() => {
    mock.state = { ...initialState(), timezone: 'Europe/Berlin',
      connection: { server: 'https://erp.example.test', apiKey: 'key' },
      profile: { user: 'anna@example.test', employee: 'EMP-01', name: 'Anna', company: 'Example Ltd' } };
    entry = { id: 'test-id', scope: scopeOf(mock.state), project: 'PRJ-01', activity: 'Entwicklung',
      description: 'Erster Eintrag', start: Date.parse('2026-12-01T10:00:00Z'), end: Date.parse('2026-12-01T11:00:00Z'), status: 'pending' };
    mock.state.entries = [entry];
    doc = undefined;
    creates = updates = 0;
    loseResponse = false;
    rejectCreate = false;
  });
  it('lists tasks for the chosen project and syncs selecting and removing a task', async () => {
    const tasks = await listProjectTasks(mock.state.connection!, entry.project, api);
    expect(tasks).toEqual([{ name: 'TASK-1', subject: 'Angebot erstellen' }]);
    mock.state.entries[0] = { ...entry, task: tasks[0].name };
    await syncWorkspace(api);
    expect(doc?.time_logs[0].task).toBe('TASK-1');
    expect(mock.state.entries[0]).toMatchObject({ task: 'TASK-1', status: 'synced' });

    mock.state.entries[0] = { ...mock.state.entries[0], task: undefined, status: 'pending' };
    await syncWorkspace(api);
    expect(doc?.time_logs[0].task).toBeNull();
    expect(mock.state.entries[0].task).toBeUndefined();
  });

  it('recovers a lost POST response without duplicating entries', async () => {
    loseResponse = true;
    await syncWorkspace(api);
    await syncWorkspace(api);
    expect(creates).toBe(1);
    expect(mock.state.entries).toHaveLength(1);
    expect(mock.state.entries[0]).toMatchObject({ id: entry.id, status: 'synced', start: entry.start, remote: { name: 'TS-1' } });
  });
  it('does not reinsert when the outcome is uncertain and no server document is visible', async () => {
    mock.state.entries[0].status = 'uncertain';
    await syncWorkspace(api);
    expect(creates).toBe(0);
    expect(mock.state.entries[0].error).toContain('kein Timesheet gefunden');
  });
  it('allows correction after an explicit ERPNext validation rejection', async () => {
    rejectCreate = true;
    await syncWorkspace(api);
    expect(mock.state.entries[0]).toMatchObject({ status: 'pending', error: expect.stringContaining('OverlapError') });
  });
  it('preserves local edits and avoids overwriting a changed ERPNext draft', async () => {
    await syncWorkspace(api);
    doc!.modified = 'v2';
    doc!.time_logs[0].description = 'In ERPNext geändert';
    mock.state.entries[0] = { ...mock.state.entries[0], status: 'pending', description: 'Lokale Änderung' };
    await syncWorkspace(api);
    expect(updates).toBe(0);
    expect(mock.state.entries[0]).toMatchObject({ status: 'conflict', description: 'Lokale Änderung' });
  });
});
