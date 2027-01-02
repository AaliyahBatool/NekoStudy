import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { copy } from '../copy';
import styles from './CalendarWidget.module.css';

const WEEKDAYS = copy.home.weekdays;

export function CalendarWidget() {
  const [month, setMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const today = new Date();
  const firstDay = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const days = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  function shiftMonth(delta: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  return (
    <section aria-label={copy.home.calendarLabel} className={styles.calendar}>
      <div className={styles.monthHeader}>
        <button
          aria-label={copy.home.previousMonth}
          className={styles.monthButton}
          onClick={() => shiftMonth(-1)}
          type="button"
        >
          <ChevronLeft aria-hidden="true" size={14} />
        </button>
        <h2 className={styles.monthTitle}>
          {month.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
        </h2>
        <button
          aria-label={copy.home.nextMonth}
          className={styles.monthButton}
          onClick={() => shiftMonth(1)}
          type="button"
        >
          <ChevronRight aria-hidden="true" size={14} />
        </button>
      </div>
      <div aria-hidden="true" className={styles.grid}>
        {WEEKDAYS.map((weekday) => (
          <span className={styles.weekday} key={weekday}>
            {weekday}
          </span>
        ))}
        {days.map((day, index) => {
          const isToday =
            day !== null &&
            month.getFullYear() === today.getFullYear() &&
            month.getMonth() === today.getMonth() &&
            day === today.getDate();

          return (
            <span
              className={isToday ? `${styles.day} ${styles.today}` : styles.day}
              key={`${month.getFullYear()}-${month.getMonth()}-${day ?? `blank-${index}`}`}
            >
              {day}
            </span>
          );
        })}
      </div>
    </section>
  );
}
