import { getDoc, isGone, listAll, lostRace, openTimerRow, remoteEntry, TIMER_NOTE_PREFIX, transport, type Row, type Timesheet, type Transport } from './erp';
import { type AppState, type Entry, type Fields, type RunningTimer, fromServerTime, scopeOf, sharedTimerEnabled, toServerTime, validateEntry, entriesOf } from './model';
import { store } from './store';

/** Starts this close together are one simultaneous start on two devices. */
const SIMULTANEOUS = 2 * 60000;
let waiting = 0;
let last: Promise<unknown> = Promise.resolve();
/** Runs timer requests one after another, so an edit is never lost to a poll or overtaken by a stop. */
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  waiting++;
  const task = last.then(run).finally(() => { waiting--; });
  last = task.catch(() => {});
  return task;
}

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
  await exclusive(async () => {
    const initial = connected(store.get());
    if (initial.timer) throw new Error('Bitte zuerst die laufende Timer-Aktion abschließen.');
    if (enabled) await findActive(initial, api);
    const scope = scopeOf(initial);
    await store.update(s => {
      if (scopeOf(s) !== scope || s.timer) throw new Error('Der Arbeitsbereich oder Timer hat sich geändert.');
      const scopes = s.sharedTimerScopes.filter(value => value !== scope);
      return { ...s, sharedTimerScopes: enabled ? [...scopes, scope] : scopes };
    });
  });
  if (enabled) await refreshSharedTimer(api);
}

export async function refreshSharedTimer(api: Transport = transport) {
  if (waiting) return;
  await exclusive(async () => {
    const state = store.get();
    if (!sharedTimerEnabled(state) || (state.timer && !state.timer.shared)) return;
    const s = connected(state);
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
  });
}

export async function startSharedTimer(fields: Fields, api: Transport = transport): Promise<void> {
  await exclusive(async () => {
    const s = connected(store.get());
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
  });
}

export async function stopSharedTimer(api: Transport = transport): Promise<void> {
  await exclusive(async () => {
    const s = connected(store.get());
    const timer = s.timer?.shared;
    if (!timer) throw new Error('Es läuft kein gemeinsamer Timer.');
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
  });
}

async function loadOpen(s: Connected, api: Transport): Promise<Active> {
  const timer = s.timer?.shared;
  if (!timer) throw new Error('Es läuft kein gemeinsamer Timer.');
  const doc = await getDoc(s.connection, timer.name, api);
  assertOwner(s, doc);
  const row = doc.time_logs.find(candidate => candidate.name === timer.row);
  if (!row || !openTimerRow(doc, row)) throw new Error('Der Timer wurde inzwischen auf einem anderen Gerät oder in ERPNext beendet.');
  return { doc, row };
}

/** Changes only the given fields of the open row, so edits from other devices stay. */
export function editSharedTimer(patch: Partial<Fields> & { start?: number }, api: Transport = transport): Promise<void> {
  const shown = store.update(s => s.timer?.shared ? { ...s, timer: { ...s.timer, ...patch } } : s);
  return exclusive(async () => {
    await shown;
    const s = connected(store.get());
    try {
      for (let attempt = 1; ; attempt++) {
        const { doc, row } = await loadOpen(s, api);
        if ('project' in patch) row.project = patch.project;
        if ('task' in patch) row.task = patch.task || null;
        if ('description' in patch) row.description = patch.description;
        if (patch.activity !== undefined && patch.activity !== row.activity_type) {
          row.activity_type = patch.activity;
          // Let ERPNext recalculate rates for the new activity.
          delete row.billing_rate;
          delete row.costing_rate;
        }
        if (patch.start !== undefined) {
          row.from_time = toServerTime(patch.start, s.timezone);
          fromServerTime(row.from_time, s.timezone);
        }
        try {
          const saved = await api<Timesheet>(s.connection, 'POST', 'api/method/frappe.client.save', { doc });
          const updated = saved.time_logs.find(candidate => candidate.name === row.name);
          // A later edit already shows its own values and takes over the server state itself.
          if (updated && waiting === 1) await adoptActive(s, saved, updated);
          return;
        } catch (error) {
          if (!lostRace(error) || attempt === 4) throw error;
        }
      }
    } catch (error) {
      // Show the real state again instead of the rejected change.
      const current = await loadOpen(s, api).catch(() => null);
      if (current) await adoptActive(s, current.doc, current.row);
      throw error;
    }
  });
}

export function discardSharedTimer(api: Transport = transport): Promise<void> {
  return exclusive(async () => {
    const s = connected(store.get());
    const { doc } = await loadOpen(s, api);
    // Saving first fails if the timer was stopped meanwhile, so no finished time is deleted.
    const released = await api<Timesheet>(s.connection, 'POST', 'api/method/frappe.client.save', { doc: { ...doc, note: '' } });
    try { await api(s.connection, 'DELETE', `api/resource/Timesheet/${encodeURIComponent(doc.name)}`, {}); }
    catch (error) {
      if (!isGone(error)) {
        await api(s.connection, 'POST', 'api/method/frappe.client.save', { doc: { ...released, note: doc.note } }).catch(() => {});
        throw error;
      }
    }
    await store.update(current => current.timer?.shared?.name === doc.name ? { ...current, timer: null } : current);
  });
}
