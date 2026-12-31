import { t, type Language } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { projectColor, type AppState } from './model';
import { store } from './store';

/** The main window owns all data and sends the mini tracker only what it shows. */
export type MiniState = { language: Language; title: string; detail: string; color: string | null; start: number | null };
export function miniState(s: AppState): MiniState {
  const fields = s.timer ?? s.draft;
  const project = s.projects.find(p => p.id === fields.project)?.name || fields.project;
  return {
    language: s.language,
    title: fields.description || project || t('Kein Timer läuft'),
    detail: project ? [fields.description && project, fields.activity].filter(Boolean).join(' · ') : t('Projekt in Tockery wählen'),
    color: fields.project ? projectColor(fields.project) : null, start: s.timer?.start ?? null,
  };
}
export const sendMini = (state: MiniState) => void emitTo('mini', 'mini-state', state).catch(() => {});
export const toggleMini = () => store.update(s => ({ ...s, mini: { ...s.mini, open: !s.mini.open } }));
export const moveMini = (position: [number, number]) => store.update(s => ({ ...s, mini: { ...s.mini, position } }));
export const showMini = () => { const { open, position } = store.get().mini; return invoke('show_mini', { visible: open, position: position ?? null }); };
