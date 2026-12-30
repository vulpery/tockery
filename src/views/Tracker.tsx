import { Button } from '@/components/ui/button';
import { Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { discardTimer, setFields, setTimerDuration, toggleProjectFavorite } from '../actions';
import type { ViewProps } from '../App';
import { DayBand } from '../components/DayBand';
import { DurationInput } from '../components/DurationInput';
import { SuggestField } from '../components/SuggestField';
import { TaskPicker } from '../components/TaskPicker';
import { ActivitySelect, ProjectPicker } from '../components/ProjectPicker';
import { dateInput, dayKey, duration, entriesOf, type AppState, type Fields } from '../model';
import { Entries } from './Entries';

export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), active ? 1000 : 30000); return () => clearInterval(id); }, [active]);
  return now;
}

/** Keeps typing local and writes to disk only after a short pause or on blur. */
function Description({ state, value, onCommit, onPick, onEnter }: { state: AppState; value: string; onPick: (fields: Fields) => void; onCommit: (text: string) => void; onEnter: () => void }) {
  const [text, setText] = useState(value);
  const committed = useRef(value);
  useEffect(() => { if (value !== committed.current) { committed.current = value; setText(value); } }, [value]);
  const commit = () => { if (text !== committed.current) { committed.current = text; onCommit(text); } };
  useEffect(() => { const id = setTimeout(commit, 400); return () => clearTimeout(id); }, [text]);
  return <SuggestField state={state} className="h-12 rounded-none border-0 border-b bg-transparent px-0 text-xl font-semibold shadow-none focus-visible:ring-0 md:text-xl" aria-label="Beschreibung" placeholder="Woran arbeitest du?" value={text} onChange={setText} onBlur={commit}
    onPick={fields => { committed.current = fields.description; setText(fields.description); onPick(fields); }} onEnter={() => { commit(); onEnter(); }} />;
}

export function Tracker(props: ViewProps & { toggle: () => void }) {
  const { state, run, edit, confirm, toggle } = props;
  const { timer } = state;
  const now = useNow(!!timer);
  const today = dayKey(now);
  const fields = timer ?? state.draft;
  const project = state.projects.find(p => p.id === fields.project)?.name ?? fields.project;

  return <>
    <section className={`timer ${timer ? 'on' : ''}`} aria-label="Timer">
      <div className="timer-head">
        {timer?.shared ? <div className="min-w-0">
          <p className="text-sm text-accent-foreground">Gemeinsamer ERPNext-Timer</p>
          <p className="text-xl font-semibold wrap-anywhere">{fields.description || project}</p>
        </div> : <Description state={state} value={fields.description} onPick={picked => run(() => setFields(picked))} onCommit={description => run(() => setFields({ description }))} onEnter={() => { if (!timer) toggle(); }} />}
        <output aria-label="Laufzeit">{timer && !timer.shared ? <DurationInput value={now - timer.start} seconds run={run} onCommit={setTimerDuration} /> : duration(timer ? now - timer.start : 0, true)}</output>
        <Button variant={timer ? 'destructive' : 'default'} className="go h-12 px-5 text-base" onClick={toggle}>{timer ? <><Square size={16} fill="currentColor" />Stoppen</> : <><Play size={16} fill="currentColor" />Starten</>}</Button>
      </div>
      {timer?.shared ? <p className="mt-3">{project}, {fields.activity}{fields.task && `, ${fields.task}`}</p> : <div className="timer-fields">
        <ProjectPicker state={state} value={fields.project} onChange={project => run(() => setFields({ project }))}
          onToggleFavorite={project => run(() => toggleProjectFavorite(project))} />
        <ActivitySelect activities={state.activities} value={fields.activity} onChange={activity => run(() => setFields({ activity }))} />
        {state.connection && fields.project && <div className="timer-task">
          <TaskPicker state={state} project={fields.project} value={fields.task} onChange={task => run(() => setFields({ task }))} />
        </div>}
      </div>}
      {timer && <p className="since">Läuft seit {dayKey(timer.start) !== today && `${new Date(timer.start).toLocaleDateString('de-DE')}, `}{dateInput(timer.start).slice(11, 16)} Uhr
        {!timer.shared && <Button variant="ghost" size="sm" className="ml-1 text-accent-foreground" onClick={() => confirm({ title: 'Timer verwerfen?', text: 'Die laufende Zeit wird nicht gespeichert.', action: 'Verwerfen', run: () => run(discardTimer) })}>Verwerfen</Button>}</p>}
      <DayBand entries={entriesOf(state)} timer={timer} day={today} now={now} onFill={times => edit({ kind: 'new', day: today, times })} />
    </section>
    <Entries {...props} now={now} />
  </>;
}
