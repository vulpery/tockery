import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useState, type FormEvent } from 'react';
import { connectInBrowser, disconnect, errorText } from '../actions';
import type { ViewProps } from '../App';
import { Combobox } from '../components/Combobox';
import { pendingCount, refreshCatalog } from '../erp';
import { sharedTimerEnabled, type AppState } from '../model';
import { setSharedTimerEnabled } from '../sharedTimer';
import { native, store } from '../store';

const zones = Intl.supportedValuesOf('timeZone');
export function Settings({ state, run, confirm }: ViewProps) {
  const [server, setServer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const browserConnection = state.connection && 'clientId' in state.connection ? state.connection : null;

  async function signIn(domain: string) {
    setBusy(true);
    setError('');
    try {
      await connectInBrowser(domain);
      await run(async () => {}, true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void signIn(server);
  }
  const set = (patch: Partial<AppState>) => run(() => store.update(s => ({ ...s, ...patch })));
  const waiting = pendingCount(state);
  return <div className="settings">
    <header className="bar"><h1>Einstellungen</h1></header>
    <Card className="mb-4"><CardHeader><CardTitle>ERPNext</CardTitle></CardHeader><CardContent>
      {state.connection && state.profile ? <>
        <dl><dt>Server</dt><dd>{state.connection.server}</dd><dt>Mitarbeiter</dt><dd>{state.profile.name} ({state.profile.user})</dd><dt>Firma</dt><dd>{state.profile.company}</dd>
          <dt>Stammdaten</dt><dd>{state.projects.length} Projekte, {state.activities.length} Tätigkeiten</dd></dl>
        <div className="actions"><Button variant="outline" disabled={busy} onClick={() => run(refreshCatalog)}>Projekte neu laden</Button>
          {browserConnection && <Button variant="outline" disabled={busy} onClick={() => void signIn(browserConnection.server)}>Erneut im Browser anmelden</Button>}
          <Button variant="outline" disabled={busy} onClick={() => confirm({ title: 'Verbindung trennen?', action: 'Trennen', run: () => run(disconnect),
            text: `Die Zugangsdaten werden aus dem Keyring entfernt.${waiting ? ` ${waiting} noch nicht übertragene Einträge bleiben gespeichert und werden erst übertragen, wenn du dich mit demselben Benutzer wieder verbindest.` : ''}` })}>Verbindung trennen</Button></div>
      </> : <form onSubmit={submit}>
        <p className="muted">Ohne Verbindung bleiben Einträge nur auf diesem Gerät. Bereits lokal erfasste Einträge werden beim Verbinden nicht übertragen.</p>
        <Label htmlFor="s-server">ERPNext-Domain</Label>
        <Input id="s-server" value={server} onChange={e => setServer(e.target.value)} required disabled={busy}
          autoComplete="url" spellCheck={false} placeholder="erp.example.com" />
        <Button variant="default" disabled={busy || !native}>Mit ERPNext anmelden</Button>
        {!native && <p className="muted">Nur in der Desktop-App verfügbar.</p>}
      </form>}
      {state.connection && state.profile && <div className="mt-4">
        <Label htmlFor="s-shared-timer" className="flex items-center gap-2">
          <input id="s-shared-timer" type="checkbox" className="size-4 accent-primary" checked={sharedTimerEnabled(state)}
            disabled={!!state.timer} onChange={event => run(() => setSharedTimerEnabled(event.target.checked))} />
          Laufenden Timer auf anderen Geräten anzeigen
        </Label>
        <p className="muted">Auf jedem Gerät aktivieren. Eure ERPNext-Administration muss den gemeinsamen Timer einmalig einrichten.</p>
      </div>}
      {busy && <p className="muted" role="status">Tockery verbindet sich mit ERPNext. Schließe die Anmeldung im Browser ab, sobald er sich öffnet.</p>}
      {error && <Alert variant="destructive" className="my-3" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <Label htmlFor="s-zone">Zeitzone des ERPNext-Servers</Label>
      <Combobox id="s-zone" label="Zeitzone des ERPNext-Servers" options={zones.map(z => ({ value: z, label: z.replace(/_/g, ' ') }))} value={state.timezone}
        onChange={timezone => set({ timezone })} placeholder="Zeitzone wählen" empty="Keine Zeitzone gefunden" />
      <p className="muted">Muss mit der Zeitzone in den ERPNext-Systemeinstellungen übereinstimmen, sonst verschieben sich die Zeiten.</p>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Darstellung</CardTitle></CardHeader><CardContent><Label htmlFor="s-theme">Farbschema</Label>
      <Select value={state.theme} onValueChange={theme => set({ theme: theme as AppState['theme'] })}>
        <SelectTrigger id="s-theme" className="w-full bg-card dark:bg-card"><SelectValue /></SelectTrigger>
        <SelectContent position="popper"><SelectItem value="light">Hell</SelectItem><SelectItem value="dark">Dunkel</SelectItem><SelectItem value="system">Wie im System</SelectItem></SelectContent>
      </Select></CardContent></Card>
  </div>;
}
