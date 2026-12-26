import { getDoc, isGone, listAll, openTimerRow, remoteEntry, TIMER_NOTE_PREFIX, transport, type Row, type Timesheet, type Transport } from './erp';
import { type AppState, type Entry, type Fields, type RunningTimer, fromServerTime, scopeOf, sharedTimerEnabled, toServerTime, validateEntry, entriesOf } from './model';
import { store } from './store';

/** Starts this close together are one simultaneous start on two devices. */
const SIMULTANEOUS = 2 * 60000;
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

type Active = { doc: Timesheet; row: Row };
async function findActive(s: Connected, api: Transport): Promise<Active | null> {
  // An open row has no hours yet, which skips most finished timers.
  const matches = await listAll<{ name: string }>(s.connection, 'Timesheet', ['name'], [
    ['owner', '=', s.profile.user], ['employee', '=', s.profile.employee], ['docstatus', '=', 0],
    ['note', 'like', `%${TIMER_NOTE_PREFIX}%`], ['total_hours', '=', 0],
  ], api);
  const active: Active[] = [];
  for (const { name } of matches) {
    let doc: Timesheet;
    try { doc = await getDoc(s.connection, name, api); }
    catch (error) { if (isGone(error)) continue; throw error; }
    assertOwner(s, doc);
    const row = doc.time_logs.find(candidate => openTimerRow(doc, candidate));
    if (row) active.push({ doc, row });
  }
  // Every device has to pick the same winner.
  const order = ({ doc, row }: Active) => `${row.from_time.replace('T', ' ').slice(0, 19)}|${doc.creation ?? ''}|${doc.name}`;
  active.sort((a, b) => order(a) < order(b) ? -1 : 1);
  const [winner, ...others] = active;
  if (!winner) return null;
  const start = fromServerTime(winner.row.from_time, s.timezone);
  if (others.some(({ row }) => fromServerTime(row.from_time, s.timezone) - start > SIMULTANEOUS)) {
    throw new Error('Mehrere laufende Timer gefunden. Bitte die überzähligen in ERPNext abschließen.');
  }
  for (const { doc } of others) await discard(s, doc, api);
  return winner;
}

async function discard(s: Connected, doc: Timesheet, api: Transport): Promise<void> {
  try {
    // Saving first fails if the timer was stopped meanwhile, so no finished time is deleted.
    await api(s.connection, 'POST', 'api/method/frappe.client.save', { doc: { ...doc, note: '' } });
    await api(s.connection, 'DELETE', `api/resource/Timesheet/${encodeURIComponent(doc.name)}`, {});
  } catch { /* The next refresh checks again. */ }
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
    const existing = current.entries.find(e => e.scope === entry.scope && (e.id === entry.id || (e.remote?.name === doc.name && e.remote.row === row.name)));
    const sameTimer = current.timer?.shared?.name === doc.name && current.timer?.shared?.row === row.name;
    // The next sync moves the finished row into the monthly timesheet.
    const queued = (e: Entry): Entry => doc.docstatus === 0 ? { ...e, status: 'pending', moving: true } : e;
    const entries = !existing ? [...current.entries, queued(entry)]
      : current.entries.map(e => e === existing && sameTimer && e.status === 'synced' && e.remote?.name === doc.name ? queued(e) : e);
    return { ...current, entries, timer: sameTimer ? null : current.timer,
      draft: sameTimer ? { project: entry.project, activity: entry.activity, task: entry.task, description: '' } : current.draft };
  });
}

export async function setSharedTimerEnabled(enabled: boolean, api: Transport = transport) {
  const initial = connected(store.get());
  if (requestInProgress || initial.timer) throw new Error('Bitte zuerst die laufende Timer-Aktion abschließen.');
  requestInProgress = true;
  try {
    if (enabled) await findActive(initial, api);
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
    const active = await findActive(s, api);
    if (saved && saved.name !== active?.doc.name) {
      let doc: Timesheet | undefined;
      try { doc = await getDoc(s.connection, saved.name, api); }
      catch (error) { if (!isGone(error)) throw error; }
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
    if (active) await adoptActive(s, active.doc, active.row);
  } finally { requestInProgress = false; }
}

export async function startSharedTimer(fields: Fields, api: Transport = transport): Promise<void> {
  if (requestInProgress) throw new Error('Der ERPNext-Timer wird gerade abgeglichen. Bitte kurz warten.');
  const s = connected(store.get());
  requestInProgress = true;
  try {
    let active = await findActive(s, api);
    if (!active) {
      const start = toServerTime(Date.now(), s.timezone);
      // Reject wall-clock times that cannot be represented unambiguously by Frappe.
      fromServerTime(start, s.timezone);
      try {
        const doc = await api<Timesheet>(s.connection, 'POST', 'api/resource/Timesheet', {
          doctype: 'Timesheet', employee: s.profile.employee, company: s.profile.company,
          note: TIMER_NOTE_PREFIX + crypto.randomUUID(),
          time_logs: [{
            project: fields.project, activity_type: fields.activity, task: fields.task || null,
            description: fields.description, from_time: start, completed: 0,
          }],
        });
        assertOwner(s, doc);
        const row = doc.time_logs.find(candidate => openTimerRow(doc, candidate));
        if (row) active = { doc, row };
        // Another device may have started at the same moment. If this check fails, the next refresh repeats it.
        active = await findActive(s, api).catch(() => null) ?? active;
      } catch (error) {
        // This request may already have committed. Look it up without trying a second insert.
        active = await findActive(s, api);
        if (!active) throw error;
      }
    }
    if (!active) throw new Error('ERPNext hat keinen laufenden Timer bestätigt. Bitte erneut abgleichen.');
    await adoptActive(s, active.doc, active.row);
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
