import { expect, test } from 'vitest';
import { initialState, projectColor, type AppState } from './model';
import { timerNotice } from './timerNotification';

const start = new Date(2026, 11, 24, 9, 5).getTime();
const state = (timer: Partial<NonNullable<AppState['timer']>> | null): AppState => ({
  ...initialState(),
  projects: [{ id: 'P1', name: 'Website', customer: '' }],
  timer: timer && { project: 'P1', activity: 'Entwicklung', description: '', scope: 'local', start, ...timer },
});

test('has no notice without a running timer', () => {
  expect(timerNotice(state(null))).toBeNull();
});

test('shows the description first and the project with activity and task below', () => {
  expect(timerNotice(state({ description: 'Login bauen', task: 'TASK-1' }), start + 60000)).toEqual({
    title: 'Login bauen', text: 'Website · Entwicklung · TASK-1', since: 'seit 09:05', start, color: projectColor('P1'),
  });
});

test('uses the project as title without a description', () => {
  expect(timerNotice(state({}), start)).toMatchObject({ title: 'Website', text: 'Entwicklung' });
});

test('names the start day for a timer from an earlier day', () => {
  expect(timerNotice(state({}), start + 24 * 3600000)?.since).toBe('seit 24.12.2026, 09:05');
});
