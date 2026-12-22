import { beforeEach, expect, test, vi } from 'vitest';
import { saveEntry, startTimer, stopTimer } from './actions';
import { initialState, type AppState } from './model';
import { store } from './store';

const fields = { project: 'P1', activity: 'Dev', description: 'Test' };
const hour = 3600000;
const base = Math.floor(Date.now() / 1000) * 1000 - 10 * hour;
async function reset(patch: Partial<AppState> = {}) {
  const data = new Map([['tockery.workspace.v1', JSON.stringify({ ...initialState(), projects: [{ id: 'P1', name: 'Projekt', customer: '' }], activities: ['Dev'], ...patch })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } });
  await store.load();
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
