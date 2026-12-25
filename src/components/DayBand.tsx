import { dateInput, dayBounds, duration, inRange, projectColor, totalFor, type AppState, type Entry } from '../model';

const HOUR = 3600000;
const clock = (ms: number) => dateInput(ms).slice(11, 16);

/** Today's entries and the running timer on a time axis, so gaps are visible. */
export function DayBand({ entries, timer, day, now }: { entries: Entry[]; timer: AppState['timer']; day: string; now: number }) {
  const [start, end] = dayBounds(day);
  const today = entries.filter(e => e.remote?.docstatus !== 2 && inRange(e, start, end) > 0);
  const running = timer ? inRange({ start: timer.start, end: now }, start, end) : 0;
  const starts = [...today.map(e => e.start), now, ...(timer ? [timer.start] : [])];
  const ends = [...today.map(e => e.end), now];
  const from = Math.max(start, Math.min(start + 8 * HOUR, start + Math.floor((Math.min(...starts) - start) / HOUR) * HOUR));
  const to = Math.min(end, Math.max(start + 18 * HOUR, start + Math.ceil((Math.max(...ends) - start) / HOUR) * HOUR));
  const at = (ms: number) => (Math.min(to, Math.max(from, ms)) - from) / (to - from) * 100;
  const place = (a: number, b: number) => ({ left: `${at(a)}%`, width: `${at(b) - at(a)}%` });
  const hours = Array.from({ length: Math.round((to - from) / HOUR) + 1 }, (_, i) => from + i * HOUR);
  const step = hours.length > 13 ? 4 : 2;

  return <div className="day-band">
    <p className="sum"><small>Heute</small> {duration(totalFor(entries, day) + running)} <small>Std.</small></p>
    <div className="band-axis" aria-hidden>
      <div className="band-track">
        {today.map(e => <i key={e.id} title={`${clock(e.start)} – ${clock(e.end)} ${e.description || e.activity}`} style={{ ...place(e.start, e.end), background: projectColor(e.project) }} />)}
        {timer && running > 0 && <i className="band-running" style={place(timer.start, now)} />}
        <b style={{ left: `${at(now)}%` }} />
      </div>
      <div className="band-hours">{hours.map((hour, i) => i % step === 0 && <span key={hour} style={{ left: `${at(hour)}%` }}>{new Date(hour).getHours()}</span>)}</div>
    </div>
  </div>;
}
