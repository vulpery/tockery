import { t } from '../i18n';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { errorText, skipOnboarding } from '../actions';
import type { ViewProps } from '../App';
import { ErpLoginForm, SignInStatus, useBrowserSignIn } from '../components/ErpLogin';

export function Welcome({ run }: Pick<ViewProps, 'run'>) {
  const { busy, error, setError, signIn } = useBrowserSignIn(run);
  return <main className="welcome">
    <Card className="welcome-card"><CardContent>
      <img src="/tockery-icon.svg" alt="" className="welcome-logo" />
      <h1>{t('Willkommen bei Tockery')}</h1>
      <p className="muted">{t('Melde dich mit eurem ERPNext an. Deine Zeiten werden dann als Timesheets übertragen und sind auf all deinen Geräten verfügbar.')}</p>
      <ErpLoginForm id="w-server" busy={busy} onSubmit={domain => void signIn(domain)} />
      <SignInStatus busy={busy} error={error} />
      <div className="welcome-skip">
        <Button variant="ghost" disabled={busy} onClick={() => skipOnboarding().catch(e => setError(errorText(e)))}>{t('Ohne Anmeldung fortfahren')}</Button>
        <p className="muted">{t('Einträge bleiben dann nur auf diesem Gerät. Anmelden kannst du dich jederzeit in den Einstellungen.')}</p>
      </div>
    </CardContent></Card>
  </main>;
}
