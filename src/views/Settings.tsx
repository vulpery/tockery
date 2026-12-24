import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ViewProps } from '../App';
import type { AppState } from '../model';
import { store } from '../store';

export function Settings({ state, run }: ViewProps) {
  const set = (theme: AppState['theme']) => run(() => store.update(s => ({ ...s, theme })));
  return <div className="settings">
    <header className="bar"><h1>Einstellungen</h1></header>
    <Card><CardHeader><CardTitle>Darstellung</CardTitle></CardHeader><CardContent><Label htmlFor="s-theme">Farbschema</Label>
      <Select value={state.theme} onValueChange={theme => set(theme as AppState['theme'])}>
        <SelectTrigger id="s-theme" className="w-full bg-card dark:bg-card"><SelectValue /></SelectTrigger>
        <SelectContent position="popper"><SelectItem value="light">Hell</SelectItem><SelectItem value="dark">Dunkel</SelectItem><SelectItem value="system">Wie im System</SelectItem></SelectContent>
      </Select></CardContent></Card>
  </div>;
}
