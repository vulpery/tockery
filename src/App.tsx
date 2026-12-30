import { Alert, AlertDescription } from '@/components/ui/alert';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { CalendarDays, ChartColumn, PictureInPicture2, RefreshCw, Settings as SettingsIcon, Timer, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { errorText, runSync, startTimer, stopTimer } from './actions';
import './App.css';
import { ConfirmDialog, EntryDialog, type ConfirmRequest, type FormRequest } from './components/Dialogs';
import { pendingCount } from './erp';
import { miniState, moveMini, sendMini, showMini, toggleMini } from './mini';
import { duration, scopeOf, sharedTimerEnabled, type AppState, type Fields } from './model';
import { desktop, native, store } from './store';
import { registerShortcut, shortcutLabel } from './shortcut';
import { refreshSharedTimer } from './sharedTimer';
import { showTimerNotice, timerNotice } from './timerNotification';
import { trayModel, trayTooltip, updateTray, updateTrayTooltip } from './tray';
import { Reports } from './views/Reports';
import { Settings } from './views/Settings';
import { Timesheet } from './views/Timesheet';
import { Tracker, useNow } from './views/Tracker';
import { Welcome } from './views/Welcome';

export type ViewProps = {
  state: AppState;
  /** Runs an action, shows its error, and optionally syncs afterwards. */
  run: (action: () => Promise<unknown>, sync?: boolean) => Promise<void>;
  /** Starts an activity and stops a running timer first. */
  track: (fields: Fields) => void;
  edit: (request: FormRequest) => void;
  confirm: (request: ConfirmRequest) => void;
};
const views = [['tracker', 'Tracker', Timer], ['timesheet', 'Timesheet', CalendarDays], ['reports', 'Auswertung', ChartColumn], ['settings', 'Einstellungen', SettingsIcon]] as const;

const showWindow = async () => { const window = getCurrentWindow(); await window.show(); await window.setFocus(); };

export default function App() {
  const state = useSyncExternalStore(store.subscribe, store.get);
  const [loaded, setLoaded] = useState(false);
  const [fatal, setFatal] = useState('');
  const [view, setView] = useState<(typeof views)[number][0]>('tracker');
  const [error, setError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState<FormRequest | null>(null);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  const now = useNow(!!state.timer);
  const shared = sharedTimerEnabled(state);
  const scope = scopeOf(state);
  const [timerError, setTimerError] = useState('');
  const trayTasks = useRef<Fields[]>([]);

  useEffect(() => { store.load().then(() => setLoaded(true), e => setFatal(errorText(e))); }, []);

  const again = useRef(false), active = useRef(false);
  const sync = useCallback(async () => {
    if (!store.get().connection) return;
    if (active.current) { again.current = true; return; }
    active.current = true; setSyncing(true);
    try { do { again.current = false; await runSync(); } while (again.current); setSyncError(''); }
    catch (e) { setSyncError(errorText(e)); }
    finally { active.current = false; setSyncing(false); }
  }, []);
  const run = useCallback(async (action: () => Promise<unknown>, thenSync = false) => {
    try { await action(); setError(''); if (thenSync) void sync(); } catch (e) { setError(errorText(e)); }
  }, [sync]);
  /** Starts `next`, or toggles the timer without it. */
  const track = useCallback(async (next?: Fields, fromTray = false) => {
    const { timer } = store.get();
    try {
      if (timer) await stopTimer(undefined, next); else await startTimer(next);
      setError('');
    } catch (e) {
      setView('tracker');
      if (timer && !timer.shared) setForm({ kind: 'timer', fields: timer, times: { start: timer.start, end: Math.floor(Date.now() / 1000) * 1000 }, reason: errorText(e), next });
      else setError(errorText(e));
      if (fromTray) await showWindow();
    } finally { if (timer) void sync(); }
  }, [sync]);

  useEffect(() => {
    if (!loaded) return;
    void sync();
    const interval = setInterval(() => void sync(), 5 * 60000);
    const online = () => void sync();
    window.addEventListener('online', online);
    const listeners = desktop ? [
      listen('toggle-timer', () => void track(undefined, true)),
      listen<number>('start-recent', ({ payload }) => { const task = trayTasks.current[payload]; if (task) void track(task, true); }),
      listen('show-main', () => void showWindow()),
      listen('mini-window', () => void run(toggleMini)),
      listen('mini-ready', () => sendMini(miniState(store.get()))),
      listen<[number, number]>('mini-moved', ({ payload }) => void moveMini(payload)),
    ] : [];
    return () => { clearInterval(interval); window.removeEventListener('online', online); for (const listener of listeners) void listener.then(stop => stop()); };
  }, [loaded, sync, track, run]);
  useEffect(() => {
    if (!loaded || !shared) { setTimerError(''); return; }
    let active = true;
    const poll = () => {
      void refreshSharedTimer().then(() => { if (active) setTimerError(''); }, error => {
        if (active) setTimerError(errorText(error));
      });
    };
    poll();
    const id = setInterval(poll, 15_000);
    const foreground = () => { if (!document.hidden) poll(); };
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('focus', poll);
    window.addEventListener('online', poll);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('focus', poll);
      window.removeEventListener('online', poll);
    };
  }, [loaded, shared, scope]);
  const notice = loaded && native ? JSON.stringify(timerNotice(state)) : '';
  useEffect(() => { if (notice) showTimerNotice(JSON.parse(notice)); }, [notice]);
  useEffect(() => {
    const { shortcut } = store.get();
    if (loaded && desktop && shortcut) registerShortcut(shortcut).catch(e => setError(`${shortcutLabel(shortcut)}: ${errorText(e)}`));
  }, [loaded]);
  const miniOpen = state.mini.open;
  useEffect(() => { if (loaded && desktop) void run(showMini); }, [loaded, miniOpen, run]);
  const mini = loaded && desktop && miniOpen ? JSON.stringify(miniState(state)) : '';
  useEffect(() => { if (mini) sendMini(JSON.parse(mini)); }, [mini]);
  const tray = loaded && desktop ? trayModel(state) : null;
  const trayKey = JSON.stringify([tray, miniOpen]);
  useEffect(() => { if (tray) { trayTasks.current = tray.tasks; updateTray(tray.running, tray.recent, miniOpen); } }, [trayKey]);
  const tooltip = tray && trayTooltip(state, now);
  useEffect(() => { if (tooltip) updateTrayTooltip(tooltip); }, [tooltip]);
  useEffect(() => { document.documentElement.dataset.theme = state.theme; }, [state.theme]);

  if (fatal) return <main className="fatal"><h1>Daten konnten nicht geladen werden</h1><p>{fatal}</p></main>;
  if (!loaded) return null;
  if (!state.onboarded && !state.connection) return <Welcome run={run} />;

  const waiting = pendingCount(state);
  const props: ViewProps = { state, run, track: fields => void track(fields), edit: setForm, confirm: setQuestion };
  const syncLabel = syncing ? 'Wird abgeglichen …' : syncError ? 'Abgleich fehlgeschlagen' : waiting ? `${waiting} ausstehend`
    : state.lastSync ? `Abgeglichen ${new Date(state.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Jetzt abgleichen';
  return <TooltipProvider><div className="app">
    <nav aria-label="Hauptnavigation">
      <div className="brand"><img src="/tockery-icon.svg" alt="" />Tockery</div>
      <div className="nav-tabs">{views.map(([id, label, Icon]) => <Button variant="ghost" className="justify-start" key={id} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}><Icon size={18} /><span className="nav-label">{label}</span>
        {id === 'tracker' && state.timer && view !== 'tracker' && <span className="mini">{duration(now - state.timer.start)}</span>}</Button>)}</div>
      <div className="connection">
        {desktop && <Button variant="ghost" className="justify-start" aria-pressed={miniOpen} onClick={() => void run(toggleMini)}><PictureInPicture2 size={16} />Mini-Tracker</Button>}
        {state.connection
        ? <Button variant="ghost" onClick={() => void sync()} disabled={syncing} title={syncError || 'Mit ERPNext abgleichen'} className={syncError ? 'justify-start failed' : 'justify-start'}><RefreshCw size={16} />{syncLabel}</Button>
        : <Button variant="ghost" onClick={() => setView('settings')}>Nicht mit ERPNext verbunden</Button>}</div>
    </nav>
    <main>
      {(error || syncError) && <Alert variant="destructive" className="mb-3 flex items-center justify-between"><AlertDescription>{error || syncError}</AlertDescription><Button variant="ghost" size="icon-sm" className="icon" aria-label="Meldung schließen" onClick={() => error ? setError('') : setSyncError('')}><X size={16} /></Button></Alert>}
      {timerError && view === 'tracker' && <Alert variant="destructive" className="mb-3"><AlertDescription>Gemeinsamer Timer: {timerError}</AlertDescription></Alert>}
      {view === 'tracker' && <Tracker {...props} toggle={() => void track()} />}
      {view === 'timesheet' && <Timesheet {...props} />}
      {view === 'reports' && <Reports {...props} />}
      {view === 'settings' && <Settings {...props} />}
    </main>
    {form && <EntryDialog state={state} request={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void sync(); }} />}
    {question && <ConfirmDialog request={question} onClose={() => setQuestion(null)} />}
  </div></TooltipProvider>;
}
