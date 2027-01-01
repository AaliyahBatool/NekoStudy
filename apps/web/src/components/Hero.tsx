import { useState } from 'react';

import heroBg from '../assets/hero-bg.jpg';
import catCorner from '../assets/art/cat-corner.png.png';
import { copy } from '../copy';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/use-auth';
import { LeafDecor } from './LeafDecor';
import { NextIcon, PreviousIcon } from './icons';
import styles from './Hero.module.css';

function greetingForHour(hour: number) {
  if (hour < 12) return copy.home.greetings.morning;
  if (hour < 17) return copy.home.greetings.afternoon;
  return copy.home.greetings.evening;
}

export function Hero({ cottageId }: { cottageId: string | null }) {
  const auth = useAuth();
  const [shownMonth, setShownMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const now = new Date();
  const firstName = auth.data?.user.displayName.trim().split(/\s+/)[0] ?? '';
  const firstWeekday = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1).getDay();
  const daysInMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
    shownMonth,
  );
  const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(new Date(2024, 0, 7 + index)),
  );
  const calendarCells = Array.from({ length: firstWeekday + daysInMonth }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day > 0 ? day : null;
  });

  function shiftMonth(offset: number) {
    setShownMonth((month) => new Date(month.getFullYear(), month.getMonth() + offset, 1));
  }

  return (
    <section aria-labelledby="hero-title" className={styles.hero}>
      <img className={styles.image} src={heroBg} alt="" />
      <div aria-hidden="true" className={styles.scrim} />
      <LeafDecor />
      <img aria-hidden="true" className={styles.cornerCat} src={catCorner} alt="" />
      <div className={styles.content}>
        <div className={styles.intro}>
          <p className={styles.greeting}>{greetingForHour(now.getHours())}</p>
          <h1 className={styles.title} id="hero-title">
            {firstName}
          </h1>
          <p className={styles.subtitle}>{copy.home.heroSubtitle}</p>
          {cottageId && (
            <Link className={styles.cottageLink} to={`/rooms/${cottageId}`}>
              {copy.home.openCottage}
            </Link>
          )}
        </div>

        <aside aria-label={copy.home.calendarLabel} className={styles.calendar}>
          <div className={styles.calendarHeader}>
            <span className={styles.month}>{monthLabel}</span>
            <div className={styles.monthControls}>
              <button
                aria-label={copy.home.previousMonth}
                className={styles.monthButton}
                onClick={() => shiftMonth(-1)}
                type="button"
              >
                <PreviousIcon width={16} height={16} />
              </button>
              <button
                aria-label={copy.home.nextMonth}
                className={styles.monthButton}
                onClick={() => shiftMonth(1)}
                type="button"
              >
                <NextIcon width={16} height={16} />
              </button>
            </div>
          </div>
          <div aria-hidden="true" className={styles.weekdays}>
            {weekdayLabels.map((label, index) => (
              <span key={`${label}-${index}`}>{label}</span>
            ))}
          </div>
          <div className={styles.days}>
            {calendarCells.map((day, index) => {
              const isToday =
                day === now.getDate() &&
                shownMonth.getMonth() === now.getMonth() &&
                shownMonth.getFullYear() === now.getFullYear();
              return day ? (
                <span
                  aria-current={isToday ? 'date' : undefined}
                  className={isToday ? styles.today : styles.day}
                  key={index}
                >
                  {day}
                </span>
              ) : (
                <span aria-hidden="true" key={index} />
              );
            })}
          </div>
        </aside>
      </div>
    </section>
  );
}
