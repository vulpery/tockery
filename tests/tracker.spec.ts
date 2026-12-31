import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ohne Anmeldung fortfahren' }).click();
}

test('asks for the ERPNext sign-in on first start and remembers skipping it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Willkommen bei Tockery' })).toBeVisible();
  await expect(page.getByLabel('ERPNext-Domain')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ohne Anmeldung fortfahren' }).click();
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  await page.getByRole('button', { name: 'Nicht mit ERPNext verbunden' }).click();
  await expect(page.getByLabel('ERPNext-Domain')).toBeVisible();
});

test('persists a running timer and supports editing, resuming and deleting entries', async ({ page }) => {
  await open(page);
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByLabel('Projekt suchen').fill('tock');
  await page.getByRole('option', { name: /Tockery/ }).click();
  await page.getByLabel('Beschreibung').fill('Erster Eintrag');
  await page.getByRole('button', { name: 'Starten' }).click();
  await expect(page.getByText(/Läuft seit/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Läuft seit/)).toBeVisible();
  await expect(page.getByLabel('Beschreibung')).toHaveValue('Erster Eintrag');
  await expect(page.getByLabel('Laufzeit')).not.toHaveText('00:00:00');
  await page.getByRole('button', { name: 'Stoppen' }).click();
  await expect(page.getByText('Erster Eintrag', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Erster Eintrag bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Beschreibung').fill('Korrigiert');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Korrigiert', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Korrigiert fortsetzen' }).click();
  await expect(page.getByText(/Läuft seit/)).toBeVisible();
  await expect(page.getByLabel('Laufzeit')).not.toHaveText('00:00:00');
  await page.getByRole('button', { name: 'Stoppen' }).click();
  await page.getByRole('button', { name: 'Korrigiert löschen' }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.entries > li')).toHaveCount(1);
});

test('warns about overlapping and future entries and saves them', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByLabel('Projekt suchen').fill('Intern');
  await page.getByRole('option', { name: /Internes/ }).click();
  await dialog.getByLabel('Von', { exact: true }).fill('13:00');
  await dialog.getByLabel('Bis', { exact: true }).fill('14:30');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.entries > li')).toContainText('01:30');
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByLabel('Projekt suchen').fill('Intern');
  await page.getByRole('option', { name: /Internes/ }).click();
  await dialog.getByLabel('Von', { exact: true }).fill('14:00');
  await dialog.getByLabel('Bis', { exact: true }).fill('15:00');
  await expect(dialog.getByRole('status')).toHaveText('Überschneidet sich mit „Entwicklung“ (13:00 – 14:30).');
  await dialog.getByLabel('Bis', { exact: true }).fill('17:00');
  await expect(dialog.getByRole('status')).toContainText('Liegt in der Zukunft.');
  await dialog.getByLabel('Bis', { exact: true }).fill('15:00');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.entries > li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Auswertung', exact: true }).click();
  await expect(page.locator('.sum')).toContainText('02:30');
  await expect(page.getByRole('row')).toContainText('Internes');
});

test('lists and searches entries of all days below the timer', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  const add = async (text: string) => {
    await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
    await page.getByRole('option', { name: /Tockery/ }).click();
    await dialog.getByLabel('Beschreibung').fill(text);
    await dialog.getByLabel('Von', { exact: true }).fill('13:00');
    await dialog.getByLabel('Bis', { exact: true }).fill('14:30');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await add('Gestern erledigt');
  await page.clock.setFixedTime(new Date(2026, 11, 23, 16, 0));
  await page.reload();
  await add('Heute erledigt');
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  await expect(page.locator('.day')).toHaveCount(2);
  await expect(page.locator('.sum')).toContainText('01:30');
  await page.getByLabel('Einträge durchsuchen').fill('gestern');
  await expect(page.locator('.entries > li')).toHaveCount(1);
  await expect(page.getByText('Gestern erledigt', { exact: true })).toBeVisible();
});

test('edits durations inline', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Tockery/ }).click();
  await page.getByLabel('Beschreibung').fill('Dauer testen');
  await page.getByRole('button', { name: 'Starten' }).click();
  const field = page.getByRole('textbox', { name: 'Dauer', exact: true });
  await page.getByLabel('Laufzeit').getByRole('button').click();
  await field.fill('1:30');
  await field.press('Enter');
  await expect(page.getByLabel('Laufzeit')).toHaveText('01:30:00');
  await expect(page.getByText(/Läuft seit 14:30/)).toBeVisible();
  await page.getByRole('button', { name: 'Stoppen' }).click();
  const time = page.locator('.entries .time');
  await time.getByRole('button').click();
  await field.fill('45');
  await field.press('Escape');
  await expect(time).toHaveText('01:30');
  await time.getByRole('button').click();
  await field.fill('45');
  await field.press('Enter');
  await expect(time).toHaveText('00:45');
  await expect(page.locator('.entries .range')).toHaveText('14:30 – 15:15');
});

test('pins a project across reloads and puts it first in both pickers', async ({ page }) => {
  await open(page);
  const favorite = page.getByRole('button', { name: 'Projektfavorit' });
  await expect(favorite).toBeDisabled();
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Tockery/ }).click();
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await expect(page.getByRole('option').first()).toHaveText(/Tockery.*Favorit/);
  await page.getByRole('option', { name: /Tockery/ }).click();
  const dialogFavorite = dialog.getByRole('button', { name: 'Projektfavorit' });
  await expect(dialogFavorite).toHaveAttribute('aria-pressed', 'true');
  await dialogFavorite.click();
  await expect(dialogFavorite).toHaveAttribute('aria-pressed', 'false');
});

test('uses the bottom navigation and keeps the tracker inside a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
  await nav.getByRole('button', { name: 'Tracker' }).click();
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  const tabs = await nav.locator('.nav-tabs').boundingBox();
  expect(tabs?.y).toBeGreaterThan(650);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('switches to an earlier entry while the timer runs', async ({ page }) => {
  await open(page);
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Tockery/ }).click();
  const start = async (text: string) => { await page.getByLabel('Beschreibung').fill(text); await page.getByRole('button', { name: 'Starten' }).click(); };
  await start('Erstes');
  await page.getByRole('button', { name: 'Stoppen' }).click();
  await start('Zweites');
  await page.getByRole('button', { name: 'Erstes fortsetzen' }).click();
  await expect(page.getByText('Zweites', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Beschreibung')).toHaveValue('Erstes');
  await expect(page.getByRole('button', { name: 'Stoppen' })).toBeVisible();
});

test('fills a gap from the day band on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  const dialog = page.getByRole('dialog');
  const save = async () => {
    await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
    await page.getByRole('option', { name: /Tockery/ }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  await dialog.getByLabel('Von', { exact: true }).fill('13:00');
  await dialog.getByLabel('Bis', { exact: true }).fill('14:30');
  await save();
  await page.getByRole('button', { name: '14:30 bis 16:00 nachtragen' }).click();
  await expect(dialog.getByLabel('Von', { exact: true })).toHaveValue('14:30');
  await expect(dialog.getByLabel('Bis', { exact: true })).toHaveValue('16:00');
  await save();
  await expect(page.locator('.entries .range').first()).toHaveText('14:30 – 16:00');
  await expect(page.getByRole('group', { name: 'Lücken nachtragen' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('suggests earlier activities in the tracker and the dialog', async ({ page }) => {
  await open(page);
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Tockery/ }).click();
  const description = page.getByRole('textbox', { name: 'Beschreibung' });
  await description.fill('Suche einbauen');
  await description.press('Enter');
  await page.getByRole('button', { name: 'Stoppen' }).click();
  await page.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Internes/ }).click();
  const options = page.getByRole('listbox', { name: 'Frühere Tätigkeiten' }).getByRole('option');
  await description.fill('such');
  await expect(options).toHaveText([/Suche einbauen.*Tockery/]);
  await description.press('ArrowDown');
  await description.press('Enter');
  await expect(description).toHaveValue('Suche einbauen');
  await expect(options).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Projekt', exact: true })).toContainText('Tockery');
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible();
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Beschreibung').fill('such');
  await dialog.getByLabel('Beschreibung').press('Escape');
  await expect(options).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Beschreibung').fill('suc');
  await options.click();
  await expect(dialog.getByLabel('Beschreibung')).toHaveValue('Suche einbauen');
});

test('picks the day from the calendar and types or picks times', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeit nachtragen' });
  await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Tockery/ }).click();
  await dialog.getByLabel('Datum').click();
  await expect(page.getByRole('button', { name: /23\. Dezember/ })).toBeEnabled();
  await page.getByRole('button', { name: /17\. Dezember/ }).click();
  await expect(dialog.getByLabel('Datum')).toContainText('17. Dez. 2026');
  const from = dialog.getByLabel('Von', { exact: true });
  await from.fill('930');
  await from.press('Tab');
  await expect(from).toHaveValue('09:30');
  await from.press('ArrowUp');
  await expect(from).toHaveValue('09:35');
  await dialog.getByRole('button', { name: 'Bis: Uhrzeit auswählen' }).click();
  await page.getByRole('button', { name: '11 Uhr' }).click();
  await page.getByRole('button', { name: '15 Minuten' }).click();
  await expect(dialog.getByLabel('Bis', { exact: true })).toHaveValue('11:15');
  await expect(dialog.getByText('Dauer 01:40')).toBeVisible();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { name: /17\. Dezember/ })).toBeVisible();
  await expect(page.locator('.entries .range')).toHaveText('09:35 – 11:15');
});

test.describe('in English', () => {
  test.use({ locale: 'en-US' });
  test('follows the browser language and switches to German in the settings', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to Tockery' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue without signing in' }).click();
    await page.getByRole('button', { name: 'Add entry' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Project', exact: true }).click();
    await page.getByRole('option', { name: 'Internal' }).click();
    await dialog.getByLabel('From', { exact: true }).fill('14:00');
    await dialog.getByLabel('To', { exact: true }).fill('14:00');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('The end must be after the start.');
    await dialog.getByLabel('To', { exact: true }).fill('15:00');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Today, Tuesday, December 22' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Language').click();
    await page.getByRole('option', { name: 'Deutsch' }).click();
    await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Auswertung' })).toBeVisible();
  });
});

test('plans a future entry and finds it in the report', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 16, 0));
  await open(page);
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Projekt', exact: true }).click();
  await page.getByRole('option', { name: /Internes/ }).click();
  await dialog.getByLabel('Datum').click();
  await page.getByRole('button', { name: /29\. Dezember/ }).click();
  await dialog.getByLabel('Von', { exact: true }).fill('9:00');
  await dialog.getByLabel('Bis', { exact: true }).fill('10:00');
  await expect(dialog.getByRole('status')).toHaveText('Liegt in der Zukunft.');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Auswertung', exact: true }).click();
  await expect(page.locator('.sum')).toContainText('00:00');
  const next = page.getByRole('button', { name: 'Nächste Woche' });
  await next.click();
  await expect(page.locator('.sum')).toContainText('01:00');
  await expect(next).toBeDisabled();
});
