import { invoke } from '@tauri-apps/api/core';
import { type AppState, type Connection, type Entry, type Profile, type Project, fromServerTime, toServerTime, scopeOf } from './model';
import { store } from './store';

export type Row = { name: string; project?: string; task?: string | null; activity_type?: string; description?: string; from_time: string; to_time?: string | null; completed?: number; [key: string]: unknown };
export type Timesheet = { name: string; modified: string; docstatus: number; owner: string; employee: string; time_logs: Row[]; note?: string; workflow_state?: string; [key: string]: unknown };
type Response<T> = { message?: T; data?: T };
export type Transport = <T>(connection: Connection, method: string, path: string, payload: unknown) => Promise<T>;
export const transport: Transport = async <T>(connection: Connection, method: string, path: string, payload: unknown): Promise<T> => {
  const result = await invoke<Response<T>>('erp_request', { connection, method, path, payload });
  return (result.message ?? result.data) as T;
};
export async function listAll<T>(connection: Connection, doctype: string, fields: string[], filters: unknown[], api: Transport = transport): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api<T[]>(connection, 'GET', 'api/method/frappe.client.get_list', { doctype, fields, filters, limit_page_length: 100, limit_start: offset, order_by: 'name asc' });
    if (!Array.isArray(page)) throw new Error('ERPNext hat eine ungültige Liste geliefert.');
    result.push(...page);
    if (page.length < 100) return result;
  }
}
export async function listProjectTasks(connection: Connection, project: string, api: Transport = transport) {
  return listAll<{ name: string; subject: string }>(
    connection, 'Task', ['name', 'subject'],
    [['project', '=', project], ['is_group', '=', 0], ['status', '!=', 'Cancelled']],
    api,
  );
}

export async function bootstrap(connection: Connection, api: Transport = transport): Promise<{ profile: Profile; projects: Project[]; activities: string[] }> {
  const user = await api<string>(connection, 'GET', 'api/method/frappe.auth.get_logged_user', {});
  if (!user || user === 'Guest') throw new Error('Keine gültige ERPNext-Anmeldung.');
  const people = await listAll<{ name: string; employee_name: string; company: string }>(connection, 'Employee', ['name', 'employee_name', 'company'], [['user_id', '=', user], ['status', '=', 'Active']], api);
  if (people.length !== 1) throw new Error('Es muss genau ein aktiver, lesbarer Mitarbeiter mit diesem ERPNext-Benutzer verknüpft sein.');
  const [projects, activities] = await Promise.all([
    listAll<{ name: string; project_name: string; customer?: string }>(connection, 'Project', ['name', 'project_name', 'customer'], [['is_active', '=', 'Yes'], ['status', '=', 'Open']], api),
    listAll<{ name: string }>(connection, 'Activity Type', ['name'], [['disabled', '=', 0]], api),
  ]);
  return { profile: { user, employee: people[0].name, name: people[0].employee_name, company: people[0].company }, projects: projects.map(p => ({ id: p.name, name: p.project_name, customer: p.customer ?? '' })), activities: activities.map(a => a.name) };
}
export const TIMER_NOTE_PREFIX = 'TockeryTimer:';
export function openTimerRow(doc: Timesheet, row: Row): boolean {
  return doc.docstatus === 0 && doc.note?.includes(TIMER_NOTE_PREFIX) === true && !row.completed;
}
function rowPayload(entry: Entry, timezone: string) {
  // Do not guess billability or send any billing/cost rates. ERPNext sets defaults.
  const start = toServerTime(entry.start, timezone), end = toServerTime(entry.end, timezone);
  if (fromServerTime(start, timezone) >= fromServerTime(end, timezone)) throw new Error('Dieser Zeitraum kann in der ERPNext-Zeitzone nicht eindeutig gespeichert werden.');
  return { project: entry.project, task: entry.task || null, activity_type: entry.activity, description: entry.description, from_time: start, to_time: end };
}
/** Row content as compared for conflicts; `modified` alone changes with every other row of the timesheet. */
export function fingerprint(row: Partial<Row>): string {
  const time = (value?: string | null) => (value ?? '').replace('T', ' ').slice(0, 19);
  return JSON.stringify([row.project || '', row.task || '', row.activity_type || '', row.description || '', time(row.from_time), time(row.to_time)]);
}
/** Marks a monthly timesheet in its standard `note` field. */
export function monthNote(entry: Pick<Entry, 'project' | 'start'>, timezone: string): string {
  return `TockeryMonth:${toServerTime(entry.start, timezone).slice(0, 7)}|${encodeURIComponent(entry.project)}`;
}
// The note is a rich text field, so users may have added markup or text around the marker.
const monthOf = (note?: string | null) => /TockeryMonth:\d{4}-\d{2}\|[^\s<]*/.exec(note ?? '')?.[0];
/** Recognizes the row of an entry whose upload was not confirmed. */
function isRowOf(row: Row, entry: Entry, timezone: string): boolean {
  if (!row.from_time || !row.to_time) return false;
  const content = { project: entry.project, activity_type: entry.activity, from_time: toServerTime(entry.start, timezone), to_time: toServerTime(entry.end, timezone) };
  // Entries that were never sent must match completely, or their own description would be lost.
  return entry.status === 'uncertain'
    ? fingerprint({ ...row, task: '', description: '' }) === fingerprint(content)
    : fingerprint(row) === fingerprint({ ...content, task: entry.task, description: entry.description });
}
export function checkWritable(doc: Timesheet, row: Row, entry: Entry, profile: Profile): void {
  if (doc.owner !== profile.user || doc.employee !== profile.employee || doc.docstatus !== 0) throw new Error('Dieser Timesheet gehört nicht dir oder ist bereits eingereicht/gesperrt.');
  if (entry.remote && doc.modified !== entry.remote.modified && fingerprint(row) !== entry.remote.base) throw new Error('Konflikt: Der Timesheet wurde inzwischen in ERPNext geändert. Bitte den Serverstand übernehmen.');
}
export function remoteEntry(doc: Timesheet, row: Row, scope: string, timezone: string, id: string): Entry {
  return { id, scope, project: row.project ?? '', task: row.task || undefined, activity: row.activity_type ?? '', description: row.description ?? '',
    start: fromServerTime(row.from_time, timezone), end: fromServerTime(row.to_time ?? '', timezone), status: 'synced',
    remote: { name: doc.name, row: row.name, modified: doc.modified, docstatus: doc.docstatus, owner: doc.owner, workflow: doc.workflow_state, base: fingerprint(row) } };
}
export async function getDoc(connection: Connection, name: string, api: Transport): Promise<Timesheet> {
  return api(connection, 'GET', 'api/method/frappe.client.get', { doctype: 'Timesheet', name });
}
async function replaceFromDoc(entry: Entry, doc: Timesheet, timezone: string, rowName = entry.remote?.row) {
  const row = rowName ? doc.time_logs.find(r => r.name === rowName) : doc.time_logs[0];
  if (!row) throw new Error('Die Zeitzeile wurde in ERPNext entfernt. Bitte den Serverstand prüfen.');
  await store.update(s => ({ ...s, entries: s.entries
    .filter(e => e.id === entry.id || !(e.scope === entry.scope && e.remote?.name === doc.name && e.remote.row === row.name))
    .map(e => e.id === entry.id ? remoteEntry(doc, row, entry.scope, timezone, entry.id) : e) }));
}
/** Finds the row of an entry. ERPNext may allow equal rows, so rows of other local entries are left out. */
function ownRow(doc: Timesheet, entry: Entry, timezone: string): Row | undefined {
  const exact = (row: Row, e: Entry) => isRowOf(row, { ...e, status: 'pending' }, timezone);
  const others = store.get().entries.filter(e => e.id !== entry.id && e.scope === entry.scope);
  const free = doc.time_logs.filter(row => isRowOf(row, entry, timezone) && !others.some(e => e.remote
    ? e.remote.name === doc.name && e.remote.row === row.name
    : e.status === 'uncertain' && exact(row, e) && !(entry.status === 'uncertain' && exact(row, entry))));
  const same = free.find(row => exact(row, entry));
  if (!same && free.length > 1) throw new Error('Übertragung unklar: Mehrere passende Zeitzeilen gefunden. Bitte in ERPNext prüfen.');
  return same ?? free[0];
}
type Context = { connection: Connection; profile: Profile; timezone: string; api: Transport };
export const isGone = (error: unknown) => /ERPNext HTTP 404|DoesNotExistError/.test(String(error));
export const lostRace = (error: unknown) => /TimestampMismatchError/.test(String(error));

/** Repeats a read-modify-write cycle when another device saved the same timesheet in between. */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); }
    catch (error) { if (!lostRace(error) || attempt === 4) throw error; }
  }
}
function saveDoc({ connection, api }: Context, doc: Timesheet): Promise<Timesheet> {
  // frappe.client.save checks doc.modified atomically in the server save transaction.
  return api<Timesheet>(connection, 'POST', 'api/method/frappe.client.save', { doc });
}
/** Workflow actions the user may take on a draft, or null if ERPNext does not tell. */
export async function workflowActions(connection: Connection, doc: Timesheet, api: Transport = transport): Promise<string[] | null> {
  try {
    const transitions = await api<{ action: string }[] | undefined>(connection, 'POST', 'api/method/frappe.model.workflow.get_transitions', { doc });
    return [...new Set((transitions ?? []).map(t => t.action))];
  } catch (error) {
    if (/ERPNext HTTP \d/.test(String(error))) return null;
    throw error;
  }
}
const workflowStart = () => { const s = store.get(); return s.workflowStart[scopeOf(s)]; };
/** A draft sent for approval is closed until the workflow hands it back to the user. */
async function isLocked({ connection, api }: Context, doc: Timesheet): Promise<boolean> {
  const start = workflowStart();
  if (doc.docstatus !== 0 || !doc.workflow_state || !start || doc.workflow_state === start) return false;
  return (await workflowActions(connection, doc, api))?.length === 0;
}
async function acceptsRows({ connection, api }: Context, doc: Timesheet): Promise<boolean> {
  if (doc.docstatus !== 0) return false;
  if (!doc.workflow_state) return true;
  const start = workflowStart();
  return start ? doc.workflow_state === start : (await workflowActions(connection, doc, api))?.length !== 0;
}
async function markUncertain(entry: Entry) {
  // Persist uncertainty BEFORE writing. A crash or lost response must never repeat an insert.
  await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? { ...e, status: 'uncertain', error: undefined } : e) }));
}
type Uploaded = { doc: Timesheet; row: string };
/** Finds an entry that ERPNext already stored, through a lost response or another device. */
async function findUploaded({ connection, profile, timezone, api }: Context, entry: Entry): Promise<Uploaded | null> {
  const found = await listAll<{ name: string }>(connection, 'Timesheet', ['name'], [
    ['owner', '=', profile.user], ['employee', '=', profile.employee], ['docstatus', '<', 2],
    ['start_date', '<=', toServerTime(entry.start, timezone).slice(0, 10)], ['end_date', '>=', toServerTime(entry.end, timezone).slice(0, 10)],
  ], api);
  const matches: Uploaded[] = [];
  for (const { name } of found) {
    const doc = await getDoc(connection, name, api);
    const row = ownRow(doc, entry, timezone);
    if (row) matches.push({ doc, row: row.name });
  }
  if (matches.length > 1) throw new Error('Übertragung unklar: Mehrere passende Zeitzeilen gefunden. Bitte in ERPNext prüfen.');
  return matches[0] ?? null;
}
async function addToMonth(ctx: Context, entry: Entry): Promise<Uploaded> {
  const { connection, profile, timezone, api } = ctx;
  const note = monthNote(entry, timezone);
  const row = { doctype: 'Timesheet Detail', ...rowPayload(entry, timezone) };
  return withRetry(async () => {
    // Submitted timesheets are closed, so later entries start a supplement.
    const drafts = await listAll<{ name: string; note?: string }>(connection, 'Timesheet', ['name', 'note'], [
      ['owner', '=', profile.user], ['employee', '=', profile.employee], ['docstatus', '=', 0], ['note', 'like', `%${note.split('|')[0]}%`],
    ], api);
    // Two devices may have created a draft at the same time. The list is sorted, so all continue with the same one.
    let doc: Timesheet | undefined;
    for (const draft of drafts.filter(d => monthOf(d.note) === note)) {
      const candidate = await getDoc(connection, draft.name, api);
      if (await acceptsRows(ctx, candidate)) { doc = candidate; break; }
    }
    if (!doc) {
      await markUncertain(entry);
      const created = await api<Timesheet>(connection, 'POST', 'api/resource/Timesheet', {
        doctype: 'Timesheet', employee: profile.employee, company: profile.company,
        parent_project: entry.project || null, note, time_logs: [row],
      });
      const start = created.workflow_state;
      if (start) await store.update(s => ({ ...s, workflowStart: { ...s.workflowStart, [scopeOf(s)]: start } }));
      return { doc: created, row: created.time_logs[0].name };
    }
    const present = ownRow(doc, entry, timezone);
    if (present) return { doc, row: present.name };
    const known = new Set(doc.time_logs.map(r => r.name));
    await markUncertain(entry);
    const saved = await saveDoc(ctx, { ...doc, time_logs: [...doc.time_logs, row as unknown as Row] });
    const added = saved.time_logs.find(r => !known.has(r.name));
    if (!added) throw new Error('ERPNext hat die neue Zeitzeile nicht bestätigt.');
    return { doc: saved, row: added.name };
  });
}
async function upload(ctx: Context, entry: Entry): Promise<void> {
  const uploaded = await findUploaded(ctx, entry);
  if (!uploaded && entry.status === 'uncertain') throw new Error('Übertragung unklar: Noch kein Timesheet gefunden. Es wird kein zweiter angelegt. Bitte ERPNext prüfen; lokale Daten bleiben erhalten.');
  const { doc, row } = uploaded ?? await addToMonth(ctx, entry);
  await replaceFromDoc(entry, doc, ctx.timezone, row);
}
async function loadRow(ctx: Context, entry: Entry): Promise<{ doc: Timesheet; row: Row } | null> {
  let doc: Timesheet;
  try { doc = await getDoc(ctx.connection, entry.remote!.name, ctx.api); }
  catch (error) { if (isGone(error)) return null; throw error; }
  const row = doc.time_logs.find(r => r.name === entry.remote!.row);
  if (!row) return null;
  checkWritable(doc, row, entry, ctx.profile);
  if (await isLocked(ctx, doc)) throw new Error('Konflikt: Das Timesheet wartet in ERPNext auf die Freigabe.');
  return { doc, row };
}
async function removeRow(ctx: Context, entry: Entry): Promise<void> {
  await withRetry(async () => {
    const found = await loadRow(ctx, entry);
    if (!found) return;
    const { doc, row } = found;
    if (doc.time_logs.length > 1) {
      await saveDoc(ctx, { ...doc, time_logs: doc.time_logs.filter(r => r !== row) });
      return;
    }
    // DELETE is unconditional. Releasing the note first keeps other devices from adding rows meanwhile.
    if (monthOf(doc.note)) await saveDoc(ctx, { ...doc, note: '' });
    try { await ctx.api(ctx.connection, 'DELETE', `api/resource/Timesheet/${encodeURIComponent(doc.name)}`, {}); }
    catch (error) { if (!isGone(error)) throw error; }
  });
}
async function move(ctx: Context, entry: Entry): Promise<void> {
  // Reject times ERPNext cannot store before the old row is removed.
  const target = rowPayload(entry, ctx.timezone);
  await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? { ...e, moving: true } : e) }));
  // Remove first: ERPNext may reject overlapping rows. The local entry keeps the data until the new row is confirmed.
  try { await removeRow(ctx, entry); }
  catch (error) {
    const found = /PermissionError/.test(String(error)) ? await loadRow(ctx, entry) : null;
    if (!found || fingerprint(found.row) !== fingerprint(target)) throw error;
    // Without delete permission an otherwise unchanged timer stays in its own timesheet.
    return replaceFromDoc(entry, found.doc, ctx.timezone);
  }
  const detached: Entry = { ...entry, status: 'pending', remote: undefined, moving: undefined, error: undefined };
  await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? detached : e) }));
  await upload(ctx, detached);
}
async function updateRow(ctx: Context, entry: Entry): Promise<void> {
  const found = await loadRow(ctx, entry);
  if (!found && !entry.moving) throw new Error('Konflikt: Zeitzeile wurde in ERPNext gelöscht.');
  const month = monthOf(found?.doc.note);
  if (!found || entry.moving || (month && month !== monthNote(entry, ctx.timezone))) return move(ctx, entry);
  const payload = rowPayload(entry, ctx.timezone);
  const saved = await withRetry(async () => {
    const current = await loadRow(ctx, entry);
    if (!current) throw new Error('Konflikt: Zeitzeile wurde in ERPNext gelöscht.');
    const { doc, row } = current;
    if (fingerprint(row) === fingerprint(payload)) return doc;
    if (row.activity_type !== entry.activity) {
      // Let ERPNext recalculate rates for the new activity.
      delete row.billing_rate;
      delete row.costing_rate;
    }
    Object.assign(row, payload);
    return saveDoc(ctx, doc);
  });
  await replaceFromDoc(entry, saved, ctx.timezone);
}
/** A failed write is only repeated when ERPNext definitely rejected it. */
function failedStatus(entry: Entry, message: string): Entry['status'] {
  if (entry.remote) return entry.moving && entry.status !== 'deleting' && message.startsWith('ERPNext ') ? 'pending' : 'conflict';
  return /^ERPNext HTTP 4\d\d \((?:ValidationError|OverlapError|PermissionError|AuthenticationError|MandatoryError|LinkValidationError|InvalidStatusError|TimestampMismatchError)\)/.test(message) ? 'pending' : entry.status;
}
/** Takes over the server state of a timesheet and keeps unsent local changes. */
export async function importDoc(ctx: Context, doc: Timesheet): Promise<void> {
  const locked = await isLocked(ctx, doc) || undefined;
  await store.update(s => {
    const scope = scopeOf(s);
    const existing = s.entries.filter(e => e.scope === scope && e.remote?.name === doc.name);
    const imported = doc.time_logs.filter(row => row.from_time && row.to_time && !openTimerRow(doc, row)
      // Still awaiting its own confirmation; the next sync links it.
      && (existing.some(e => e.remote!.row === row.name) || !s.entries.some(e => e.scope === scope && !e.remote && isRowOf(row, e, ctx.timezone)))).map(row => {
      const prior = existing.find(e => e.remote!.row === row.name);
      if (prior && prior.status !== 'synced') return prior;
      const entry = remoteEntry(doc, row, scope, ctx.timezone, prior?.id ?? `${doc.name}/${row.name}`);
      return { ...entry, remote: { ...entry.remote!, locked } };
    });
    const missing = existing.filter(e => e.status !== 'synced' && !doc.time_logs.some(r => r.name === e.remote!.row));
    return { ...s, entries: [...s.entries.filter(e => !(e.scope === scope && e.remote?.name === doc.name)), ...imported, ...missing] };
  });
}
let syncing = false;
/** Keeps the sync away while timesheets are submitted. */
export async function withoutSync<T>(run: () => Promise<T>): Promise<T> {
  if (syncing) throw new Error('Der Abgleich läuft noch. Bitte kurz warten.');
  syncing = true;
  try { return await run(); } finally { syncing = false; }
}
export function isSyncing() { return syncing; }
export async function syncWorkspace(api: Transport = transport): Promise<void> {
  if (syncing) return;
  const initial = store.get();
  if (!initial.connection || !initial.profile) return;
  syncing = true;
  try {
    const connection = initial.connection, profile = initial.profile, scope = scopeOf(initial);
    // Verify cached identity before touching queued data after credentials were changed.
    const user = await api<string>(connection, 'GET', 'api/method/frappe.auth.get_logged_user', {});
    if (user !== profile.user) throw new Error('Der angemeldete Benutzer hat sich geändert. Bitte neu verbinden.');
    const jobs = initial.entries.filter(e => e.scope === scope && ['pending', 'uncertain', 'deleting'].includes(e.status));
    const ctx: Context = { connection, profile, timezone: initial.timezone, api };
    for (const entry of jobs) {
      try {
        if (!entry.remote) await upload(ctx, entry);
        else if (entry.status === 'deleting') {
          await removeRow(ctx, entry);
          await store.update(s => ({ ...s, entries: s.entries.filter(e => e.id !== entry.id) }));
        } else await updateRow(ctx, entry);
      } catch (error) {
        const message = String(error instanceof Error ? error.message : error);
        await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? { ...e, status: failedStatus(e, message), error: message } : e) }));
      }
    }
    // Import all accessible own sheets in the last 90 days, including external changes.
    const since = toServerTime(Date.now() - 90 * 86400000, initial.timezone).slice(0, 10);
    const names = await listAll<{ name: string }>(connection, 'Timesheet', ['name'], [['employee', '=', profile.employee], ['end_date', '>=', since]], api);
    // Always refresh known documents too, even if they are older than the import window.
    const known = store.get().entries.filter(e => e.scope === scope && e.remote).map(e => e.remote!.name);
    for (const name of new Set([...names.map(n => n.name), ...known])) {
      let doc: Timesheet;
      try { doc = await getDoc(connection, name, api); }
      catch (error) {
        if (!isGone(error)) throw error;
        // Deleted in ERPNext: drop clean copies, keep unsent local changes visible as conflicts.
        await store.update(s => ({ ...s, entries: s.entries.filter(e => !(e.scope === scope && e.remote?.name === name && e.status === 'synced'))
          .map(e => e.scope === scope && e.remote?.name === name && !e.moving ? { ...e, status: 'conflict', error: 'Der Timesheet wurde in ERPNext gelöscht.' } : e) }));
        continue;
      }
      if (doc.owner !== profile.user || doc.employee !== profile.employee) continue;
      await importDoc(ctx, doc);
    }
    await store.update(s => ({ ...s, lastSync: Date.now() }));
  } finally { syncing = false; }
}
export async function acceptServer(entry: Entry): Promise<void> {
  const state = store.get();
  if (!state.connection || !entry.remote) return;
  let doc: Timesheet | undefined;
  try {
    doc = await getDoc(state.connection, entry.remote.name, transport);
  } catch (error) {
    if (!isGone(error)) throw error;
  }
  if (!doc?.time_logs.some(row => row.name === entry.remote!.row)) {
    await store.update(s => ({ ...s, entries: s.entries.filter(e => e.id !== entry.id) }));
    return;
  }
  await replaceFromDoc(entry, doc, state.timezone);
}
export async function refreshCatalog(): Promise<void> {
  const s = store.get(); if (!s.connection) return;
  const data = await bootstrap(s.connection);
  if (data.profile.user !== s.profile?.user) throw new Error('Benutzerwechsel erkannt. Bitte neu verbinden.');
  await store.update(previous => ({ ...previous, ...data }));
}
export function pendingCount(s: AppState) { return s.entries.filter(e => e.scope === scopeOf(s) && !['local', 'synced'].includes(e.status)).length; }
