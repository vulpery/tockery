import { setLanguage, t } from '../i18n';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Maximize2, Play, Square, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import '../App.css';
import type { MiniState } from '../mini';
import { duration } from '../model';
import { useNow } from './Tracker';

const send = (event: string, payload?: unknown) => void emitTo('main', event, payload);

/** Content of the small always-on-top window. */
export function MiniTracker() {
  const [state, setState] = useState<MiniState | null>(null);
  const start = state?.start ?? null;
  const now = useNow(start !== null);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const listeners = [
      listen<MiniState>('mini-state', ({ payload }) => { setLanguage(payload.language); setState(payload); }),
      getCurrentWindow().onMoved(({ payload }) => { clearTimeout(timeout); timeout = setTimeout(() => send('mini-moved', [payload.x, payload.y]), 400); }),
    ];
    void listeners[0].then(() => send('mini-ready'));
    return () => { clearTimeout(timeout); for (const listener of listeners) void listener.then(stop => stop()); };
  }, []);
  if (!state) return null;
  return <main className="mini-tracker" data-tauri-drag-region>
    <button type="button" className={`mini-go ${start === null ? '' : 'on'}`} aria-label={start === null ? t('Timer starten') : t('Timer stoppen')} title={start === null ? t('Starten') : t('Stoppen')} onClick={() => send('toggle-timer')}>
      {start === null ? <Play size={18} fill="currentColor" /> : <Square size={16} fill="currentColor" />}</button>
    <div className="mini-text" data-tauri-drag-region title={`${state.title}\n${state.detail}`}>
      <strong data-tauri-drag-region>{state.title}</strong>
      <span data-tauri-drag-region>{state.color && <i className="dot" style={{ background: state.color }} />}{state.detail}</span>
    </div>
    {start !== null && <time data-tauri-drag-region>{duration(now - start, true)}</time>}
    <div className="mini-tools">
      <button type="button" aria-label={t('Mini-Tracker schließen')} title={t('Schließen')} onClick={() => send('mini-window')}><X size={14} /></button>
      <button type="button" aria-label={t('Tockery öffnen')} title={t('Tockery öffnen')} onClick={() => send('show-main')}><Maximize2 size={13} /></button>
    </div>
  </main>;
}
