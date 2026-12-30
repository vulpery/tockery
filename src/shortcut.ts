import { invoke } from '@tauri-apps/api/core';
import { store } from './store';

type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;
const mac = () => /Macintosh/.test(navigator.userAgent);
const names: Record<string, string> = { Control: 'Strg', Alt: 'Alt', Shift: 'Umschalt', Space: 'Leertaste', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Bild ↑', PageDown: 'Bild ↓', Home: 'Pos1', End: 'Ende', Insert: 'Einfg', Delete: 'Entf' };

/** Reads a shortcut from a key press, or null while it is incomplete. */
export function readShortcut(e: Keys, isMac = mac()): string | null {
  // Windows and Linux register letters by layout, so Y and Z must follow the printed key.
  const code = !isMac && /^Key/.test(e.code) && /^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : e.code;
  if (!/^(Key[A-Z]|Digit\d|F\d{1,2}|Numpad\d)$/.test(code) && !(code in names)) return null;
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return null;
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', code].filter(Boolean).join('+');
}
export function shortcutLabel(shortcut: string, isMac = mac()): string {
  return shortcut.split('+').map(part => part === 'Super' ? (isMac ? 'Cmd' : 'Win') : names[part] ?? part.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num ')).join(' + ');
}

export const registerShortcut = (shortcut: string | null) => invoke('set_shortcut', { shortcut });
export async function saveShortcut(shortcut: string | null) {
  await registerShortcut(shortcut);
  await store.update(s => ({ ...s, shortcut }));
}
