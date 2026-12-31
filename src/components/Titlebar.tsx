import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Copy, Minus, Square, X } from 'lucide-react';

/** Window controls on Windows. The strip drags the window, a double click maximizes it. */
export function Titlebar() {
  const [maximized, setMaximized] = useState(false);
  const window = getCurrentWindow();
  useEffect(() => {
    const update = () => void window.isMaximized().then(setMaximized);
    update();
    const unlisten = window.onResized(update);
    return () => { void unlisten.then(stop => stop()); };
  }, []);
  return <div className="titlebar" data-tauri-drag-region>
    <button type="button" tabIndex={-1} aria-label="Minimieren" onClick={() => void window.minimize()}><Minus size={16} /></button>
    <button type="button" tabIndex={-1} aria-label={maximized ? 'Verkleinern' : 'Maximieren'} onClick={() => void window.toggleMaximize()}>{maximized ? <Copy size={13} className="-scale-x-100" /> : <Square size={13} />}</button>
    <button type="button" tabIndex={-1} className="close" aria-label="Fenster schließen" title="Schließen, Tockery läuft im Tray weiter" onClick={() => void window.close()}><X size={17} /></button>
  </div>;
}
