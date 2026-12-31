import { en } from './en';

export type Language = 'system' | 'de' | 'en';
const system = () => typeof navigator === 'undefined' || !navigator.language ? 'en' : navigator.language;
const resolve = (setting: Language): 'de' | 'en' => setting !== 'system' ? setting : /^de\b/i.test(system()) ? 'de' : 'en';
let language = resolve('system');

export function setLanguage(setting: Language) {
  language = resolve(setting);
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}
export const german = () => language === 'de';
/** Locale for dates. English keeps the regional variant of the system. */
export const locale = () => german() ? 'de-DE' : /^en\b/i.test(system()) ? system() : 'en-GB';

const lookup = (text: string) => german() ? text : en[text] ?? text;
/** German texts are the keys, see en.ts. Placeholders look like {name}. */
export function t(text: string, values: Record<string, string | number> = {}): string {
  return lookup(text).replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));
}
/** Errors keep their German source text until they are shown. Known parts around details are translated. */
export function translateError(message: string): string {
  const translate = (text: string): string => {
    const split = text.indexOf(': ');
    if (text in en || split < 0) return lookup(text);
    return `${lookup(text.slice(0, split))}: ${translate(text.slice(split + 2))}`;
  };
  return message.split('\n').map(translate).join('\n');
}
