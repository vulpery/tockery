import { expect, test } from 'vitest';
import { miniState } from './mini';
import { initialState, type AppState } from './model';

const state = (patch: object) => ({ ...initialState(), projects: [{ id: 'P1', name: 'Webseite', customer: '' }], ...patch }) as AppState;

test('shows the running timer, the next activity or a hint', () => {
  const fields = { project: 'P1', activity: 'Dev', description: 'Suche' };
  expect(miniState(state({ timer: { ...fields, start: 5, scope: 'local' } }))).toMatchObject({ title: 'Suche', detail: 'Webseite · Dev', start: 5 });
  expect(miniState(state({ draft: { ...fields, description: '' } }))).toMatchObject({ title: 'Webseite', detail: 'Dev', start: null });
  expect(miniState(state({}))).toMatchObject({ title: 'Kein Timer läuft', detail: 'Projekt in Tockery wählen', color: null });
});
