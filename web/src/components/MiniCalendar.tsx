import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Incident } from '../lib/types';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Month view with a dot on every day an incident was declared (red when one was SEV1). */
export function MiniCalendar({ incidents, now }: { incidents: Incident[]; now: number }) {
  const today = new Date(now);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));

  const perDay = new Map<string, { count: number; critical: boolean }>();
  for (const i of incidents) {
    const k = keyOf(new Date(i.createdAt));
    const cur = perDay.get(k) ?? { count: 0, critical: false };
    perDay.set(k, { count: cur.count + 1, critical: cur.critical || i.severity === 'SEV1' });
  }

  // Grid starts on the Monday on or before the 1st and always shows six weeks.
  const first = new Date(month);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const shift = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));

  return (
    <div className="calendar">
      <div className="cal-head">
        <strong>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
        <div>
          <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft /></button>
          <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><ChevronRight /></button>
        </div>
      </div>
      <div className="cal-grid">
        {DAY_NAMES.map((d) => <span key={d} className="cal-dow">{d}</span>)}
        {days.map((d) => {
          const info = perDay.get(keyOf(d));
          const isToday = keyOf(d) === keyOf(today);
          const outside = d.getMonth() !== month.getMonth();
          const label = `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}${info ? `: ${info.count} incident${info.count > 1 ? 's' : ''}` : ''}`;
          return (
            <span key={d.toISOString()} className={`cal-day${isToday ? ' today' : ''}${outside ? ' outside' : ''}`} title={label} aria-label={label}>
              {d.getDate()}
              {info && <i className={info.critical ? 'crit' : ''} />}
            </span>
          );
        })}
      </div>
    </div>
  );
}
