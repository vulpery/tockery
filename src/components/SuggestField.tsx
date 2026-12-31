import { t } from '../i18n';
import { useId, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { projectColor, recentTasks, type AppState, type Fields } from '../model';

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onSelect'> & {
  state: AppState;
  value: string;
  multiline?: boolean;
  onChange: (text: string) => void;
  onPick: (fields: Fields) => void;
  onEnter?: () => void;
};

/** Description field that offers earlier activities. */
export function SuggestField({ state, value, multiline, onChange, onPick, onEnter, onBlur, ...props }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const options = open ? recentTasks(state, value) : [];
  const shown = options.some(o => o.description !== value.trim());
  const show = () => { setOpen(true); setActive(-1); };
  const pick = (fields: Fields) => { setOpen(false); onPick(fields); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!shown) { if (e.key === 'ArrowDown' && !multiline) show(); return; }
      e.preventDefault();
      const count = options.length + 1;
      setActive((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + count) % count - 1);
    } else if (e.key === 'Enter' && shown && options[active]) { e.preventDefault(); pick(options[active]); }
    else if (e.key === 'Enter') { setOpen(false); onEnter?.(); }
    else if (e.key === 'Escape') setOpen(false);
  };
  const Field = (multiline ? Textarea : Input) as typeof Input;
  return <div className="suggest">
    <Field {...props} value={value} autoComplete="off" aria-autocomplete="list" aria-controls={shown ? id : undefined} aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
      onChange={e => { onChange(e.target.value); show(); }} onClick={multiline ? undefined : show} onKeyDown={onKeyDown} onBlur={e => { setOpen(false); onBlur?.(e); }} />
    {shown && <ul id={id} role="listbox" aria-label={t('Frühere Tätigkeiten')} onMouseDown={e => e.preventDefault()}>
      {options.map((o, i) => <li key={JSON.stringify(o)} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(o)}>
        <i className="dot" style={{ background: projectColor(o.project) }} />
        <div className="what"><strong>{o.description}</strong><span>{state.projects.find(p => p.id === o.project)?.name} · {o.activity}{o.task && ` · ${o.task}`}</span></div>
      </li>)}
    </ul>}
  </div>;
}
