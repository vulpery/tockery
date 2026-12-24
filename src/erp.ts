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
    listAll<{ name: string }>(connection, 'Activity Type', ['name'], [], api),
  ]);
  return { profile: { user, employee: people[0].name, name: people[0].employee_name, company: people[0].company }, projects: projects.map(p => ({ id: p.name, name: p.project_name, customer: p.customer ?? '' })), activities: activities.map(a => a.name) };
}
export function marker(id: string): string { return `Tockery:${id}`; }
export const TIMER_NOTE_PREFIX = 'TockeryTimer:';
export function openTimerRow(doc: Timesheet, row: Row): boolean {
  return doc.docstatus === 0 && doc.note?.startsWith(TIMER_NOTE_PREFIX) === true && !row.completed;
}
function rowPayload(entry: Entry, timezone: string) {
  // Do not guess billability or send any billing/cost rates. ERPNext sets defaults.
  const start = toServerTime(entry.start, timezone), end = toServerTime(entry.end, timezone);
  if (fromServerTime(start, timezone) >= fromServerTime(end, timezone)) throw new Error('Dieser Zeitraum kann in der ERPNext-Zeitzone nicht eindeutig gespeichert werden.');
  return { project: entry.project, task: entry.task || null, activity_type: entry.activity, description: entry.description, from_time: start, to_time: end };
}
export function createPayload(entry: Entry, profile: Profile, timezone: string) {
  return { doctype: 'Timesheet', employee: profile.employee, company: profile.company, note: marker(entry.id), time_logs: [rowPayload(entry, timezone)] };
}
export function checkWritable(doc: Timesheet, entry: Entry, profile: Profile): void {
  if (doc.owner !== profile.user || doc.employee !== profile.employee || doc.docstatus !== 0) throw new Error('Dieser Timesheet gehört nicht dir oder ist bereits eingereicht/gesperrt.');
  if (entry.remote && doc.modified !== entry.remote.modified) throw new Error('Konflikt: Der Timesheet wurde inzwischen in ERPNext geändert. Bitte den Serverstand übernehmen.');
}
export function remoteEntry(doc: Timesheet, row: Row, scope: string, timezone: string, id: string): Entry {
  return { id, scope, project: row.project ?? '', task: row.task || undefined, activity: row.activity_type ?? '', description: row.description ?? '',
    start: fromServerTime(row.from_time, timezone), end: fromServerTime(row.to_time ?? '', timezone), status: 'synced',
    remote: { name: doc.name, row: row.name, modified: doc.modified, docstatus: doc.docstatus, owner: doc.owner, workflow: doc.workflow_state } };
}
export async function getDoc(connection: Connection, name: string, api: Transport): Promise<Timesheet> {
  return api(connection, 'GET', 'api/method/frappe.client.get', { doctype: 'Timesheet', name });
}
async function replaceFromDoc(entry: Entry, doc: Timesheet, timezone: string) {
  const row = entry.remote ? doc.time_logs.find(r => r.name === entry.remote!.row) : doc.time_logs[0];
  if (!row) throw new Error('Die Zeitzeile wurde in ERPNext entfernt. Bitte den Serverstand prüfen.');
  await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? remoteEntry(doc, row, entry.scope, timezone, entry.id) : e) }));
}
let syncing = false;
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
    for (const entry of jobs) {
      try {
        if (!entry.remote) {
          const found = await listAll<{ name: string }>(connection, 'Timesheet', ['name'], [['owner', '=', profile.user], ['employee', '=', profile.employee], ['note', 'like', `%${marker(entry.id)}%`]], api);
          if (found.length > 1) throw new Error('Mehrere Timesheets mit derselben Tockery-ID gefunden. Bitte in ERPNext prüfen.');
          if (found.length === 1) {
            const recovered = await getDoc(connection, found[0].name, api);
            if (recovered.owner !== profile.user || recovered.employee !== profile.employee || !recovered.note?.includes(marker(entry.id)) || recovered.time_logs.length !== 1) {
              throw new Error('Das gefundene Timesheet lässt sich nicht eindeutig zuordnen. Bitte in ERPNext prüfen.');
            }
            await replaceFromDoc(entry, recovered, initial.timezone);
            continue;
          }
          if (entry.status === 'uncertain') throw new Error('Übertragung unklar: Noch kein Timesheet gefunden. Es wird kein zweiter angelegt. Bitte ERPNext prüfen; lokale Daten bleiben erhalten.');
          const payload = createPayload(entry, profile, initial.timezone);
          // Persist uncertainty BEFORE POST. A crash or lost response must never repeat an insert.
          await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? { ...e, status: 'uncertain', error: undefined } : e) }));
          const doc = await api<Timesheet>(connection, 'POST', 'api/resource/Timesheet', payload);
          await replaceFromDoc(entry, doc, initial.timezone);
        } else {
          const doc = await getDoc(connection, entry.remote.name, api);
          checkWritable(doc, entry, profile);
          const row = doc.time_logs.find(r => r.name === entry.remote!.row);
          if (!row) throw new Error('Konflikt: Zeitzeile wurde in ERPNext gelöscht.');
          if (entry.status === 'deleting') {
            if (doc.time_logs.length === 1) {
              await api(connection, 'DELETE', `api/resource/Timesheet/${encodeURIComponent(doc.name)}`, {});
            } else {
              doc.time_logs = doc.time_logs.filter(r => r.name !== row.name);
              await api(connection, 'POST', 'api/method/frappe.client.save', { doc });
            }
            await store.update(s => ({ ...s, entries: s.entries.filter(e => e.id !== entry.id) }));
          } else {
            if (row.activity_type !== entry.activity) {
            // Let ERPNext recalculate rates for the new activity.
            delete row.billing_rate;
            delete row.costing_rate;
          }
          Object.assign(row, rowPayload(entry, initial.timezone));
            // frappe.client.save checks doc.modified atomically in the server save transaction.
            const saved = await api<Timesheet>(connection, 'POST', 'api/method/frappe.client.save', { doc });
            await replaceFromDoc(entry, saved, initial.timezone);
          }
        }
      } catch (error) {
        const message = String(error instanceof Error ? error.message : error);
        await store.update(s => ({ ...s, entries: s.entries.map(e => e.id === entry.id ? { ...e,
          status: e.remote ? 'conflict' : (/^ERPNext HTTP 4\d\d \((?:ValidationError|OverlapError|PermissionError|AuthenticationError|MandatoryError|LinkValidationError|InvalidStatusError)\)/.test(message) ? 'pending' : e.status), error: message } : e) }));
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
        if (!String(error).includes('ERPNext HTTP 404')) throw error;
        // Deleted in ERPNext: drop clean copies, keep unsent local changes visible as conflicts.
        await store.update(s => ({ ...s, entries: s.entries.filter(e => !(e.scope === scope && e.remote?.name === name && e.status === 'synced'))
          .map(e => e.scope === scope && e.remote?.name === name ? { ...e, status: 'conflict', error: 'Der Timesheet wurde in ERPNext gelöscht.' } : e) }));
        continue;
      }
      if (doc.owner !== profile.user || doc.employee !== profile.employee) continue;
      await store.update(s => {
        // Still awaiting its own confirmation; the next sync links it via the marker.
        if (s.entries.some(e => e.scope === scope && !e.remote && doc.note?.includes(marker(e.id)))) return s;
        const existing = s.entries.filter(e => e.scope === scope && e.remote?.name === doc.name);
        const imported = doc.time_logs.filter(row => row.from_time && row.to_time && !openTimerRow(doc, row)).map(row => {
          const prior = existing.find(e => e.remote!.row === row.name);
          if (prior && prior.status !== 'synced') return prior;
          return remoteEntry(doc, row, scope, initial.timezone, prior?.id ?? `${doc.name}/${row.name}`);
        });
        const missing = existing.filter(e => e.status !== 'synced' && !doc.time_logs.some(r => r.name === e.remote!.row));
        return { ...s, entries: [...s.entries.filter(e => !(e.scope === scope && e.remote?.name === doc.name)), ...imported, ...missing] };
      });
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
    if (!/ERPNext HTTP 404|DoesNotExistError/.test(String(error))) throw error;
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
