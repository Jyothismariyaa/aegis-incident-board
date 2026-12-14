import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Incident } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/**
 * Month view with a dot on every day an incident was declared (red when one was SEV1).
 * Clicking a day lists that day's incidents underneath.
 */
export function MiniCalendar({ incidents, now }: { incidents: Incident[]; now: number }) {
  const today = new Date(now);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState<string>(() => keyOf(today));

  const perDay = new Map<string, Incident[]>();
  for (const i of incidents) {
    const k = keyOf(new Date(i.createdAt));
    perDay.set(k, [...(perDay.get(k) ?? []), i]);
  }

  // Grid starts on the Monday on or before the 1st and always shows six weeks.
  const first = new Date(month);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const shift = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));

  const selectedDate = days.find((d) => keyOf(d) === selected) ?? (selected === keyOf(today) ? today : null);
  const selectedList = (perDay.get(selected) ?? []).slice().sort((a, b) => a.severity.localeCompare(b.severity));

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
          const list = perDay.get(keyOf(d));
          const critical = list?.some((i) => i.severity === 'SEV1');
          const k = keyOf(d);
          const isToday = k === keyOf(today);
          const outside = d.getMonth() !== month.getMonth();
          const label = `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}: ${list ? `${list.length} incident${list.length > 1 ? 's' : ''} declared` : 'no incidents'}`;
          return (
            <button key={d.toISOString()} type="button" onClick={() => setSelected(k)} aria-pressed={selected === k}
              className={`cal-day${isToday ? ' today' : ''}${outside ? ' outside' : ''}${selected === k ? ' selected' : ''}`} title={label} aria-label={label}>
              {d.getDate()}
              {list && <i className={critical ? 'crit' : ''} />}
            </button>
          );
        })}
      </div>
      <div className="cal-legend">
        <span><i /> Incidents declared</span>
        <span><i className="crit" /> Includes a SEV1</span>
      </div>

      <div className="cal-day-list">
        <strong>{selectedDate ? selectedDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Selected day'}</strong>
        {selectedList.length === 0 ? (
          <p className="muted">No incidents were declared on this day.</p>
        ) : (
          <ul>
            {selectedList.slice(0, 5).map((i) => (
              <li key={i.id}>
                <Link to={`/incidents/${i.id}`}>
                  <span className={`badge sev-${i.severity}`}>{i.severity}</span>
                  <span className="cal-item-title">{i.title}</span>
                  <small>{STATUS_LABEL[i.status]}</small>
                </Link>
              </li>
            ))}
            {selectedList.length > 5 && <li className="muted">and {selectedList.length - 5} more</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
