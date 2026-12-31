import { locale, t } from '../i18n';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { ViewProps } from '../App';
import { EntryList } from '../components/EntryList';
import { dayKey, duration, entriesOf, shiftDay, type Entry } from '../model';
import { billed } from '../timesheets';

export function Entries(props: ViewProps & { now: number }) {
  const { state, edit, now } = props;
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(14);
  const needle = query.trim().toLowerCase();
  const names = new Map(state.projects.map(p => [p.id, `${p.name} ${p.customer}`]));
  const today = dayKey(now);
  const yesterday = shiftDay(today, -1);
  const title = (day: string) => {
    const relative = day === today ? `${t('Heute')}, ` : day === yesterday ? `${t('Gestern')}, ` : '';
    return relative + new Date(`${day}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
  };
  const days = new Map<string, Entry[]>();
  for (const entry of entriesOf(state).sort((a, b) => b.start - a.start)) {
    if (!`${entry.description} ${entry.activity} ${entry.project} ${entry.task ?? ''} ${names.get(entry.project) ?? ''}`.toLowerCase().includes(needle)) continue;
    const key = dayKey(entry.start);
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return <>
    <header className="bar"><h1 className="max-sm:w-full">{t('Zeiteinträge')}</h1>
      <Input className="ml-auto w-56 max-sm:w-0 max-sm:min-w-28 max-sm:flex-1" type="search" aria-label={t('Einträge durchsuchen')} placeholder={t('Suchen')} value={query} onChange={e => setQuery(e.target.value)} />
      <Button variant="outline" onClick={() => edit({ kind: 'new', day: today })}><Plus size={16} />{t('Nachtragen')}</Button></header>
    {[...days].slice(0, limit).map(([day, entries]) => <section key={day} className="day">
      <h2>{title(day)}<span>{duration(billed(entries))}</span></h2>
      <EntryList {...props} entries={entries} /></section>)}
    {!days.size && <p className="empty">{needle ? t('Keine Einträge passen zur Suche.') : state.timer ? t('Der laufende Timer erscheint hier, sobald du ihn stoppst.') : t('Noch keine Zeiteinträge. Starte den Timer oder trage eine Zeit nach.')}</p>}
    {days.size > limit && <Button variant="outline" onClick={() => setLimit(limit + 14)}>{t('Ältere Tage anzeigen')}</Button>}
  </>;
}
