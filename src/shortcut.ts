import { t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import type { AppState } from './model';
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
  return shortcut.split('+').map(part => part === 'Super' ? (isMac ? 'Cmd' : 'Win') : part in names ? t(names[part]) : part.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num ')).join(' + ');
}

export type ShortcutAction = 'timer' | 'window';
const fields = { timer: 'shortcut', window: 'windowShortcut' } as const;
const actions = ['timer', 'window'] as const;
export const shortcutOf = (s: AppState, action: ShortcutAction) => s[fields[action]];
const register = (action: ShortcutAction, shortcut: string | null) => invoke('set_shortcut', { action, shortcut });

/** Activates the saved shortcuts. One that is taken does not keep the other from working. */
export async function registerShortcuts() {
  const failed: string[] = [];
  for (const action of actions) {
    const shortcut = shortcutOf(store.get(), action);
    try { await register(action, shortcut); }
    catch (error) { failed.push(`${shortcut && shortcutLabel(shortcut)}: ${error}`); }
  }
  if (failed.length) throw new Error(failed.join('\n'));
}
/** The saved shortcuts would run their action while a new one is recorded. */
export async function pauseShortcuts() {
  for (const action of actions) await register(action, null);
}
export async function saveShortcut(action: ShortcutAction, shortcut: string | null) {
  if (shortcut && actions.some(other => other !== action && shortcutOf(store.get(), other) === shortcut)) throw new Error('Dieses Tastenkürzel verwendest du in Tockery schon.');
  await register(action, shortcut);
  await store.update(s => ({ ...s, [fields[action]]: shortcut }));
}
