import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pencil, Play, Trash2 } from 'lucide-react';
import { deleteEntry, startTimer } from '../actions';
import { dateInput, dayKey, duration, projectColor, type Entry } from '../model';
import type { ViewProps } from '../App';

const clock = (ms: number) => dateInput(ms).slice(11, 16);
export function EntryList({ entries, state, run, edit, confirm }: { entries: Entry[] } & ViewProps) {
  return <ul className="entries">{[...entries].sort((a, b) => b.start - a.start).map(entry => {
    const project = state.projects.find(p => p.id === entry.project);
    const name = entry.description || entry.activity;
    return <li key={entry.id}>
      <i className="dot" style={{ background: projectColor(entry.project) }} />
      <div className="what"><strong>{name}</strong><span>{project?.name ?? (entry.project || 'Ohne Projekt')} · {entry.activity}</span></div>
      <Badge variant="secondary" >Lokal</Badge>
      <span className="range">{clock(entry.start)} – {clock(entry.end)}{dayKey(entry.start) !== dayKey(entry.end) && <sup title="Endet an einem späteren Tag">+1</sup>}</span>
      <b className="time">{duration(entry.end - entry.start)}</b>
      <div className="tools">
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} fortsetzen`} disabled={!!state.timer || !state.projects.some(p => p.id === entry.project)} onClick={() => run(() => startTimer(entry))}><Play size={16} /></Button></TooltipTrigger><TooltipContent>Fortsetzen</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} bearbeiten`} onClick={() => edit({ kind: 'edit', entry })}><Pencil size={16} /></Button></TooltipTrigger><TooltipContent>Bearbeiten</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="icon" aria-label={`${name} löschen`} onClick={() => confirm({ title: 'Eintrag löschen?', action: 'Löschen',
          text: `„${name}“ (${duration(entry.end - entry.start)}) wird gelöscht.`, run: () => run(() => deleteEntry(entry.id)) })}><Trash2 size={16} /></Button></TooltipTrigger><TooltipContent>Löschen</TooltipContent></Tooltip>
      </div>
    </li>;
  })}</ul>;
}
