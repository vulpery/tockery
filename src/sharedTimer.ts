import { getDoc, listAll, openTimerRow, remoteEntry, TIMER_NOTE_PREFIX, transport, type Row, type Timesheet, type Transport } from './erp';
import { type AppState, type Fields, type RunningTimer, fromServerTime, scopeOf, sharedTimerEnabled, toServerTime, validateEntry, entriesOf } from './model';
import { store } from './store';

const activityLockField = 'custom_tockery_running_user';
let requestInProgress = false;

type Connected = AppState & {
  connection: NonNullable<AppState['connection']>;
  profile: NonNullable<AppState['profile']>;
};

function connected(s: AppState): Connected {
  if (!s.connection || !s.profile) throw new Error('ERPNext ist nicht verbunden.');
  return { ...s, connection: s.connection, profile: s.profile };
}

function assertOwner(s: Connected, doc: Timesheet) {
  if (doc.owner !== s.profile.user || doc.employee !== s.profile.employee) {
    throw new Error('Der Timer gehört nicht zum verbundenen ERPNext-Benutzer.');
  }
}

async function findActive(s: Connected, api: Transport): Promise<Timesheet | null> {
  const matches = await listAll<{ name: string }>(s.connection, 'Timesheet', ['name'], [
    [activityLockField, '=', s.profile.user], ['owner', '=', s.profile.user],
    ['employee', '=', s.profile.employee], ['docstatus', '=', 0],
  ], api);
  if (matches.length > 1) throw new Error('Mehrere laufende Timesheets gefunden. Bitte die ERPNext-Konfiguration prüfen.');
  if (!matches.length) return null;
  const doc = await getDoc(s.connection, matches[0].name, api);
  assertOwner(s, doc);
  return doc;
}

async function adoptActive(s: Connected, doc: Timesheet, row: Row): Promise<void> {
  const timer: RunningTimer = {
    project: row.project ?? '', task: row.task || undefined, activity: row.activity_type ?? '',
    description: row.description ?? '', scope: scopeOf(s), start: fromServerTime(row.from_time, s.timezone),
    shared: { name: doc.name, row: row.name },
  };
  await store.update(current => {
    if (scopeOf(current) !== timer.scope || !sharedTimerEnabled(current) || (current.timer && !current.timer.shared)) return current;
    if (JSON.stringify(current.timer) === JSON.stringify(timer)) return current;
    return { ...current, timer, recentProjects: timer.project
      ? [timer.project, ...current.recentProjects.filter(id => id !== timer.project)].slice(0, 8)
      : current.recentProjects };
  });
}

async function acceptCompletion(s: Connected, doc: Timesheet, row: Row): Promise<void> {
  assertOwner(s, doc);
  if (!row.to_time || openTimerRow(doc, row)) throw new Error('Der Timesheet-Timer ist noch nicht abgeschlossen.');
  const entry = remoteEntry(doc, row, scopeOf(s), s.timezone, `${doc.name}/${row.name}`);
  await store.update(current => {
    if (scopeOf(current) !== entry.scope) return current;
    const existing = current.entries.find(e => e.scope === entry.scope && e.remote?.name === doc.name && e.remote?.row === row.name);
    const entries = existing ? current.entries : [...current.entries, entry];
    const sameTimer = current.timer?.shared?.name === doc.name && current.timer?.shared?.row === row.name;
    return { ...current, entries, timer: sameTimer ? null : current.timer,
      draft: sameTimer ? { project: entry.project, activity: entry.activity, task: entry.task, description: '' } : current.draft };
  });
}

export async function setSharedTimerEnabled(enabled: boolean, api: Transport = transport) {
  const initial = connected(store.get());
  if (requestInProgress || initial.timer) throw new Error('Bitte zuerst die laufende Timer-Aktion abschließen.');
  requestInProgress = true;
  try {
    if (enabled) {
      try { await findActive(initial, api); }
      catch (error) {
        if (/custom_tockery_running_user|DataError|OperationalError/.test(String(error))) {
          throw new Error('Der gemeinsame Timer ist auf dieser ERPNext-Instanz noch nicht eingerichtet.');
        }
        throw error;
      }
    }
    const scope = scopeOf(initial);
    await store.update(s => {
      if (scopeOf(s) !== scope || s.timer) throw new Error('Der Arbeitsbereich oder Timer hat sich geändert.');
      const scopes = s.sharedTimerScopes.filter(value => value !== scope);
      return { ...s, sharedTimerScopes: enabled ? [...scopes, scope] : scopes };
    });
  } finally { requestInProgress = false; }
  if (enabled) await refreshSharedTimer(api);
}

export async function refreshSharedTimer(api: Transport = transport) {
  const state = store.get();
  if (requestInProgress || !sharedTimerEnabled(state) || (state.timer && !state.timer.shared)) return;
  const s = connected(state);
  requestInProgress = true;
  try {
    const saved = s.timer?.shared;
    if (saved) {
      let doc: Timesheet | undefined;
      try { doc = await getDoc(s.connection, saved.name, api); }
      catch (error) {
        if (!/ERPNext HTTP 404|DoesNotExistError/.test(String(error))) throw error;
      }
      if (doc) assertOwner(s, doc);
      const row = doc?.time_logs.find(candidate => candidate.name === saved.row);
      if (doc && row && openTimerRow(doc, row)) {
        await adoptActive(s, doc, row);
        return;
      }
      if (doc && row?.to_time && doc.docstatus !== 2) await acceptCompletion(s, doc, row);
      else {
        await store.update(current => current.timer?.shared?.name === saved.name && scopeOf(current) === scopeOf(s)
          ? { ...current, timer: null } : current);
      }
    }
    const active = await findActive(s, api);
    const row = active?.time_logs.find(item => openTimerRow(active, item));
    if (active && row) await adoptActive(s, active, row);
  } finally { requestInProgress = false; }
}

export async function startSharedTimer(fields: Fields, api: Transport = transport): Promise<void> {
  if (requestInProgress) throw new Error('Der ERPNext-Timer wird gerade abgeglichen. Bitte kurz warten.');
  const s = connected(store.get());
  requestInProgress = true;
  try {
    let doc = await findActive(s, api);
    if (!doc) {
      const start = toServerTime(Date.now(), s.timezone);
      // Reject wall-clock times that cannot be represented unambiguously by Frappe.
      fromServerTime(start, s.timezone);
      try {
        doc = await api<Timesheet>(s.connection, 'POST', 'api/resource/Timesheet', {
          doctype: 'Timesheet', employee: s.profile.employee, company: s.profile.company,
          note: TIMER_NOTE_PREFIX + crypto.randomUUID(), [activityLockField]: s.profile.user,
          time_logs: [{
            project: fields.project, activity_type: fields.activity, task: fields.task || null,
            description: fields.description, from_time: start, completed: 0,
          }],
        });
      } catch (error) {
        // A concurrent start may have won, or this request may already have committed.
        // Look up the winner without trying a second insert.
        doc = await findActive(s, api);
        if (!doc) throw error;
      }
    }
    assertOwner(s, doc);
    const row = doc.time_logs.find(candidate => openTimerRow(doc, candidate));
    if (!row) throw new Error('ERPNext hat keinen laufenden Timer bestätigt. Bitte erneut abgleichen.');
    await adoptActive(s, doc, row);
  } finally { requestInProgress = false; }
}

export async function stopSharedTimer(api: Transport = transport): Promise<void> {
  if (requestInProgress) throw new Error('Der ERPNext-Timer wird gerade abgeglichen. Bitte kurz warten.');
  const s = connected(store.get());
  const timer = s.timer?.shared;
  if (!timer) throw new Error('Es läuft kein gemeinsamer Timer.');
  requestInProgress = true;
  try {
    let doc = await getDoc(s.connection, timer.name, api);
    assertOwner(s, doc);
    let row = doc.time_logs.find(candidate => candidate.name === timer.row);
    if (!row) throw new Error('Die Timer-Zeile wurde in ERPNext entfernt.');
    if (openTimerRow(doc, row)) {
      const start = fromServerTime(row.from_time, s.timezone);
      const end = Math.max(Math.floor(Date.now() / 1000) * 1000, start + 1000);
      validateEntry({ project: row.project ?? '', activity: row.activity_type ?? '', start, end }, entriesOf(s));
      row.to_time = toServerTime(end, s.timezone);
      fromServerTime(row.to_time, s.timezone);
      row.completed = 1;
      doc[activityLockField] = null;
      try {
        doc = await api<Timesheet>(s.connection, 'POST', 'api/method/frappe.client.save', { doc });
      } catch (error) {
        const latest = await getDoc(s.connection, timer.name, api);
        const latestRow = latest.time_logs.find(candidate => candidate.name === timer.row);
        if (!latestRow || openTimerRow(latest, latestRow) || !latestRow.to_time) throw error;
        doc = latest;
      }
      row = doc.time_logs.find(candidate => candidate.name === timer.row);
    }
    if (!row || doc.docstatus === 2) throw new Error('Der Timer konnte nicht als Zeit übernommen werden.');
    await acceptCompletion(s, doc, row);
  } finally { requestInProgress = false; }
}
