import { t, translateError } from '../i18n';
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
  if (entry.status === 'pending') return [entry.error ? t('Fehler') : t('Ausstehend'), entry.error ? 'bad' : 'wait'];
  if (entry.status === 'uncertain') return [t('Unklar'), 'bad'];
  if (entry.status === 'conflict') return [t('Konflikt'), 'bad'];
  if (entry.status === 'local') return [t('Lokal'), ''];
  if (entry.remote?.workflow) return [entry.remote.workflow, 'ok'];
  return entry.remote?.docstatus === 1 ? [t('Eingereicht'), 'ok'] : entry.remote?.docstatus === 2 ? [t('Storniert'), 'bad'] : [t('Entwurf'), ''];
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
      <div className="what"><strong>{name}</strong><span>{project?.name ?? (entry.project || t('Ohne Projekt'))} · {entry.activity}{entry.task && ` · ${entry.task}`}</span></div>
      <Badge variant="secondary" className={tones[tone]}>{status}</Badge>
      <span className="range">{clock(entry.start)} – {clock(entry.end)}{dayKey(entry.start) !== dayKey(entry.end) && <sup title={t('Endet an einem späteren Tag')}>+1</sup>}</span>
      <b className="time"><DurationInput value={entry.end - entry.start} label={t('Dauer von {name} ändern, {duration}', { name, duration: duration(entry.end - entry.start) })} disabled={!canEdit} run={run} onCommit={ms => saveEntry(entry, { start: entry.start, end: entry.start + ms }, entry.id)} /></b>
      <div className="tools">
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={t('{name} fortsetzen', { name })} disabled={!startable(state, entry)} onClick={() => track(entry)}><Play size={16} /></Button></TooltipTrigger><TooltipContent>{state.timer ? t('Laufenden Timer stoppen und fortsetzen') : t('Fortsetzen')}</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={t('{name} bearbeiten', { name })} disabled={!canEdit} onClick={() => edit({ kind: 'edit', entry })}><Pencil size={16} /></Button></TooltipTrigger><TooltipContent>{t('Bearbeiten')}</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={t('{name} löschen', { name })} disabled={!canEdit} onClick={() => confirm({ title: t('Eintrag löschen?'), action: t('Löschen'),
          text: t(entry.remote ? '„{name}“ ({duration}) wird auch in ERPNext gelöscht.' : '„{name}“ ({duration}) wird gelöscht.', { name, duration: duration(entry.end - entry.start) }), run: () => run(() => deleteEntry(entry.id), true) })}><Trash2 size={16} /></Button></TooltipTrigger><TooltipContent>{t('Löschen')}</TooltipContent></Tooltip>
      </div>
      {(entry.error || stuck) && <div className="problem"><p>{entry.error ? translateError(entry.error) : t('Die Übertragung wurde unterbrochen. Der nächste Abgleich prüft, ob der Eintrag angekommen ist.')}</p>
        {stuck && <div>
          {entry.status === 'conflict' && <Button variant="outline" onClick={() => run(() => acceptServer(entry))}>{t('Serverstand übernehmen')}</Button>}
          {entry.status === 'conflict' && <Button variant="outline" onClick={() => run(() => retryEntry(entry.id), true)}>{t('Erneut versuchen')}</Button>}
          <Button variant="outline" onClick={() => confirm({ title: t('Lokale Fassung verwerfen?'), action: t('Verwerfen'), text: t('Deine lokale Fassung geht verloren. Ist der Eintrag in ERPNext vorhanden, wird er beim nächsten Abgleich von dort geladen.'), run: () => run(() => dropLocal(entry.id), true) })}>{t('Verwerfen')}</Button>
        </div>}
      </div>}
    </li>;
  })}</ul>;
}
