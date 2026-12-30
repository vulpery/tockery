import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { errorText } from '../actions';
import type { AppState } from '../model';
import { readShortcut, registerShortcut, saveShortcut, shortcutLabel } from '../shortcut';

function ShortcutField({ shortcut }: { shortcut: string | null }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  // The current shortcut would toggle the timer while a new one is recorded.
  const record = () => { setRecording(true); setError(''); void registerShortcut(null).catch(() => {}); };
  const cancel = () => { if (recording) { setRecording(false); registerShortcut(shortcut).catch(e => setError(errorText(e))); } };
  const save = (next: string | null) => {
    setRecording(false); setError('');
    saveShortcut(next).catch(e => { setError(errorText(e)); void registerShortcut(shortcut).catch(() => {}); });
  };
  return <>
    <Label htmlFor="s-shortcut">Timer starten und stoppen</Label>
    <div className="actions">
      <Button id="s-shortcut" variant="outline" className="min-w-52" aria-pressed={recording} aria-describedby="s-shortcut-hint" onClick={() => recording ? cancel() : record()} onBlur={cancel}
        onKeyDown={e => {
          if (!recording) return;
          if (e.key === 'Tab') return;
          e.preventDefault();
          if (e.key === 'Escape') { cancel(); return; }
          const next = readShortcut(e.nativeEvent);
          if (next) save(next);
        }}>{recording ? 'Tasten drücken …' : shortcut ? shortcutLabel(shortcut) : 'Tastenkürzel festlegen'}</Button>
      {shortcut && !recording && <Button variant="ghost" onClick={() => save(null)}>Entfernen</Button>}
    </div>
    <p className="muted" id="s-shortcut-hint">Funktioniert auch, wenn Tockery im Hintergrund läuft. Mindestens Strg, Alt oder {/Macintosh/.test(navigator.userAgent) ? 'Cmd' : 'Win'} mit einer weiteren Taste, zum Beispiel Strg + Alt + T.</p>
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
      Tockery beim Anmelden starten
    </Label>
    <p className="muted">Startet unauffällig im Tray, ohne das Fenster zu öffnen.</p>
    {error && <p className="problem" role="alert">{error}</p>}
  </div>;
}

export function DesktopSettings({ state }: { state: AppState }) {
  return <Card className="mb-4"><CardHeader><CardTitle>Desktop</CardTitle></CardHeader><CardContent>
    <AutostartField />
    <ShortcutField shortcut={state.shortcut} />
  </CardContent></Card>;
}
