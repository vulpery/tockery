import { locale, t } from '../i18n';
import { useEffect, useId, useState } from 'react';
import { Label } from '@/components/ui/label';
import { listProjectTasks } from '../erp';
import { scopeOf, type AppState } from '../model';
import { store } from '../store';
import { Combobox, type Option } from './Combobox';

type Result = { key: string; options: Option[]; failed?: boolean };

export function TaskPicker({ state, project, value, onChange }: {
  state: AppState;
  project: string;
  value?: string;
  onChange: (task?: string) => void;
}) {
  const id = useId();
  const scope = scopeOf(state);
  const key = JSON.stringify([scope, project]);
  const [result, setResult] = useState<Result>();

  useEffect(() => {
    const current = store.get();
    if (!current.connection || scopeOf(current) !== scope) return;
    let active = true;
    void listProjectTasks(current.connection, project).then(tasks => {
      if (!active) return;
      const options = tasks.map(task => ({ value: task.name, label: task.subject || task.name, hint: task.name }))
        .sort((a, b) => a.label.localeCompare(b.label, locale()));
      setResult({ key, options });
    }, () => {
      if (active) setResult({ key, options: [], failed: true });
    });
    return () => { active = false; };
  }, [scope, project, key]);

  const loaded = result?.key === key ? result : undefined;
  const options = [{ value: '', label: t('Ohne Aufgabe') }, ...(loaded?.options ?? [])];

  return <>
    <Label htmlFor={id} className="mb-1">{t('Aufgabe')} <span className="text-muted-foreground">(optional)</span></Label>
    <Combobox id={id} label={t('Aufgabe')} options={options} value={value ?? ''} onChange={task => onChange(task || undefined)}
      placeholder={t(t('Ohne Aufgabe'))} empty={t('Keine passende Aufgabe gefunden')} />
    {!loaded && <p className="mt-1 text-xs text-muted-foreground" role="status">{t('Aufgaben werden geladen …')}</p>}
    {loaded?.failed && <p className="mt-1 text-xs text-muted-foreground" role="status">{t('Aufgaben konnten nicht geladen werden. Zeiten können weiterhin erfasst werden.')}</p>}
  </>;
}
