import { locale, t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { dateInput, dayKey, projectColor, type AppState } from './model';

export type TimerNotice = { title: string; text: string; since: string; start: number; color: string };

export function timerNotice(s: AppState, now = Date.now()): TimerNotice | null {
  const { timer } = s;
  if (!timer) return null;
  const project = s.projects.find(p => p.id === timer.project)?.name || timer.project || t('Ohne Projekt');
  const time = dateInput(timer.start).slice(11, 16);
  return {
    title: timer.description || project,
    text: [timer.description && project, timer.activity, timer.task].filter(Boolean).join(' · '),
    since: t('seit {time}', { time: dayKey(timer.start) === dayKey(now) ? time : `${new Date(timer.start).toLocaleDateString(locale())}, ${time}` }),
    start: timer.start,
    color: projectColor(timer.project),
  };
}

let queue: Promise<unknown> = Promise.resolve();
/** Updates the system notification in call order, so a late "show" cannot outlive a "hide". */
export function showTimerNotice(notice: TimerNotice | null) {
  queue = queue.then(() => invoke('timer_notification', { timer: notice })).catch(error => console.warn('Timer-Benachrichtigung:', error));
}
