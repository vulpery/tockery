import { t } from '../i18n';
import { useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { duration, parseDuration } from '../model';

type Props = { value: number; seconds?: boolean; label?: string; disabled?: boolean; onCommit: (ms: number) => Promise<unknown>; run: (action: () => Promise<unknown>, sync?: boolean) => Promise<void> };

/** Shows a duration that turns into a text field on click. Enter or blur saves, Escape cancels. */
export function DurationInput({ value, seconds, label, disabled, onCommit, run }: Props) {
  const [text, setText] = useState<string | null>(null);
  const initial = useRef('');
  const open = () => { initial.current = duration(value); setText(initial.current); };
  const close = (save: boolean) => {
    if (text === null) return;
    setText(null);
    if (save && text.trim() !== initial.current) void run(async () => onCommit(parseDuration(text)), true);
  };
  if (text === null) return <button type="button" className="duration" aria-label={label} title={t('Dauer ändern')} disabled={disabled} onClick={open}>{duration(value, seconds)}</button>;
  return <Input autoFocus className="duration-field" aria-label={t('Dauer')} title={t('Zum Beispiel 1:30, 1,5 (Stunden) oder 90 (Minuten)')} value={text}
    onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={() => close(true)}
    onKeyDown={e => { if (e.key === 'Enter') close(true); else if (e.key === 'Escape') close(false); }} />;
}
