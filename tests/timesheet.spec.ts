import { expect, test, type Page } from '@playwright/test';

const user = 'anna@example.test';
const time = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const stamp = (day: number, hour: number) => `2026-12-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:00:00`;

const row = (name: string, day: number, hour: number, description: string) => ({ name, project: 'PROJ-1', activity_type: 'Entwicklung', description, from_time: stamp(day, hour), to_time: stamp(day, hour + 2) });
/** Runs the app against an in-memory ERPNext behind the Tauri bridge. */
async function connect(page: Page, extra: Record<string, unknown> = {}, shared = false) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const docs = { 'TS-1': { name: 'TS-1', modified: '1', docstatus: 0, owner: user, employee: 'EMP-1', note: 'TockeryMonth:2026-12|PROJ-1', time_logs: [row('a', 1, 9, 'Konzept'), row('b', 2, 9, 'Umsetzung')] }, ...extra };
  const state = { version: 1, connection: { server: 'https://erp.example.test', clientId: 'x' }, profile: { user, employee: 'EMP-1', name: 'Anna', company: 'Example Ltd' },
    projects: [{ id: 'PROJ-1', name: 'Webseite', customer: 'Kunde' }], activities: ['Entwicklung'], entries: [], timer: null, draft: { project: '', activity: 'Entwicklung', description: '' },
    recentProjects: [], theme: 'light', timezone, lastSync: null, onboarded: true, sharedTimerScopes: shared ? [`https://erp.example.test|${user}`] : [] };
  await page.addInitScript(({ docs, state }) => {
    const taken = 'Control+Alt+KeyT';
    const server = docs as Record<string, any>;
    const erp = ({ path, payload }: any) => {
      if (path.endsWith('get_logged_user')) return state.profile.user;
      if (path.endsWith('get_list')) return Object.values(server).map(d => ({ name: d.name, note: d.note }));
      if (path.endsWith('client.get')) return structuredClone(server[payload.name]);
      if (path.endsWith('client.submit')) { Object.assign(server[payload.doc.name], { docstatus: 1, modified: '2' }); return server[payload.doc.name]; }
      if (path.endsWith('client.save')) return structuredClone(server[payload.doc.name] = payload.doc);
      if (path.startsWith('api/resource/Timesheet/')) { delete server[path.split('/').pop()]; return 'ok'; }
      throw `Unexpected ${path}`;
    };
    Object.assign(window, { isTauri: true, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: () => 1,
      invoke: async (command: string, args: any) => command === 'load_state' ? state : command === 'autostart' ? args.enabled ?? false : command === 'erp_request' ? { message: erp(args) } : command === 'set_shortcut' && args.shortcut === taken ? Promise.reject('Das Tastenkürzel ist schon belegt.') : null,
    } });
  }, { docs, state });
}

test('shows the month and submits the timesheet after confirmation', async ({ page }) => {
  await page.clock.setFixedTime(new Date(time(22, 16)));
  await connect(page);
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Timesheet' }).click();
  await expect(page.getByRole('heading', { name: 'Dezember 2026' })).toBeVisible();
  await expect(page.locator('.sum')).toContainText('04:00');
  await expect(page.locator('.day')).toHaveCount(2);
  const sheets = page.getByRole('list', { name: 'Timesheets' });
  await expect(sheets).toContainText('Entwurf');
  await sheets.getByRole('button', { name: 'Einreichen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Abbrechen' }).click();
  await expect(sheets).toContainText('Entwurf');
  await sheets.getByRole('button', { name: 'Einreichen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Einreichen' }).click();
  await expect(sheets).toContainText('Eingereicht');
  await expect(sheets.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Konzept bearbeiten' })).toBeDisabled();
  await page.getByRole('button', { name: 'Vorheriger Monat' }).click();
  await expect(page.getByText('In diesem Monat ist keine Zeit erfasst.')).toBeVisible();
});

test('keeps the timesheet inside a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(new Date(time(22, 16)));
  await connect(page);
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Timesheet' }).click();
  await expect(page.getByRole('button', { name: 'Einreichen' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('leaves cancelled entries out of the day total', async ({ page }) => {
  await page.clock.setFixedTime(new Date(time(2, 16)));
  await connect(page, { 'TS-2': { name: 'TS-2', modified: '1', docstatus: 2, owner: user, employee: 'EMP-1', note: '', time_logs: [row('c', 2, 13, 'Storniertes')] } });
  await page.goto('/');
  await expect(page.getByText('Storniertes', { exact: true })).toBeVisible();
  await expect(page.locator('.day h2').first()).toContainText('02:00');
});

test('edits and discards a shared timer on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(new Date(time(22, 16)));
  await connect(page, { 'TS-9': { name: 'TS-9', modified: '1', docstatus: 0, owner: user, employee: 'EMP-1', note: 'TockeryTimer:1', time_logs: [{ ...row('t', 22, 14, 'Vom Desktop'), to_time: null }] } }, true);
  await page.goto('/');
  const description = page.getByPlaceholder('Woran arbeitest du?');
  await expect(description).toHaveValue('Vom Desktop');
  await expect(page.getByLabel('Laufzeit')).toHaveText('02:00:00');
  await description.fill('Am Handy ergänzt');
  await page.getByLabel('Laufzeit').getByRole('button').click();
  await page.getByRole('textbox', { name: 'Dauer', exact: true }).fill('1:30');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Laufzeit')).toHaveText('01:30:00');
  await expect(description).toHaveValue('Am Handy ergänzt');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('records, rejects and removes the global shortcut', async ({ page }) => {
  await connect(page);
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Einstellungen' }).click();
  const field = page.getByLabel('Timer starten und stoppen', { exact: true });
  await field.click();
  await page.keyboard.press('Control+Alt+t');
  await expect(page.getByRole('alert')).toContainText('belegt');
  await expect(field).toHaveText('Tastenkürzel festlegen');
  await field.click();
  await page.keyboard.press('t');
  await expect(field).toHaveText('Tasten drücken …');
  await page.keyboard.press('Control+Alt+Space');
  await expect(field).toHaveText('Strg + Alt + Leertaste');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tastenkürzel entfernen' }).click();
  await expect(field).toHaveText('Tastenkürzel festlegen');
});

test('switches the launch at login', async ({ page }) => {
  await connect(page);
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Einstellungen' }).click();
  const autostart = page.getByLabel('Tockery beim Anmelden starten');
  await expect(autostart).not.toBeChecked();
  await autostart.check();
  await autostart.uncheck();
});

test('keeps the shortcuts for the timer and the window apart', async ({ page }) => {
  await connect(page);
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Einstellungen' }).click();
  const timer = page.getByLabel('Timer starten und stoppen', { exact: true });
  const window = page.getByLabel('Tockery ein- und ausblenden', { exact: true });
  await timer.click();
  await page.keyboard.press('Control+Alt+Space');
  await expect(timer).toHaveText('Strg + Alt + Leertaste');
  await window.click();
  await page.keyboard.press('Control+Alt+Space');
  await expect(page.getByRole('alert')).toContainText('verwendest du in Tockery schon');
  await window.click();
  await page.keyboard.press('Control+Alt+o');
  await expect(window).toHaveText('Strg + Alt + O');
  await expect(timer).toHaveText('Strg + Alt + Leertaste');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
