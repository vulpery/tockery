import { beforeEach, expect, test, vi } from 'vitest';
import { type Timesheet, type Transport, syncWorkspace } from './erp';
import { initialState, scopeOf, type AppState } from './model';
import { refreshSharedTimer, startSharedTimer, stopSharedTimer } from './sharedTimer';

const mock = vi.hoisted(() => ({ state: null as unknown as AppState }));
vi.mock('./store', () => ({
  store: {
    get: () => mock.state,
    update: async (change: (state: AppState) => AppState) => (mock.state = change(mock.state)),
  },
}));

const fields = { project: 'PROJ-01', activity: 'Entwicklung', task: 'TASK-01', description: 'Planung' };
const lock = 'custom_tockery_running_user';
let document: Timesheet | undefined;
let creates: number;
let stops: number;
let lostOrConcurrentStart: boolean;
let concurrentStop: boolean;

const api: Transport = async <T>(_connection: unknown, method: string, path: string, data: unknown): Promise<T> => {
  const payload = data as Record<string, unknown>;
  if (path.endsWith('get_logged_user')) return 'anna@example.test' as T;
  if (path.endsWith('client.get_list')) {
    const filters = payload.filters as unknown[][];
    if (filters.some(f => f[0] === lock) && !document?.[lock]) return [] as T;
    return (document ? [{ name: document.name }] : []) as T;
  }
  if (path.endsWith('client.get') && document) return structuredClone(document) as T;
  if (path === 'api/resource/Timesheet' && method === 'POST') {
    creates++;
    expect(payload[lock]).toBe('anna@example.test');
    document = {
      name: 'TS-1', employee: 'EMP-01', owner: 'anna@example.test', docstatus: 0, modified: 'v1',
      note: payload.note as string, [lock]: payload[lock], time_logs: (payload.time_logs as Timesheet['time_logs'])
        .map(row => ({ ...row, name: 'row-1' })),
    };
    if (lostOrConcurrentStart) throw new Error('ERPNext HTTP 409: Sperre belegt');
    return structuredClone(document) as T;
  }
  if (path.endsWith('client.save')) {
    stops++;
    document = { ...(payload.doc as Timesheet), modified: 'v2' };
    if (concurrentStop) throw new Error('TimestampMismatchError');
    return structuredClone(document) as T;
  }
  throw new Error(`Unexpected request ${method} ${path}`);
};

function device(): AppState {
  const state = {
    ...initialState(), timezone: 'UTC',
    connection: { server: 'https://erp.example.test', clientId: 'tockery' },
    profile: { user: 'anna@example.test', employee: 'EMP-01', name: 'Anna', company: 'Vulpery' },
  };
  return { ...state, sharedTimerScopes: [scopeOf(state)] };
}

beforeEach(() => {
  mock.state = device();
  document = undefined;
  creates = stops = 0;
  lostOrConcurrentStart = concurrentStop = false;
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
