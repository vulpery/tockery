import { german, locale, t } from '../i18n';
import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { de, enGB } from 'react-day-picker/locale';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { dayKey, shiftDay } from '../model';

const noon = (day: string) => new Date(`${day}T12:00:00`);

/** Picks a day up to today. */
export function DateField({ id, value, onChange }: { id: string; value: string; onChange: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const today = dayKey(Date.now());
  const pick = (day: string) => { onChange(day); setOpen(false); };
  return <Popover open={open} onOpenChange={setOpen} modal>
    <PopoverTrigger asChild>
      <Button id={id} type="button" variant="outline" className="w-full min-w-0 justify-start border-input px-3 font-normal"><CalendarDays className="opacity-60" />
        <span className="truncate">{noon(value).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span></Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0">
      <div className="flex gap-2 border-b p-3">{[[t('Heute'), today], [t('Gestern'), shiftDay(today, -1)]].map(([label, day]) =>
        <Button key={label} type="button" size="sm" variant={value === day ? 'default' : 'outline'} className="flex-1" onClick={() => pick(day)}>{label}</Button>)}</div>
      <Calendar mode="single" required locale={german() ? de : enGB} autoFocus className="[--cell-size:--spacing(9)] pointer-coarse:[--cell-size:--spacing(11)]"
        selected={noon(value)} defaultMonth={noon(value)} today={noon(today)} endMonth={noon(today)} disabled={{ after: noon(today) }} onSelect={date => pick(dayKey(date))} />
    </PopoverContent>
  </Popover>;
}
