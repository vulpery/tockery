import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { ViewProps } from '../App';
import { EntryList } from '../components/EntryList';
import { dayKey, duration, entriesOf, type Entry } from '../model';

export function Entries(props: ViewProps) {
  const { state, edit } = props;
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(14);
  const needle = query.trim().toLowerCase();
  const names = new Map(state.projects.map(p => [p.id, `${p.name} ${p.customer}`]));
  const days = new Map<string, Entry[]>();
  for (const entry of entriesOf(state).sort((a, b) => b.start - a.start)) {
    if (!`${entry.description} ${entry.activity} ${entry.project} ${entry.task ?? ''} ${names.get(entry.project) ?? ''}`.toLowerCase().includes(needle)) continue;
    const key = dayKey(entry.start);
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return <>
    <header className="bar"><h1>Zeiteinträge</h1>
      <Input className="ml-auto w-56" type="search" aria-label="Einträge durchsuchen" placeholder="Suchen" value={query} onChange={e => setQuery(e.target.value)} />
      <Button variant="outline" onClick={() => edit({ kind: 'new', day: dayKey(Date.now()) })}><Plus size={16} />Nachtragen</Button></header>
    {[...days].slice(0, limit).map(([day, entries]) => <section key={day} className="day">
      <h2>{new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}<span>{duration(entries.reduce((sum, e) => sum + e.end - e.start, 0))}</span></h2>
      <EntryList {...props} entries={entries} /></section>)}
    {!days.size && <p className="empty">{needle ? 'Keine Einträge passen zur Suche.' : 'Noch keine Zeiteinträge. Starte den Timer oder trage eine Zeit nach.'}</p>}
    {days.size > limit && <Button variant="outline" onClick={() => setLimit(limit + 14)}>Ältere Tage anzeigen</Button>}
  </>;
}
