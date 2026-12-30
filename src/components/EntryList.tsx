import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pencil, Play, Trash2 } from 'lucide-react';
import { deleteEntry, dropLocal, retryEntry, saveEntry, startable } from '../actions';
import { acceptServer } from '../erp';
import { dateInput, dayKey, duration, editable, projectColor, type Entry } from '../model';
import type { ViewProps } from '../App';
import { DurationInput } from './DurationInput';

const clock = (ms: number) => dateInput(ms).slice(11, 16);
const tones: Record<string, string> = { ok: 'text-(--green)', wait: 'text-accent-foreground', bad: 'text-(--danger)' };
function statusOf(entry: Entry): [string, string] {
  if (entry.status === 'pending') return [entry.error ? 'Fehler' : 'Ausstehend', entry.error ? 'bad' : 'wait'];
  if (entry.status === 'uncertain') return ['Unklar', 'bad'];
  if (entry.status === 'conflict') return ['Konflikt', 'bad'];
  if (entry.status === 'local') return ['Lokal', ''];
  if (entry.remote?.workflow) return [entry.remote.workflow, 'ok'];
  return entry.remote?.docstatus === 1 ? ['Eingereicht', 'ok'] : entry.remote?.docstatus === 2 ? ['Storniert', 'bad'] : ['Entwurf', ''];
}

export function EntryList({ entries, state, run, track, edit, confirm }: { entries: Entry[] } & ViewProps) {
  return <ul className="entries">{[...entries].sort((a, b) => b.start - a.start).map(entry => {
    const project = state.projects.find(p => p.id === entry.project);
    const [status, tone] = statusOf(entry);
    const name = entry.description || entry.activity;
    const canEdit = editable(entry, state.profile?.user);
    const stuck = entry.status === 'conflict' || entry.status === 'uncertain';
    return <li key={entry.id}>
      <i className="dot" style={{ background: projectColor(entry.project) }} />
      <div className="what"><strong>{name}</strong><span>{project?.name ?? (entry.project || 'Ohne Projekt')} · {entry.activity}{entry.task && ` · ${entry.task}`}</span></div>
      <Badge variant="secondary" className={tones[tone]}>{status}</Badge>
      <span className="range">{clock(entry.start)} – {clock(entry.end)}{dayKey(entry.start) !== dayKey(entry.end) && <sup title="Endet an einem späteren Tag">+1</sup>}</span>
      <b className="time"><DurationInput value={entry.end - entry.start} label={`Dauer von ${name} ändern, ${duration(entry.end - entry.start)}`} disabled={!canEdit} run={run} onCommit={ms => saveEntry(entry, { start: entry.start, end: entry.start + ms }, entry.id)} /></b>
      <div className="tools">
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} fortsetzen`} disabled={!startable(state, entry)} onClick={() => track(entry)}><Play size={16} /></Button></TooltipTrigger><TooltipContent>{state.timer ? 'Laufenden Timer stoppen und fortsetzen' : 'Fortsetzen'}</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} bearbeiten`} disabled={!canEdit} onClick={() => edit({ kind: 'edit', entry })}><Pencil size={16} /></Button></TooltipTrigger><TooltipContent>Bearbeiten</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} löschen`} disabled={!canEdit} onClick={() => confirm({ title: 'Eintrag löschen?', action: 'Löschen',
          text: `„${name}“ (${duration(entry.end - entry.start)}) wird ${entry.remote ? 'auch in ERPNext ' : ''}gelöscht.`, run: () => run(() => deleteEntry(entry.id), true) })}><Trash2 size={16} /></Button></TooltipTrigger><TooltipContent>Löschen</TooltipContent></Tooltip>
      </div>
      {(entry.error || stuck) && <div className="problem"><p>{entry.error ?? 'Die Übertragung wurde unterbrochen. Der nächste Abgleich prüft, ob der Eintrag angekommen ist.'}</p>
        {stuck && <div>
          {entry.status === 'conflict' && <Button variant="outline" onClick={() => run(() => acceptServer(entry))}>Serverstand übernehmen</Button>}
          {entry.status === 'conflict' && <Button variant="outline" onClick={() => run(() => retryEntry(entry.id), true)}>Erneut versuchen</Button>}
          <Button variant="outline" onClick={() => confirm({ title: 'Lokale Fassung verwerfen?', action: 'Verwerfen', text: 'Deine lokale Fassung geht verloren. Ist der Eintrag in ERPNext vorhanden, wird er beim nächsten Abgleich von dort geladen.', run: () => run(() => dropLocal(entry.id), true) })}>Verwerfen</Button>
        </div>}
      </div>}
    </li>;
  })}</ul>;
}
