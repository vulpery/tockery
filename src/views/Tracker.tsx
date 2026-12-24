import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, Play, Plus, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { discardTimer, setFields, toggleProjectFavorite } from '../actions';
import type { ViewProps } from '../App';
import { EntryList } from '../components/EntryList';
import { TaskPicker } from '../components/TaskPicker';
import { ActivitySelect, ProjectPicker } from '../components/ProjectPicker';
import { dateInput, dayBounds, dayKey, duration, entriesOf, inRange, shiftDay, totalFor } from '../model';

export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), active ? 1000 : 30000); return () => clearInterval(id); }, [active]);
  return now;
}

/** Keeps typing local and writes to disk only after a short pause or on blur. */
function Description({ value, onCommit, onEnter }: { value: string; onCommit: (text: string) => void; onEnter: () => void }) {
  const [text, setText] = useState(value);
  const committed = useRef(value);
  useEffect(() => { if (value !== committed.current) { committed.current = value; setText(value); } }, [value]);
  const commit = () => { if (text !== committed.current) { committed.current = text; onCommit(text); } };
  useEffect(() => { const id = setTimeout(commit, 400); return () => clearTimeout(id); }, [text]);
  return <Input className="description" aria-label="Beschreibung" placeholder="Woran arbeitest du?" value={text} onChange={e => setText(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') { commit(); onEnter(); } }} />;
}

export function Tracker(props: ViewProps & { toggle: () => void }) {
  const { state, run, edit, confirm, toggle } = props;
  const { timer } = state;
  const now = useNow(!!timer);
  const today = dayKey(now);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const [start, end] = dayBounds(day);
  const all = entriesOf(state);
  const entries = all.filter(e => inRange(e, start, end) > 0);
  const running = timer ? inRange({ start: timer.start, end: now }, start, end) : 0;
  const fields = timer ?? state.draft;
  const go = (delta: number) => { const next = shiftDay(day, delta); setPicked(next === today ? null : next); };

  return <>
    <section className={`timer ${timer ? 'on' : ''}`} aria-label="Timer">
      {timer?.shared ? <div className="mb-3">
        <p className="text-sm text-accent-foreground">Gemeinsamer ERPNext-Timer</p>
        <p>{fields.description || state.projects.find(p => p.id === fields.project)?.name || fields.project}</p>
      </div> : <Description value={fields.description} onCommit={description => run(() => setFields({ description }))} onEnter={() => { if (!timer) toggle(); }} />}
      <div className="timer-row">
        {timer?.shared ? <span>{state.projects.find(p => p.id === fields.project)?.name ?? fields.project}</span> : <ProjectPicker state={state} value={fields.project} onChange={project => run(() => setFields({ project }))}
          onToggleFavorite={project => run(() => toggleProjectFavorite(project))} />}
        {timer?.shared ? <span>{fields.activity}{fields.task && ` · ${fields.task}`}</span> : <ActivitySelect activities={state.activities} value={fields.activity} onChange={activity => run(() => setFields({ activity }))} />}
        <output aria-label="Laufzeit">{duration(timer ? now - timer.start : 0, true)}</output>
        <Button variant={timer ? "destructive" : "default"} className="go" onClick={toggle}>{timer ? <><Square size={16} fill="currentColor" />Stoppen</> : <><Play size={16} fill="currentColor" />Starten</>}</Button>
      </div>
      {state.connection && fields.project && !timer?.shared && <div className="mt-3 max-w-sm">
        <TaskPicker state={state} project={fields.project} value={fields.task} onChange={task => run(() => setFields({ task }))} />
      </div>}
      {timer && <p className="since">Läuft seit {dayKey(timer.start) !== today && `${new Date(timer.start).toLocaleDateString('de-DE')}, `}{dateInput(timer.start).slice(11, 16)} Uhr
        {!timer.shared && <Button variant="outline" className="link" onClick={() => confirm({ title: 'Timer verwerfen?', text: 'Die laufende Zeit wird nicht gespeichert.', action: 'Verwerfen', run: () => run(discardTimer) })}>Verwerfen</Button>}</p>}
    </section>
    <header className="bar">
      <Button variant="ghost" size="icon-sm" className="icon" aria-label="Vorheriger Tag" onClick={() => go(-1)}><ChevronLeft size={18} /></Button>
      <h1>{day === today ? 'Heute' : new Date(start).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
      <Button variant="ghost" size="icon-sm" className="icon" aria-label="Nächster Tag" disabled={day >= today} onClick={() => go(1)}><ChevronRight size={18} /></Button>
      <span className="sum">{duration(totalFor(all, day) + running)} <small>Std.</small></span>
      <Button variant="outline" onClick={() => edit({ kind: 'new', day })}><Plus size={16} />Nachtragen</Button>
    </header>
    {entries.length ? <EntryList {...props} entries={entries} /> : <p className="empty">{running ? 'Der laufende Timer erscheint hier, sobald du ihn stoppst.' : 'Für diesen Tag ist noch keine Zeit erfasst.'}</p>}
  </>;
}
