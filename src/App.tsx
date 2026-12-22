import { Alert, AlertDescription } from '@/components/ui/alert';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ChartColumn, List, Settings as SettingsIcon, Timer, X } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { errorText, startTimer, stopTimer } from './actions';
import './App.css';
import { ConfirmDialog, EntryDialog, type ConfirmRequest, type FormRequest } from './components/Dialogs';
import { duration, type AppState } from './model';
import { native, store } from './store';
import { Entries } from './views/Entries';
import { Reports } from './views/Reports';
import { Settings } from './views/Settings';
import { Tracker, useNow } from './views/Tracker';

export type ViewProps = {
  state: AppState;
  /** Runs an action, shows its error. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  edit: (request: FormRequest) => void;
  confirm: (request: ConfirmRequest) => void;
};
const views = [['tracker', 'Tracker', Timer], ['entries', 'Zeiteinträge', List], ['reports', 'Auswertung', ChartColumn], ['settings', 'Einstellungen', SettingsIcon]] as const;

export default function App() {
  const state = useSyncExternalStore(store.subscribe, store.get);
  const [loaded, setLoaded] = useState(false);
  const [fatal, setFatal] = useState('');
  const [view, setView] = useState<(typeof views)[number][0]>('tracker');
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormRequest | null>(null);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  const now = useNow(!!state.timer);

  useEffect(() => { store.load().then(() => setLoaded(true), e => setFatal(errorText(e))); }, []);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    try { await action(); setError(''); } catch (e) { setError(errorText(e)); }
  }, []);
  const toggle = useCallback(async (fromTray = false) => {
    const { timer } = store.get();
    try {
      if (timer) { await stopTimer(); } else await startTimer();
      setError('');
    } catch (e) {
      setView('tracker');
      if (timer) setForm({ kind: 'timer', fields: timer, times: { start: timer.start, end: Math.floor(Date.now() / 1000) * 1000 }, reason: errorText(e) });
      else setError(errorText(e));
      if (fromTray) { const window = getCurrentWindow(); await window.show(); await window.setFocus(); }
    }
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const unlisten = native ? listen('toggle-timer', () => void toggle(true)) : undefined;
    return () => { void unlisten?.then(stop => stop()); };
  }, [loaded, toggle]);
  useEffect(() => { document.documentElement.dataset.theme = state.theme; }, [state.theme]);

  if (fatal) return <main className="fatal"><h1>Daten konnten nicht geladen werden</h1><p>{fatal}</p></main>;
  if (!loaded) return null;

  const props: ViewProps = { state, run, edit: setForm, confirm: setQuestion };
  return <TooltipProvider><div className="app">
    <nav aria-label="Hauptnavigation">
      <div className="brand"><img src="/tockery-icon.svg" alt="" />Tockery</div>
      {views.map(([id, label, Icon]) => <Button variant="ghost" className="justify-start" key={id} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}><Icon size={18} />{label}
        {id === 'tracker' && state.timer && view !== 'tracker' && <span className="mini">{duration(now - state.timer.start)}</span>}</Button>)}
      <div className="connection">Lokale Zeiterfassung</div>
    </nav>
    <main>
      {error && <Alert variant="destructive" className="mb-3 flex items-center justify-between"><AlertDescription>{error}</AlertDescription><Button variant="ghost" size="icon-sm" className="icon" aria-label="Meldung schließen" onClick={() => setError('')}><X size={16} /></Button></Alert>}
      {view === 'tracker' && <Tracker {...props} toggle={() => void toggle()} />}
      {view === 'entries' && <Entries {...props} />}
      {view === 'reports' && <Reports {...props} />}
      {view === 'settings' && <Settings {...props} />}
    </main>
    {form && <EntryDialog state={state} request={form} onClose={() => setForm(null)} onSaved={() => setForm(null)} />}
    {question && <ConfirmDialog request={question} onClose={() => setQuestion(null)} />}
  </div></TooltipProvider>;
}
