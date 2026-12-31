import { translateError } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { bootstrap, isSyncing, syncWorkspace } from './erp';
import { CLOCK_TOLERANCE, editable, entriesOf, sharedTimerEnabled, initialState, localActivities, localProjects, scopeOf, validateEntry, type AppState, type Entry, type Fields } from './model';
import { native, store } from './store';
import { discardSharedTimer, editSharedTimer, startSharedTimer, stopSharedTimer } from './sharedTimer';

export type Times = { start: number; end: number };
const second = (ms: number) => Math.floor(ms / 1000) * 1000;
const fieldsOf = ({ project, activity, description, task }: Fields): Fields => ({ project, activity, description, task });
const recent = (s: AppState, project: string) => [project, ...s.recentProjects.filter(p => p !== project)].slice(0, 8);
export const errorText = (error: unknown) => translateError(error instanceof Error ? error.message : String(error));

function newEntry(s: AppState, fields: Fields, times: Times): Entry {
  return { ...fieldsOf(fields), ...times, id: crypto.randomUUID(), scope: scopeOf(s), status: s.connection ? 'pending' : 'local' };
}
function findEditable(s: AppState, id: string): Entry {
  const entry = s.entries.find(e => e.id === id);
  if (!entry || !editable(entry, s.profile?.user)) throw new Error('Dieser Eintrag kann nicht mehr bearbeitet werden.');
  assertIdle(entry);
  return entry;
}
// A queued entry may already be on the wire; changing it now would be overwritten by the response.
function assertIdle(entry: Entry) {
  if (isSyncing() && !['local', 'synced'].includes(entry.status)) throw new Error('Dieser Eintrag wird gerade übertragen. Bitte kurz warten.');
}

export function toggleProjectFavorite(project: string) {
  return store.update(s => {
    if (!s.projects.some(candidate => candidate.id === project)) return s;
    const scope = scopeOf(s);
    const favorites = s.favoriteProjects[scope] ?? [];
    const updated = favorites.includes(project)
      ? favorites.filter(id => id !== project)
      : [...favorites, project];
    return { ...s, favoriteProjects: { ...s.favoriteProjects, [scope]: updated } };
  });
}

export function setFields(patch: Partial<Fields>): Promise<unknown> {
  const { timer } = store.get();
  // Queue right away, so a stop that follows cannot overtake the change.
  if (timer?.shared) return editSharedTimer('project' in patch && patch.project !== timer.project ? { task: undefined, ...patch } : patch);
  return store.update(s => {
    if (s.timer?.shared) return s;
    const current = s.timer ?? s.draft;
    const updated = { ...current, ...patch };
    if (patch.project !== undefined && patch.project !== current.project && !('task' in patch)) updated.task = undefined;
    return s.timer ? { ...s, timer: { ...s.timer, ...updated } } : { ...s, draft: updated };
  });
}
export const startable = (s: AppState, fields: Fields) => s.projects.some(p => p.id === fields.project) && s.activities.includes(fields.activity);
function assertStartable(s: AppState, fields: Fields) {
  if (!startable(s, fields)) throw new Error('Bitte ein verfügbares Projekt und eine Tätigkeit auswählen.');
}
export async function startTimer(fields?: Fields) {
  // Flush pending project and description changes before constructing the remote draft.
  const snapshot = await store.update(s => s);
  if (sharedTimerEnabled(snapshot)) {
    if (snapshot.timer) throw new Error('Es läuft bereits ein Timer.');
    const next = fieldsOf(fields ?? snapshot.draft);
    assertStartable(snapshot, next);
    await startSharedTimer(next);
    return;
  }
  await store.update(s => {
    if (s.timer) throw new Error('Es läuft bereits ein Timer.');
    if (sharedTimerEnabled(s)) throw new Error('Der gemeinsame Timer wurde aktiviert. Bitte erneut starten.');
    const next = fieldsOf(fields ?? s.draft);
    assertStartable(s, next);
    return { ...s, timer: { ...next, start: nextStart(s), scope: scopeOf(s) }, draft: next, recentProjects: recent(s, next.project) };
  });
}
/** Starts right after an entry that was rounded up into the future. */
const nextStart = (s: AppState) => Math.max(second(Date.now()), ...entriesOf(s).map(e => e.end).filter(end => end <= Date.now() + CLOCK_TOLERANCE));
/** Stops the timer and, with `next`, starts that activity right after it. */
export async function stopTimer(override?: Fields & Times, next?: Fields) {
  if (next) assertStartable(store.get(), next);
  if (store.get().timer?.shared) {
    await stopSharedTimer();
    if (next) await startTimer(next);
    return;
  }
  await store.update(s => {
    if (!s.timer) throw new Error('Es läuft kein Timer.');
    const times = override ?? { start: s.timer.start, end: Math.max(second(Date.now()), s.timer.start + 1000) };
    const entry = newEntry(s, override ?? s.timer, { start: times.start, end: times.end });
    validateEntry(entry, entriesOf(s));
    const stopped: AppState = { ...s, timer: null, entries: [...s.entries, entry], draft: { ...fieldsOf(entry), description: '' }, recentProjects: recent(s, entry.project) };
    if (!next) return stopped;
    return { ...stopped, timer: { ...fieldsOf(next), start: nextStart(stopped), scope: scopeOf(s) }, draft: fieldsOf(next), recentProjects: recent(stopped, next.project) };
  });
}
/** Moves the start so that the running timer shows the given duration now. */
export async function setTimerDuration(ms: number): Promise<unknown> {
  const { timer } = store.get();
  if (timer?.shared) {
    const end = second(Date.now());
    validateEntry({ ...timer, start: end - ms, end }, entriesOf(store.get()));
    return editSharedTimer({ start: end - ms });
  }
  return store.update(s => {
    if (!s.timer) throw new Error('Es läuft kein Timer.');
    if (s.timer.shared) throw new Error('Der Timer hat sich geändert. Bitte erneut versuchen.');
    const end = second(Date.now());
    const timer = { ...s.timer, start: end - ms };
    validateEntry({ ...timer, end }, entriesOf(s));
    return { ...s, timer };
  });
}
export async function discardTimer() {
  if (store.get().timer?.shared) return discardSharedTimer();
  await store.update(s => {
    if (s.timer?.shared) throw new Error('Der Timer hat sich geändert. Bitte erneut versuchen.');
    return { ...s, timer: null };
  });
}

export function saveEntry(fields: Fields, times: Times, id?: string) {
  return store.update(s => {
    const previous = id ? findEditable(s, id) : undefined;
    const base = newEntry(s, fields, times);
    const entry: Entry = previous ? { ...base, id: previous.id, scope: previous.scope, remote: previous.remote, moving: previous.moving } : base;
    validateEntry(entry, entriesOf(s), id);
    if (s.timer && entry.end > s.timer.start) throw new Error('Dieser Zeitraum überschneidet sich mit dem laufenden Timer.');
    return { ...s, entries: previous ? s.entries.map(e => e.id === id ? entry : e) : [...s.entries, entry], recentProjects: recent(s, entry.project) };
  });
}
export function deleteEntry(id: string) {
  return store.update(s => {
    const entry = findEditable(s, id);
    return { ...s, entries: entry.remote ? s.entries.map(e => e.id === id ? { ...e, status: 'deleting' as const, error: undefined } : e) : s.entries.filter(e => e.id !== id) };
  });
}
/** Queue a stuck entry again. Safe: sync looks up the marker or checks `modified` before writing. */
export function retryEntry(id: string) {
  return store.update(s => ({ ...s, entries: s.entries.map(e => {
    if (e.id !== id) return e;
    assertIdle(e);
    if (e.status !== 'conflict' || !e.remote) return e;
    return { ...e, status: 'pending' as const, error: undefined };
  }) }));
}
/** Drop only the local copy. If it exists in ERPNext, the next sync imports it again. */
export function dropLocal(id: string) {
  return store.update(s => ({ ...s, entries: s.entries.filter(e => { if (e.id === id) assertIdle(e); return e.id !== id; }) }));
}

export async function runSync() {
  // Flush queued local changes first so sync works on a current snapshot.
  await store.update(s => s);
  await syncWorkspace();
}
function serverOrigin(value: string) {
  const trimmed = value.trim();
  const invalidDomain = 'Bitte die ERPNext-Domain oder eine HTTPS-Adresse ohne Pfad angeben.';
  let url: URL;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error(invalidDomain);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    throw new Error(invalidDomain);
  }
  return url.origin;
}

let browserSignInInProgress = false;

export async function connectInBrowser(server: string) {
  if (!native) throw new Error('Die ERPNext-Verbindung ist nur in der Desktop-App verfügbar.');
  if (browserSignInInProgress) throw new Error('Eine Browser-Anmeldung läuft bereits.');
  const initial = store.get();
  if (initial.timer) throw new Error('Bitte zuerst den laufenden Timer stoppen.');
  if (isSyncing()) throw new Error('Die Synchronisation läuft noch. Bitte kurz warten.');
  const origin = serverOrigin(server);
  const oldConnection = initial.connection;
  if (oldConnection && (oldConnection.server !== origin || !('clientId' in oldConnection))) {
    throw new Error('Bitte zuerst die bestehende Verbindung trennen.');
  }
  browserSignInInProgress = true;
  let authenticated = false;
  let clientId = oldConnection?.clientId ?? initial.browserClients[origin];
  try {
    if (!clientId) clientId = await invoke<string>('register_browser_client', { server: origin });
    const connection = { server: origin, clientId };
    // Persist the public registration even if the user later closes the browser.
    await store.update(s => ({ ...s, browserClients: { ...s.browserClients, [origin]: connection.clientId } }));
    const user = await invoke<string>('connect_browser', { connection, expectedUser: initial.profile?.user ?? null });
    authenticated = true;
    const data = await bootstrap(connection);
    if (data.profile.user !== user) throw new Error('Die ERPNext-Anmeldung konnte keinem eindeutigen Benutzer zugeordnet werden.');
    await store.update(s => {
      if (s.timer && !oldConnection) throw new Error('Bitte zuerst den laufenden Timer stoppen.');
      return oldConnection ? { ...s, ...data, connection, onboarded: true } : {
        ...s, ...data, connection, onboarded: true, draft: { project: '', activity: data.activities[0] ?? '', description: '' },
        recentProjects: [], lastSync: null,
      };
    });
  } catch (error) {
    if (authenticated && !oldConnection && clientId) {
      await invoke('forget_connection', { connection: { server: origin, clientId } }).catch(() => {});
    }
    throw error;
  } finally {
    browserSignInInProgress = false;
  }
}

export function skipOnboarding() {
  return store.update(s => ({ ...s, onboarded: true }));
}

export async function disconnect() {
  if (browserSignInInProgress) throw new Error('Bitte zuerst die Browser-Anmeldung abschließen.');
  const { connection, timer } = store.get();
  if (!connection) return;
  if (timer) throw new Error('Bitte zuerst den laufenden Timer stoppen.');
  if (isSyncing()) throw new Error('Die Synchronisation läuft noch. Bitte kurz warten.');
  if (native) await invoke('forget_connection', { connection });
  await store.update(s => ({ ...s, connection: null, profile: null, projects: localProjects(), activities: localActivities(),
    browserClients: 'clientId' in connection ? { ...s.browserClients, [connection.server]: connection.clientId } : s.browserClients,
    draft: initialState().draft, recentProjects: [], lastSync: null }));
}
