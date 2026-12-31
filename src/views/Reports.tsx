import { locale, t } from '../i18n';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { ViewProps } from '../App';
import { dayBounds, dayKey, duration, entriesOf, inRange, projectColor, shiftDay, totalFor, weekDays } from '../model';

export function Reports({ state }: ViewProps) {
  const today = dayKey(Date.now());
  const [anchor, setAnchor] = useState(today);
  const days = weekDays(anchor);
  const all = entriesOf(state);
  const last = dayKey(Math.max(Date.now(), ...all.map(e => e.start)));
  const totals = days.map(day => totalFor(all, day));
  const total = totals.reduce((a, b) => a + b, 0);
  const max = Math.max(...totals, 1);
  const from = dayBounds(days[0])[0], to = dayBounds(days[6])[1];
  const projects = new Map<string, number>();
  for (const e of all) { const ms = e.remote?.docstatus === 2 ? 0 : inRange(e, from, to); if (ms) projects.set(e.project, (projects.get(e.project) ?? 0) + ms); }
  const short = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString(locale(), options);

  return <>
    <header className="bar">
      <Button variant="ghost" size="icon-sm" className="icon" aria-label={t('Vorherige Woche')} onClick={() => setAnchor(shiftDay(anchor, -7))}><ChevronLeft size={18} /></Button>
      <h1>{short(days[0], { day: 'numeric', month: 'short' })} – {short(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}</h1>
      <Button variant="ghost" size="icon-sm" className="icon" aria-label={t('Nächste Woche')} disabled={days[6] >= last} onClick={() => setAnchor(shiftDay(anchor, 7))}><ChevronRight size={18} /></Button>
      <span className="sum">{duration(total)} <small>{t('Std.')}</small></span>
    </header>
    <ol className="week" aria-label={t('Stunden pro Tag')}>{days.map((day, i) => <li key={day} className={day === today ? 'today' : ''}>
      <span>{totals[i] ? duration(totals[i]) : '–'}</span><div><i style={{ height: `${totals[i] / max * 100}%` }} /></div><small>{short(day, { weekday: 'short', day: 'numeric' })}</small></li>)}</ol>
    <h2>{t('Nach Projekt')}</h2>
    {projects.size ? <div className="table-card"><Table><TableBody>{[...projects].sort((a, b) => b[1] - a[1]).map(([id, ms]) => <TableRow key={id}>
      <TableHead scope="row"><i className="dot" style={{ background: projectColor(id) }} />{state.projects.find(p => p.id === id)?.name ?? (id || t('Ohne Projekt'))}</TableHead>
      <TableCell className="share"><i style={{ width: `${ms / total * 100}%`, background: projectColor(id) }} /></TableCell><TableCell>{Math.round(ms / total * 100)} %</TableCell><TableCell><b>{duration(ms)}</b></TableCell></TableRow>)}</TableBody></Table></div>
      : <p className="empty">{t('In dieser Woche ist keine Zeit erfasst.')}</p>}
    {state.timer && days.includes(today) && <p className="muted">{t('Der laufende Timer ist hier noch nicht enthalten.')}</p>}
  </>;
}
