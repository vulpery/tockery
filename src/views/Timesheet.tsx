import { locale, t } from '../i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ViewProps } from '../App';
import { errorText } from '../actions';
import { Combobox } from '../components/Combobox';
import { EntryList } from '../components/EntryList';
import { duration, entriesOf, projectColor, type Entry } from '../model';
import { billed, groupActions, monthProjects, serverDay, serverMonth, sheetGroups, shiftMonth, submitBlocker, submitGroup, type SheetGroup } from '../timesheets';

const NO_PROJECT = '__none__';
const label = (group: SheetGroup) => group.workflow ?? [t('Entwurf'), t('Eingereicht'), t('Storniert')][group.docstatus];

function GroupRow({ group, title, month, project, blocker, running, run, confirm }: { group: SheetGroup; title: string; month: string; project: string; blocker: string | null; running: boolean } & Pick<ViewProps, 'run' | 'confirm'>) {
  const [actions, setActions] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = JSON.stringify([group.key, group.names]);
  useEffect(() => {
    let active = true;
    setActions([]); setError('');
    groupActions(group).then(next => { if (active) setActions(next); }, e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
    // The id covers everything that influences the actions.
  }, [id]);
  const count = group.names.length;
  const shown = (action: string) => group.workflow ? action : t(action);
  const submit = (action: string) => confirm({
    title: `${shown(action)}: ${title}?`, action: shown(action),
    text: [t('{sheets} mit {duration} Stunden. Danach kannst du die Einträge in Tockery voraussichtlich nicht mehr ändern.', { sheets: count === 1 ? t('Ein Timesheet') : `${count} Timesheets`, duration: duration(group.total) }),
      running && t('Der Monat läuft noch, spätere Zeiten kommen in ein Ergänzungs-Timesheet.')].filter(Boolean).join(' '),
    run: async () => { setBusy(true); await run(() => submitGroup(month, project, group.key, action), true); setBusy(false); },
  });
  const hint = group.mixed ? t('Enthält auch andere Projekte oder Monate. Bitte direkt in ERPNext einreichen.') : group.locked ? t('Wartet in ERPNext auf die Freigabe.') : error;
  return <li>
    <Badge variant="secondary">{label(group)}</Badge>
    <div className="what"><strong>{count > 3 ? `${count} Timesheets` : group.names.join(', ')}</strong>{hint && <span>{hint}</span>}</div>
    <b className="time">{duration(group.total)}</b>
    {actions.length > 0 && <div className="actions">{actions.map(action => <Button key={action} variant={actions.length === 1 ? 'default' : 'outline'} disabled={busy || !!blocker} onClick={() => submit(action)}>{shown(action)}</Button>)}</div>}
  </li>;
}

export function Timesheet(props: ViewProps) {
  const { state, run, confirm } = props;
  const today = serverMonth(Date.now(), state.timezone);
  const [month, setMonth] = useState(today);
  const [wanted, setWanted] = useState<string | null>(null);
  const last = serverMonth(Math.max(Date.now(), ...entriesOf(state).map(e => e.start)), state.timezone);
  const projects = monthProjects(state, month);
  const project = projects.find(p => p.id === wanted)?.id ?? projects[0]?.id;
  const name = (id: string) => state.projects.find(p => p.id === id)?.name ?? (id || t('Ohne Projekt'));
  const title = new Date(`${month}-15T12:00:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });

  const entries = project === undefined ? [] : entriesOf(state).filter(e => e.project === project && serverMonth(e.start, state.timezone) === month).sort((a, b) => b.start - a.start);
  const days = new Map<string, Entry[]>();
  for (const entry of entries) { const key = serverDay(entry.start, state.timezone); days.set(key, [...(days.get(key) ?? []), entry]); }
  const groups = project === undefined ? [] : sheetGroups(state, month, project);
  const blocker = project === undefined ? null : submitBlocker(state, month, project);
  const incomplete = state.connection && `${month}-01` < serverDay(Date.now() - 90 * 86400000, state.timezone);

  return <>
    <header className="bar">
      <Button variant="ghost" size="icon-sm" className="icon" aria-label={t('Vorheriger Monat')} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></Button>
      <h1>{title}</h1>
      <Button variant="ghost" size="icon-sm" className="icon" aria-label={t('Nächster Monat')} disabled={month >= last} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></Button>
      <span className="sum">{duration(billed(entries))} <small>{t('Std.')}</small></span>
    </header>
    {incomplete && <p className="muted">{t('Tockery lädt Zeiten der letzten 90 Tage. Ältere Einträge können hier fehlen.')}</p>}
    {project === undefined ? <p className="empty">{t('In diesem Monat ist keine Zeit erfasst.')}</p> : <>
      <div className="mb-4 max-w-sm"><Combobox label={t('Projekt')} placeholder={t('Projekt wählen')} empty={t('Kein Projekt gefunden')} value={project || NO_PROJECT} onChange={id => setWanted(id === NO_PROJECT ? '' : id)}
        options={projects.map(p => ({ value: p.id || NO_PROJECT, label: name(p.id), hint: duration(p.total), color: projectColor(p.id) }))} /></div>
      {groups.length > 0 && <ul className="sheets" aria-label="Timesheets">{groups.map(group => <GroupRow key={group.key} group={group} title={`${name(project)}, ${title}`} month={month} project={project} blocker={blocker} running={month === today} run={run} confirm={confirm} />)}</ul>}
      {blocker && groups.some(g => g.docstatus === 0) && <p className="muted">{t(blocker)}</p>}
      {!state.connection && <p className="muted">{t('Zum Einreichen in den Einstellungen mit ERPNext verbinden.')}</p>}
      {[...days].map(([day, list]) => <section key={day} className="day">
        <h2>{new Date(`${day}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}<span>{duration(billed(list))}</span></h2>
        <EntryList {...props} entries={list} /></section>)}
    </>}
  </>;
}
