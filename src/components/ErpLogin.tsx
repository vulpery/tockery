import { t } from '../i18n';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useState, type FormEvent } from 'react';
import { connectInBrowser, errorText } from '../actions';
import type { ViewProps } from '../App';
import { native } from '../store';

export function useBrowserSignIn(run: ViewProps['run']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
  return { busy, error, setError, signIn };
}

export function ErpLoginForm({ id, busy, onSubmit }: { id: string; busy: boolean; onSubmit: (domain: string) => void }) {
  const [server, setServer] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(server);
  }
  return <form onSubmit={submit}>
    <Label htmlFor={id}>{t('ERPNext-Domain')}</Label>
    <Input id={id} value={server} onChange={e => setServer(e.target.value)} required disabled={busy}
      autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder={t('erp.example.com')} />
    <Button variant="default" className="mt-3" disabled={busy || !native}>{t('Mit ERPNext anmelden')}</Button>
    {!native && <p className="muted">{t('Nur in der Desktop- und Mobile-App verfügbar.')}</p>}
  </form>;
}

export function SignInStatus({ busy, error }: { busy: boolean; error: string }) {
  return <>
    {busy && <p className="muted" role="status">{t('Tockery verbindet sich mit ERPNext. Schließe die Anmeldung im Browser ab, sobald er sich öffnet.')}</p>}
    {error && <Alert variant="destructive" className="my-3" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
  </>;
}
