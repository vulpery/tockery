import { locale, t } from '../i18n';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Star } from 'lucide-react';
import { projectColor, scopeOf, type AppState } from '../model';
import { Combobox } from './Combobox';

type ProjectPickerProps = {
  state: AppState;
  value: string;
  onChange: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  id?: string;
};

export function ProjectPicker({ state, value, onChange, onToggleFavorite, id }: ProjectPickerProps) {
  const favorites = new Set(state.favoriteProjects[scopeOf(state)] ?? []);
  const recent = state.recentProjects;
  const rank = (project: string) => {
    const index = recent.indexOf(project);
    return index < 0 ? recent.length : index;
  };
  const options = [...state.projects].sort((a, b) =>
    Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, locale())
  ).map(p => ({ value: p.id, label: p.name, hint: p.customer, color: projectColor(p.id), favorite: favorites.has(p.id) }));
  const selected = options.find(option => option.value === value);
  const favorite = favorites.has(value);

  return <div className="flex min-w-0 items-center gap-1">
    <div className="min-w-0 flex-1">
      <Combobox id={id} label={t('Projekt')} options={options} value={value} onChange={onChange} placeholder={t('Projekt wählen')} empty={t('Kein Projekt gefunden')} />
    </div>
    <Button type="button" variant="outline" size="icon" disabled={!selected} aria-label={t('Projektfavorit')} aria-pressed={favorite}
      title={favorite ? t('Projekt aus Favoriten entfernen') : t('Projekt als Favorit anpinnen')} onClick={() => onToggleFavorite(value)}>
      <Star className={favorite ? 'fill-primary text-accent-foreground' : 'text-muted-foreground'} />
    </Button>
  </div>;
}

export function ActivitySelect({ activities, value, onChange, id }: { activities: string[]; value: string; onChange: (value: string) => void; id?: string }) {
  const options = value && !activities.includes(value) ? [value, ...activities] : activities;
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id} aria-label={t('Tätigkeit')} className="w-full min-w-0 bg-card dark:bg-card"><SelectValue placeholder={t('Tätigkeit wählen')} /></SelectTrigger>
    <SelectContent position="popper">{options.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
  </Select>;
}
