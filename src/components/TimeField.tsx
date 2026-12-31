import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { dateInput, parseClock, shiftClock } from '../model';

const pad = (n: number) => String(n).padStart(2, '0');
const hours = Array.from({ length: 24 }, (_, i) => pad(i));
const minutes = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const now = () => dateInput(Date.now()).slice(11, 16);

function Column({ label, unit, options, value, onPick }: { label: string; unit: string; options: string[]; value?: string; onPick: (value: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = list.current;
    const target = box?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? (unit === 'Uhr' ? box?.children[8] as HTMLElement : null);
    if (box && target) box.scrollTop = target.offsetTop - box.clientHeight / 2 + target.clientHeight / 2;
  }, []);
  return <div ref={list} role="group" aria-label={label} className="time-column">
    {options.map(o => <Button key={o} type="button" size="sm" variant={o === value ? 'default' : 'ghost'} aria-pressed={o === value} aria-label={`${Number(o)} ${t(unit)}`} onClick={() => onPick(o)}>{o}</Button>)}
  </div>;
}

/** Time as HH:MM. Typing is lenient, arrow keys move in steps of five minutes. */
export function TimeField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(value); }, [value]);
  if (matchMedia('(pointer: coarse)').matches) return <Input id={id} type="time" required value={value} onChange={e => onChange(e.target.value)} />;

  const set = (next: string) => { typing.current = false; setText(next); onChange(next); };
  const [hour, minute] = parseClock(value)?.split(':') ?? [];
  const step = (direction: 1 | -1) => {
    const current = parseClock(text);
    if (!current) { set(now()); return; }
    const rest = Number(current.slice(3)) % 5;
    set(shiftClock(current, direction === 1 ? 5 - rest : -(rest || 5)));
  };
  return <div className="relative">
    <Input id={id} required inputMode="numeric" autoComplete="off" placeholder={t('HH:MM')} className="pr-9 tabular-nums" value={text} aria-invalid={!!text && !parseClock(text)}
      onFocus={e => e.target.select()} onChange={e => { typing.current = true; setText(e.target.value); onChange(parseClock(e.target.value) ?? e.target.value); }}
      onBlur={() => { typing.current = false; setText(parseClock(text) ?? text); }}
      onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } }} />
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild><Button type="button" variant="ghost" size="icon-sm" className="absolute top-0.5 right-0.5 text-muted-foreground" aria-label={t('{label}: Uhrzeit auswählen', { label })}><Clock /></Button></PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-2">
        <div className="flex gap-1">
          <Column label={t('Stunde')} unit="Uhr" options={hours} value={hour} onPick={h => set(`${h}:${minute ?? '00'}`)} />
          <Column label={t('Minute')} unit="Minuten" options={minutes} value={minute} onPick={m => { set(`${hour ?? now().slice(0, 2)}:${m}`); setOpen(false); }} />
        </div>
        <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={() => { set(now()); setOpen(false); }}>{t('Jetzt')}</Button>
      </PopoverContent>
    </Popover>
  </div>;
}
