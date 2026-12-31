import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';

import { ApiError } from '../lib/api-client';
import { useRoomSettings } from '../features/rooms/use-room-settings';
import { copy } from '../copy';
import styles from './TimerSettingsPanel.module.css';

interface TimerSettingsPanelProps {
  roomId: string;
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
}

interface FormValues {
  focusMin: string;
  shortBreakMin: string;
  longBreakMin: string;
}

function toFormValues(settings: Omit<TimerSettingsPanelProps, 'roomId'>): FormValues {
  return {
    focusMin: String(settings.focusMin),
    shortBreakMin: String(settings.shortBreakMin),
    longBreakMin: String(settings.longBreakMin),
  };
}

export function TimerSettingsPanel({
  roomId,
  focusMin,
  shortBreakMin,
  longBreakMin,
}: TimerSettingsPanelProps) {
  const [values, setValues] = useState(() =>
    toFormValues({ focusMin, shortBreakMin, longBreakMin }),
  );
  const focusId = useId();
  const shortBreakId = useId();
  const longBreakId = useId();
  const mutation = useRoomSettings(roomId);

  useEffect(() => {
    setValues(toFormValues({ focusMin, shortBreakMin, longBreakMin }));
  }, [focusMin, shortBreakMin, longBreakMin]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate({
      focusMin: Number(values.focusMin),
      shortBreakMin: Number(values.shortBreakMin),
      longBreakMin: Number(values.longBreakMin),
    });
  }

  const errorMessage = mutation.error
    ? mutation.error instanceof ApiError
      ? mutation.error.message
      : copy.timerSettings.saveError
    : null;

  return (
    <section aria-labelledby={`${focusId}-title`} className={styles.panel}>
      <h2 id={`${focusId}-title`}>{copy.timerSettings.title}</h2>
      <form className={styles.form} onSubmit={save}>
        <div className={styles.fields}>
          <label className={styles.field} htmlFor={focusId}>
            <span>{copy.timerSettings.focus}</span>
            <input
              id={focusId}
              disabled={mutation.isPending}
              max={180}
              min={1}
              onChange={(event) => {
                mutation.reset();
                setValues((current) => ({ ...current, focusMin: event.target.value }));
              }}
              required
              type="number"
              value={values.focusMin}
            />
          </label>
          <label className={styles.field} htmlFor={shortBreakId}>
            <span>{copy.timerSettings.shortBreak}</span>
            <input
              id={shortBreakId}
              disabled={mutation.isPending}
              max={30}
              min={1}
              onChange={(event) => {
                mutation.reset();
                setValues((current) => ({ ...current, shortBreakMin: event.target.value }));
              }}
              required
              type="number"
              value={values.shortBreakMin}
            />
          </label>
          <label className={styles.field} htmlFor={longBreakId}>
            <span>{copy.timerSettings.longBreak}</span>
            <input
              id={longBreakId}
              disabled={mutation.isPending}
              max={60}
              min={1}
              onChange={(event) => {
                mutation.reset();
                setValues((current) => ({ ...current, longBreakMin: event.target.value }));
              }}
              required
              type="number"
              value={values.longBreakMin}
            />
          </label>
        </div>

        {mutation.isSuccess && <p role="status">{copy.timerSettings.saved}</p>}
        {errorMessage && <p role="alert">{errorMessage}</p>}
        <button className={styles.saveButton} disabled={mutation.isPending} type="submit">
          {mutation.isPending ? copy.timerSettings.saving : copy.timerSettings.save}
        </button>
        <p className={styles.hint}>{copy.timerSettings.nextBlockHint}</p>
      </form>
    </section>
  );
}
