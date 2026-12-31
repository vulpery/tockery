import { t, type Language } from '../i18n';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { disconnect } from '../actions';
import type { ViewProps } from '../App';
import { Combobox } from '../components/Combobox';
import { DesktopSettings } from '../components/DesktopSettings';
import { ErpLoginForm, SignInStatus, useBrowserSignIn } from '../components/ErpLogin';
import { pendingCount, refreshCatalog } from '../erp';
import { sharedTimerEnabled, type AppState } from '../model';
import { setSharedTimerEnabled } from '../sharedTimer';
import { desktop, store } from '../store';

const zones = Intl.supportedValuesOf('timeZone');
export function Settings({ state, run, confirm }: ViewProps) {
  const { busy, error, signIn } = useBrowserSignIn(run);
  const browserConnection = state.connection && 'clientId' in state.connection ? state.connection : null;
  const set = (patch: Partial<AppState>) => run(() => store.update(s => ({ ...s, ...patch })));
  const waiting = pendingCount(state);
  return <div className="settings">
    <header className="bar"><h1>{t('Einstellungen')}</h1></header>
    <Card className="mb-4"><CardHeader><CardTitle>ERPNext</CardTitle></CardHeader><CardContent>
      {state.connection && state.profile ? <>
        <dl><dt>Server</dt><dd>{state.connection.server}</dd><dt>{t('Mitarbeiter')}</dt><dd>{state.profile.name} ({state.profile.user})</dd><dt>{t('Firma')}</dt><dd>{state.profile.company}</dd>
          <dt>{t('Stammdaten')}</dt><dd>{t('{projects} Projekte, {activities} Tätigkeiten', { projects: state.projects.length, activities: state.activities.length })}</dd></dl>
        <div className="actions"><Button variant="outline" disabled={busy} onClick={() => run(refreshCatalog)}>{t('Projekte neu laden')}</Button>
          {browserConnection && <Button variant="outline" disabled={busy} onClick={() => void signIn(browserConnection.server)}>{t('Erneut im Browser anmelden')}</Button>}
          <Button variant="outline" disabled={busy} onClick={() => confirm({ title: t('Verbindung trennen?'), action: t('Trennen'), run: () => run(disconnect),
            text: [t('Die Zugangsdaten werden aus dem Keyring entfernt.'), waiting && t('{count} noch nicht übertragene Einträge bleiben gespeichert und werden erst übertragen, wenn du dich mit demselben Benutzer wieder verbindest.', { count: waiting })].filter(Boolean).join(' ') })}>{t('Verbindung trennen')}</Button></div>
      </> : <>
        <p className="muted">{t('Ohne Verbindung bleiben Einträge nur auf diesem Gerät. Bereits lokal erfasste Einträge werden beim Verbinden nicht übertragen.')}</p>
        <ErpLoginForm id="s-server" busy={busy} onSubmit={domain => void signIn(domain)} />
      </>}
      {state.connection && state.profile && <div className="mt-4">
        <Label htmlFor="s-shared-timer" className="flex items-center gap-2">
          <input id="s-shared-timer" type="checkbox" className="size-4 accent-primary" checked={sharedTimerEnabled(state)}
            disabled={!!state.timer} onChange={event => run(() => setSharedTimerEnabled(event.target.checked))} />
          {t('Laufenden Timer auf anderen Geräten anzeigen')}
        </Label>
        <p className="muted">{t('Auf jedem Gerät aktivieren. Starten und Stoppen erfordern dann eine Verbindung zu ERPNext.')}</p>
      </div>}
      <SignInStatus busy={busy} error={error} />
      <Label htmlFor="s-zone">{t('Zeitzone des ERPNext-Servers')}</Label>
      <Combobox id="s-zone" label={t('Zeitzone des ERPNext-Servers')} options={zones.map(z => ({ value: z, label: z.replace(/_/g, ' ') }))} value={state.timezone}
        onChange={timezone => set({ timezone })} placeholder={t('Zeitzone wählen')} empty={t('Keine Zeitzone gefunden')} />
      <p className="muted">{t('Muss mit der Zeitzone in den ERPNext-Systemeinstellungen übereinstimmen, sonst verschieben sich die Zeiten.')}</p>
    </CardContent></Card>
    {desktop && <DesktopSettings state={state} />}
    <Card><CardHeader><CardTitle>{t('Darstellung')}</CardTitle></CardHeader><CardContent><Label htmlFor="s-theme">{t('Farbschema')}</Label>
      <Select value={state.theme} onValueChange={theme => set({ theme: theme as AppState['theme'] })}>
        <SelectTrigger id="s-theme" className="w-full bg-card dark:bg-card"><SelectValue /></SelectTrigger>
        <SelectContent position="popper"><SelectItem value="light">{t('Hell')}</SelectItem><SelectItem value="dark">{t('Dunkel')}</SelectItem><SelectItem value="system">{t('Wie im System')}</SelectItem></SelectContent>
      </Select>
      <Label htmlFor="s-language">{t('Sprache')}</Label>
      <Select value={state.language} onValueChange={language => set({ language: language as Language })}>
        <SelectTrigger id="s-language" className="w-full bg-card dark:bg-card"><SelectValue /></SelectTrigger>
        <SelectContent position="popper"><SelectItem value="system">{t('Wie im System')}</SelectItem><SelectItem value="de">Deutsch</SelectItem><SelectItem value="en">English</SelectItem></SelectContent>
      </Select></CardContent></Card>
  </div>;
}
