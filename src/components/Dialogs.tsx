import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useState, type FormEvent, type ReactNode } from 'react';
import { errorText, saveEntry, stopTimer, toggleProjectFavorite, type Times } from '../actions';
import { dateInput, dayKey, duration, type AppState, type Entry, type Fields } from '../model';
import { ActivitySelect, ProjectPicker } from './ProjectPicker';
import { SuggestField } from './SuggestField';
import { TaskPicker } from './TaskPicker';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined} className="tockery-dialog"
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
  if (Number.isNaN(start) || Number.isNaN(end)) throw new Error('Bitte Datum als JJJJ-MM-TT und Zeiten als HH:MM angeben.');
  if (from === to) throw new Error('Das Ende muss nach dem Beginn liegen.');
  if (end <= start) { const next = new Date(end); next.setDate(next.getDate() + 1); end = next.getTime(); }
  return { start, end };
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
  let length = '';
  try { const t = resolveTimes(date, from, to, original); length = duration(t.end - t.start); } catch { /* incomplete input */ }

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
  const title = request.kind === 'new' ? 'Zeit nachtragen' : request.kind === 'edit' ? 'Eintrag bearbeiten' : 'Timer abschließen';
  return <Modal title={title} onClose={onClose}><form onSubmit={submit}>
    <Label htmlFor="f-text">Beschreibung</Label>
    <SuggestField id="f-text" state={state} autoFocus multiline value={fields.description} onChange={description => setFields({ ...fields, description })} onPick={setFields} />
    <div className="grid2">
      <div><Label htmlFor="f-project">Projekt</Label><ProjectPicker id="f-project" state={state} value={fields.project} onChange={project => setFields({ ...fields, project, task: fields.project === project ? fields.task : undefined })}
        onToggleFavorite={project => { void toggleProjectFavorite(project).catch(err => setError(errorText(err))); }} /></div>
      <div><Label htmlFor="f-activity">Tätigkeit</Label><ActivitySelect id="f-activity" activities={state.activities} value={fields.activity} onChange={activity => setFields({ ...fields, activity })} /></div>
    </div>
    {state.connection && fields.project && <div className="mt-3">
      <TaskPicker state={state} project={fields.project} value={fields.task} onChange={task => setFields({ ...fields, task })} />
    </div>}
    <div className="grid3">
      <div><Label htmlFor="f-date">Datum</Label><Input id="f-date" type="date" required max={dayKey(Date.now())} value={date} onChange={e => setDate(e.target.value)} /></div>
      <div><Label htmlFor="f-from">Von</Label><Input id="f-from" type="time" required placeholder="HH:MM" value={from} onChange={e => setFrom(e.target.value)} /></div>
      <div><Label htmlFor="f-to">Bis</Label><Input id="f-to" type="time" required placeholder="HH:MM" value={to} onChange={e => setTo(e.target.value)} /></div>
    </div>
    {error && <Alert variant="destructive" className="my-3"><AlertDescription>{error}</AlertDescription></Alert>}
    <footer><span className="muted">{length && `Dauer ${length}`}</span><Button variant="outline" type="button" onClick={onClose}>Abbrechen</Button><Button variant="default" disabled={busy}>{request.kind === 'timer' && request.next ? 'Speichern und wechseln' : 'Speichern'}</Button></footer>
  </form></Modal>;
}

export type ConfirmRequest = { title: string; text: string; action: string; run: () => Promise<unknown> };
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  return <AlertDialog open onOpenChange={open => { if (!open) onClose(); }}>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{request.title}</AlertDialogTitle><AlertDialogDescription>{request.text}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void request.run()}>{request.action}</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
