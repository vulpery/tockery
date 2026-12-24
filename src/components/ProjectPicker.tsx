import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { projectColor, type Project } from '../model';
import { Combobox } from './Combobox';

export function ProjectPicker({ projects, recent, value, onChange, id }: { projects: Project[]; recent: string[]; value: string; onChange: (id: string) => void; id?: string }) {
  const rank = (p: Project) => { const i = recent.indexOf(p.id); return i < 0 ? recent.length : i; };
  const options = [...projects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'))
    .map(p => ({ value: p.id, label: p.name, hint: p.customer, color: projectColor(p.id) }));
  return <Combobox id={id} label="Projekt" options={options} value={value} onChange={onChange} placeholder="Projekt wählen" empty="Kein Projekt gefunden" />;
}

export function ActivitySelect({ activities, value, onChange, id }: { activities: string[]; value: string; onChange: (value: string) => void; id?: string }) {
  const options = value && !activities.includes(value) ? [value, ...activities] : activities;
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id} aria-label="Tätigkeit" className="w-full min-w-0 bg-card dark:bg-card"><SelectValue placeholder="Tätigkeit wählen" /></SelectTrigger>
    <SelectContent position="popper">{options.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
  </Select>;
}
