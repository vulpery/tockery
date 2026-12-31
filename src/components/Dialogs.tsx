import { t } from '../i18n';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useState, type FormEvent, type ReactNode } from 'react';
import { errorText, saveEntry, stopTimer, toggleProjectFavorite, type Times } from '../actions';
import { CLOCK_TOLERANCE, dateInput, dayKey, duration, entriesOf, overlapping, type AppState, type Entry, type Fields } from '../model';
import { ActivitySelect, ProjectPicker } from './ProjectPicker';
import { DateField } from './DateField';
import { SuggestField } from './SuggestField';
import { TaskPicker } from './TaskPicker';
import { TimeField } from './TimeField';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined} className="tockery-dialog"
      onInteractOutside={e => { if ((e.target as HTMLElement).closest('.titlebar')) e.preventDefault(); }}
      onEscapeKeyDown={e => { if ((e.target as HTMLElement).getAttribute('aria-controls') && (e.target as HTMLElement).ariaAutoComplete) e.preventDefault(); }}>
      <DialogTitle>{title}</DialogTitle>{children}
    </DialogContent>
  </Dialog>;
}

export type FormRequest = { kind: 'new'; day: string; times?: Times } | { kind: 'edit'; entry: Entry } | { kind: 'timer'; fields: Fields; times: Times; reason: string; next?: Fields };

const clock = (ms: number) => dateInput(ms).slice(11, 16);
/** Combine the inputs; untouched values keep their seconds, an earlier end means the next day. */
export function resolveTimes(date: string, from: string, to: string, original?: Times): Times {
  const sameDay = original && dayKey(original.start) === date;
  const parse = (time: string) => /^\d{1,2}:\d{2}$/.test(time) && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T${time.padStart(5, '0')}:00`).getTime() : NaN;
  const start = sameDay && clock(original.start) === from ? original.start : parse(from);
  if (sameDay && clock(original.end) === to) return { start, end: original.end };
  let end = parse(to);
  if (Number.isNaN(start) || Number.isNaN(end)) throw new Error('Bitte Zeiten wie 9:30 oder 930 angeben.');
  if (from === to) throw new Error('Das Ende muss nach dem Beginn liegen.');
  if (end <= start) { const next = new Date(end); next.setDate(next.getDate() + 1); end = next.getTime(); }
  return { start, end };
}

/** Unusual times are allowed, but often a typo. */
function timeHints(state: AppState, request: FormRequest, times: Times): string[] {
  const now = Date.now(), hints: string[] = [];
  const others = overlapping(entriesOf(state), times, request.kind === 'edit' ? request.entry.id : undefined);
  const names = others.slice(0, 2).map(e => `„${e.description || e.activity}“ (${clock(e.start)} – ${clock(e.end)})`).join(', ');
  if (others.length > 2) hints.push(t('Überschneidet sich mit {names} und {count} weiteren.', { names, count: others.length - 2 }));
  else if (others.length) hints.push(t('Überschneidet sich mit {names}.', { names }));
  if (request.kind !== 'timer' && state.timer && times.end > state.timer.start && times.start < now) hints.push(t('Überschneidet sich mit dem laufenden Timer.'));
  if (times.end > now + CLOCK_TOLERANCE) hints.push(t('Liegt in der Zukunft.'));
  if (hints.length && state.connection) hints.push(t('ERPNext kann das je nach Einstellung ablehnen.'));
  return hints;
}

export function EntryDialog({ state, request, onClose, onSaved }: { state: AppState; request: FormRequest; onClose: () => void; onSaved: () => void }) {
  const original = request.kind === 'edit' ? request.entry : request.times;
  const source = request.kind === 'edit' ? request.entry : request.kind === 'timer' ? request.fields : { ...state.draft, description: '' };
  const [fields, setFields] = useState<Fields>({ project: source.project, activity: source.activity, description: source.description, task: source.task });
  const [date, setDate] = useState(original ? dayKey(original.start) : request.kind === 'new' ? request.day : '');
  const [from, setFrom] = useState(original ? clock(original.start) : '');
  const [to, setTo] = useState(original ? clock(original.end) : '');
  const [error, setError] = useState(request.kind === 'timer' ? request.reason : '');
  const [busy, setBusy] = useState(false);
  let length = '', hints: string[] = [];
  try { const times = resolveTimes(date, from, to, original); length = duration(times.end - times.start); hints = timeHints(state, request, times); } catch { /* incomplete input */ }

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const times = resolveTimes(date, from, to, original);
      const clean = { ...fields, description: fields.description.trim() };
      if (request.kind === 'timer') await stopTimer({ ...clean, ...times }, request.next);
      else await saveEntry(clean, times, request.kind === 'edit' ? request.entry.id : undefined);
      onSaved();
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }
  const title = request.kind === 'new' ? t('Zeit nachtragen') : request.kind === 'edit' ? t('Eintrag bearbeiten') : t('Timer abschließen');
  return <Modal title={title} onClose={onClose}><form onSubmit={submit}>
    <Label htmlFor="f-text">{t('Beschreibung')}</Label>
    <SuggestField id="f-text" state={state} autoFocus multiline value={fields.description} onChange={description => setFields({ ...fields, description })} onPick={setFields} />
    <div className="grid2">
      <div><Label htmlFor="f-project">{t('Projekt')}</Label><ProjectPicker id="f-project" state={state} value={fields.project} onChange={project => setFields({ ...fields, project, task: fields.project === project ? fields.task : undefined })}
        onToggleFavorite={project => { void toggleProjectFavorite(project).catch(err => setError(errorText(err))); }} /></div>
      <div><Label htmlFor="f-activity">{t('Tätigkeit')}</Label><ActivitySelect id="f-activity" activities={state.activities} value={fields.activity} onChange={activity => setFields({ ...fields, activity })} /></div>
    </div>
    {state.connection && fields.project && <div className="mt-3">
      <TaskPicker state={state} project={fields.project} value={fields.task} onChange={task => setFields({ ...fields, task })} />
    </div>}
    <div className="grid3">
      <div><Label htmlFor="f-date">{t('Datum')}</Label><DateField id="f-date" value={date} onChange={setDate} /></div>
      <div><Label htmlFor="f-from">{t('Von')}</Label><TimeField id="f-from" label={t('Von')} value={from} onChange={setFrom} /></div>
      <div><Label htmlFor="f-to">{t('Bis')}</Label><TimeField id="f-to" label={t('Bis')} value={to} onChange={setTo} /></div>
    </div>
    <div role="status">{hints.length > 0 && <Alert className="my-3"><AlertDescription>{hints.join(' ')}</AlertDescription></Alert>}</div>
    {error && <Alert variant="destructive" className="my-3"><AlertDescription>{error}</AlertDescription></Alert>}
    <footer><span className="muted">{length && t('Dauer {length}', { length })}</span><Button variant="outline" type="button" onClick={onClose}>{t('Abbrechen')}</Button><Button variant="default" disabled={busy}>{request.kind === 'timer' && request.next ? t('Speichern und wechseln') : t('Speichern')}</Button></footer>
  </form></Modal>;
}

export type ConfirmRequest = { title: string; text: string; action: string; run: () => Promise<unknown> };
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  return <AlertDialog open onOpenChange={open => { if (!open) onClose(); }}>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{request.title}</AlertDialogTitle><AlertDialogDescription>{request.text}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>{t('Abbrechen')}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void request.run()}>{request.action}</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
