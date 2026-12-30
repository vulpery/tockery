import { expect, test } from 'vitest';
import { initialState, type AppState } from './model';
import { trayModel, trayTooltip } from './tray';

const start = new Date().setHours(9, 0, 0, 0);
const task = (description: string, start: number) => ({ scope: 'local', status: 'local', project: 'P1', activity: 'Dev', description, start, end: start + 1 });
const state = (timer: object | null) => ({ ...initialState(), projects: [{ id: 'P1', name: 'Webseite', customer: '' }], activities: ['Dev'], entries: [task('Suche', 1), task('Daily', 2)], timer }) as AppState;

test('shows the running activity and offers the others', () => {
  const running = state({ scope: 'local', project: 'P1', activity: 'Dev', description: 'Daily', start });
  expect(trayModel(running)).toMatchObject({ running: 'Daily, seit 09:00', recent: ['Suche · Webseite'], tasks: [{ description: 'Suche' }] });
  expect(trayTooltip(running, start + 90 * 60000)).toBe('Daily · 01:30');
});
test('offers all recent activities without a timer', () => {
  expect(trayModel(state(null))).toMatchObject({ running: null, recent: ['Daily · Webseite', 'Suche · Webseite'] });
  expect(trayTooltip(state(null), start)).toContain('Kein Timer');
});
