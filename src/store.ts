import { invoke, isTauri } from '@tauri-apps/api/core';
import { initialState, stateSchema, type AppState } from './model';

export const native = isTauri();
const KEY = 'tockery.workspace.v1';
let state: AppState = initialState();
const listeners = new Set<() => void>();
let queue: Promise<unknown> = Promise.resolve();
let initialized = false;
export const store = {
  get: () => state,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  async load() {
    const raw = native ? await invoke<unknown>('load_state') : JSON.parse(localStorage.getItem(KEY) ?? 'null');
    state = raw === null ? initialState() : stateSchema.parse(raw);
    initialized = true;
    listeners.forEach(fn => fn());
  },
  update(mutator: (previous: AppState) => AppState): Promise<AppState> {
    const task = queue.then(async () => {
      if (!initialized) throw new Error('Lokale Daten sind noch nicht geladen.');
      const next = stateSchema.parse(mutator(state));
      if (native) await invoke('save_state', { data: next });
      else localStorage.setItem(KEY, JSON.stringify(next));
      state = next;
      listeners.forEach(fn => fn());
      return next;
    });
    queue = task.catch(() => {});
    return task;
  },
};
