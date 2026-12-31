import { t } from '../i18n';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { errorText } from '../actions';
import type { AppState } from '../model';
import { pauseShortcuts, readShortcut, registerShortcuts, saveShortcut, shortcutLabel, type ShortcutAction } from '../shortcut';

function ShortcutField({ action, label, shortcut }: { action: ShortcutAction; label: string; shortcut: string | null }) {
  const id = `s-shortcut-${action}`;
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const record = () => { setRecording(true); setError(''); void pauseShortcuts().catch(() => {}); };
  const cancel = () => { if (recording) { setRecording(false); registerShortcuts().catch(e => setError(errorText(e))); } };
  const save = async (next: string | null) => {
    setRecording(false); setError('');
    try { await saveShortcut(action, next); } catch (e) { setError(errorText(e)); }
    await registerShortcuts().catch(e => setError(current => current || errorText(e)));
  };
  return <>
    <Label htmlFor={id}>{label}</Label>
    <div className="actions">
      <Button id={id} variant="outline" className="min-w-52" aria-pressed={recording} aria-describedby="s-shortcut-hint" onClick={() => recording ? cancel() : record()} onBlur={cancel}
        onKeyDown={e => {
          if (!recording) return;
          if (e.key === 'Tab') return;
          e.preventDefault();
          if (e.key === 'Escape') { cancel(); return; }
          const next = readShortcut(e.nativeEvent);
          if (next) void save(next);
        }}>{recording ? t('Tasten drücken …') : shortcut ? shortcutLabel(shortcut) : t('Tastenkürzel festlegen')}</Button>
      {shortcut && !recording && <Button variant="ghost" aria-label={t('{label}: Tastenkürzel entfernen', { label })} onClick={() => void save(null)}>{t('Entfernen')}</Button>}
    </div>
    {error && <p className="problem" role="alert">{error}</p>}
  </>;
}

function AutostartField() {
  // The system owns this setting, so it is read instead of stored.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const apply = (next: boolean | null) => invoke<boolean>('autostart', { enabled: next }).then(value => { setEnabled(!!value); setError(''); }, e => { setEnabled(current => current ?? false); setError(errorText(e)); });
  useEffect(() => { void apply(null); }, []);
  return <div className="mb-4">
    <Label htmlFor="s-autostart" className="flex items-center gap-2">
      <input id="s-autostart" type="checkbox" className="size-4 accent-primary" checked={enabled ?? false} disabled={enabled === null} onChange={e => void apply(e.target.checked)} />
      {t('Tockery beim Anmelden starten')}
    </Label>
    <p className="muted">{t('Startet unauffällig im Tray, ohne das Fenster zu öffnen.')}</p>
    {error && <p className="problem" role="alert">{error}</p>}
  </div>;
}

export function DesktopSettings({ state }: { state: AppState }) {
  return <Card className="mb-4"><CardHeader><CardTitle>Desktop</CardTitle></CardHeader><CardContent>
    <AutostartField />
    <h3 className="mt-5 font-semibold">{t('Systemweite Tastenkürzel')}</h3>
    <ShortcutField action="timer" label={t('Timer starten und stoppen')} shortcut={state.shortcut} />
    <ShortcutField action="window" label={t('Tockery ein- und ausblenden')} shortcut={state.windowShortcut} />
    <p className="muted" id="s-shortcut-hint">{t('Funktionieren auch, wenn Tockery im Hintergrund läuft. Mindestens Strg, Alt oder {key} mit einer weiteren Taste, zum Beispiel Strg + Alt + T.', { key: /Macintosh/.test(navigator.userAgent) ? 'Cmd' : 'Win' })}</p>
  </CardContent></Card>;
}
