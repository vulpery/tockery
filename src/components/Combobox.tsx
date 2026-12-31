import { t } from '../i18n';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Check, ChevronsUpDown, Star } from 'lucide-react';
import { useState } from 'react';

export type Option = { value: string; label: string; hint?: string; color?: string; favorite?: boolean };
type Props = { id?: string; label: string; options: Option[]; value: string; onChange: (value: string) => void; placeholder: string; empty: string };

/** Searchable select built from shadcn Popover and Command. */
export function Combobox({ id, label, options, value, onChange, placeholder, empty }: Props) {
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.value === value);
  const dot = (color?: string) => color && <i className="dot" style={{ background: color }} />;
  // modal keeps the list scrollable inside dialogs
  return <Popover open={open} onOpenChange={setOpen} modal>
    <PopoverTrigger asChild>
      <Button id={id} type="button" variant="outline" role="combobox" aria-label={label} aria-expanded={open} className="w-full min-w-0 justify-start border-input font-normal">
        {dot(selected?.color)}<span className="truncate">{selected?.label ?? (value || placeholder)}</span><ChevronsUpDown className="ml-auto opacity-50" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
      <Command label={t('{label} suchen', { label })} filter={(_, search, keywords) => keywords?.join(' ').toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0}>
        <CommandInput placeholder={t('Suchen')} />
        <CommandList><CommandEmpty>{empty}</CommandEmpty>
          {options.map(o => <CommandItem key={o.value} value={o.value} keywords={[o.label, o.value, o.hint ?? '']} onSelect={() => { onChange(o.value); setOpen(false); }}>
            {dot(o.color)}<span className="truncate">{o.label}</span>
            {o.favorite && <><Star className="size-3 fill-primary text-accent-foreground" aria-hidden /><span className="sr-only">{t('Favorit')}</span></>}
            {o.hint && <span className="ml-auto text-xs text-muted-foreground">{o.hint}</span>}
            {o.value === value && <Check className={o.hint ? '' : 'ml-auto'} />}
          </CommandItem>)}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
