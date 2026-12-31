import { beforeEach, expect, test, vi } from 'vitest';
import { type Timesheet, type Transport, syncWorkspace } from './erp';
import { initialState, scopeOf, type AppState } from './model';
import { discardSharedTimer, editSharedTimer, refreshSharedTimer, startSharedTimer, stopSharedTimer } from './sharedTimer';

const mock = vi.hoisted(() => ({ state: null as unknown as AppState }));
vi.mock('./store', () => ({
  store: {
    get: () => mock.state,
    update: async (change: (state: AppState) => AppState) => (mock.state = change(mock.state)),
  },
}));

const fields = { project: 'PROJ-01', activity: 'Entwicklung', task: 'TASK-01', description: 'Planung' };
let document: Timesheet | undefined;
let creates: number;
let stops: number;
let lostOrConcurrentStart: boolean;
let concurrentStop: boolean;
let loseRaces: number;
let denyDelete: boolean;

const api: Transport = async <T>(_connection: unknown, method: string, path: string, data: unknown): Promise<T> => {
  const payload = data as Record<string, unknown>;
  if (path.endsWith('get_logged_user')) return 'anna@example.test' as T;
  if (path.endsWith('client.get_list')) {
    return (document ? [{ name: document.name }] : []) as T;
  }
  if (path.endsWith('client.get') && document) return structuredClone(document) as T;
  if (path === 'api/resource/Timesheet' && method === 'POST') {
    creates++;
    expect(Object.keys(payload).filter(key => key.startsWith('custom_'))).toEqual([]);
    document = {
      name: 'TS-1', employee: 'EMP-01', owner: 'anna@example.test', docstatus: 0, modified: 'v1',
      note: payload.note as string, time_logs: (payload.time_logs as Timesheet['time_logs'])
        .map(row => ({ ...row, name: 'row-1' })),
    };
    if (lostOrConcurrentStart) throw new Error('ERPNext HTTP 409: Sperre belegt');
    return structuredClone(document) as T;
  }
  if (path.endsWith('client.save')) {
    stops++;
    if (loseRaces-- > 0) throw new Error('ERPNext HTTP 417 (TimestampMismatchError)');
    document = { ...(payload.doc as Timesheet), modified: 'v2' };
    if (concurrentStop) throw new Error('TimestampMismatchError');
    return structuredClone(document) as T;
  }
  if (method === 'DELETE') {
    if (denyDelete) throw new Error('ERPNext HTTP 403 (PermissionError)');
    document = undefined;
    return 'ok' as T;
  }
  throw new Error(`Unexpected request ${method} ${path}`);
};

function device(): AppState {
  const state = {
    ...initialState(), timezone: 'UTC',
    connection: { server: 'https://erp.example.test', clientId: 'tockery' },
    profile: { user: 'anna@example.test', employee: 'EMP-01', name: 'Anna', company: 'Example Ltd' },
  };
  return { ...state, sharedTimerScopes: [scopeOf(state)] };
}

beforeEach(() => {
  mock.state = device();
  document = undefined;
  creates = stops = 0;
  lostOrConcurrentStart = concurrentStop = denyDelete = false;
  loseRaces = 0;
});

test('one device starts and another completes the same Timesheet row', async () => {
  await startSharedTimer(fields, api);
  expect(mock.state.timer).toMatchObject({ ...fields, shared: { name: 'TS-1', row: 'row-1' } });
  await syncWorkspace(api);
  expect(mock.state.entries).toEqual([]);

  const firstDevice = mock.state;
  mock.state = device();
  await refreshSharedTimer(api);
  expect(mock.state.timer).toEqual(firstDevice.timer);
  await stopSharedTimer(api);
  expect(mock.state.timer).toBeNull();
  expect(mock.state.entries[0]).toMatchObject({ task: 'TASK-01', remote: { name: 'TS-1', row: 'row-1' } });
  expect(creates).toBe(1);
  expect(stops).toBe(1);

  mock.state = firstDevice;
  await refreshSharedTimer(api);
  expect(mock.state.timer).toBeNull();
  expect(mock.state.entries).toHaveLength(1);
});

test('adopts the confirmed server timer instead of repeating an ambiguous start', async () => {
  lostOrConcurrentStart = true;
  await startSharedTimer(fields, api);
  expect(creates).toBe(1);
  expect(mock.state.timer?.shared?.name).toBe('TS-1');
});

test('recognizes ERPNext completion after a conflicting stop response', async () => {
  await startSharedTimer(fields, api);
  concurrentStop = true;
  await stopSharedTimer(api);
  expect(stops).toBe(1);
  expect(mock.state.entries).toHaveLength(1);
  expect(mock.state.timer).toBeNull();
});

test('edits only the changed fields and keeps changes from other devices', async () => {
  await startSharedTimer(fields, api);
  document!.time_logs[0].description = 'Vom Handy';
  loseRaces = 1;
  const start = mock.state.timer!.start - 60000;
  await editSharedTimer({ activity: 'Besprechung', start }, api);
  expect(document!.time_logs[0]).toMatchObject({ activity_type: 'Besprechung', description: 'Vom Handy', task: 'TASK-01' });
  expect(mock.state.timer).toMatchObject({ activity: 'Besprechung', description: 'Vom Handy', start, shared: { row: 'row-1' } });
});

test('a stop waits for an edit that is still on the way', async () => {
  await startSharedTimer(fields, api);
  await Promise.all([editSharedTimer({ description: 'Letzte Änderung' }, api), stopSharedTimer(api)]);
  expect(mock.state.entries).toMatchObject([{ description: 'Letzte Änderung' }]);
});

test('does not reopen or discard a timer that was finished elsewhere', async () => {
  await startSharedTimer(fields, api);
  Object.assign(document!.time_logs[0], { completed: 1, to_time: '2099-01-01 00:00:00' });
  await expect(editSharedTimer({ description: 'Zu spät' }, api)).rejects.toThrow('beendet');
  await expect(discardSharedTimer(api)).rejects.toThrow('beendet');
  expect(document!.time_logs[0]).toMatchObject({ completed: 1, description: 'Planung' });
});

test('discards the timer in ERPNext and keeps it when deleting is not allowed', async () => {
  await startSharedTimer(fields, api);
  const { note } = document!;
  denyDelete = true;
  await expect(discardSharedTimer(api)).rejects.toThrow('PermissionError');
  expect(document!.note).toBe(note);
  expect(mock.state.timer).not.toBeNull();
  denyDelete = false;
  await discardSharedTimer(api);
  expect(document).toBeUndefined();
  expect(mock.state.timer).toBeNull();
});
