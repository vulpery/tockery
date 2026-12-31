import { german, t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { duration, recentTasks, type AppState, type Fields } from './model';
import { timerNotice } from './timerNotification';

const short = (text: string, length = 60) => text.length > length ? `${text.slice(0, length - 1)}…` : text;
const projectName = (s: AppState, id: string) => s.projects.find(p => p.id === id)?.name || id;

/** What the tray menu shows. `tasks` are the activities behind the recent items. */
export function trayModel(s: AppState): { running: string | null; recent: string[]; tasks: Fields[] } {
  const { timer } = s;
  const notice = timerNotice(s);
  const tasks = recentTasks(s, '', 6)
    .filter(t => !timer || t.description !== timer.description || t.project !== timer.project || t.activity !== timer.activity || t.task !== timer.task).slice(0, 5);
  return { running: notice && `${short(notice.title)}, ${notice.since}`, tasks, recent: tasks.map(t => `${short(t.description, 40)} · ${short(projectName(s, t.project), 30)}`) };
}
export function trayTooltip(s: AppState, now: number): string {
  return s.timer ? `${short(s.timer.description || projectName(s, s.timer.project) || t('Timer läuft'))} · ${duration(now - s.timer.start)}` : t('Tockery · Kein Timer läuft');
}

const send = (command: string, args: Record<string, unknown>) => void invoke(command, args).catch(error => console.warn('Tray:', error));
export const updateTray = (running: string | null, recent: string[], mini: boolean) => send('update_tray', { model: { running, recent, mini, german: german() } });
export const updateTrayTooltip = (text: string) => send('tray_tooltip', { text });
