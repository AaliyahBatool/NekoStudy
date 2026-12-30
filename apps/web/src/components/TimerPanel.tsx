import type { TimerMode } from '@nekostudy/shared';

import { copy } from '../copy';
import styles from './TimerPanel.module.css';

interface TimerPanelProps {
  remainingMs: number;
  mode: TimerMode;
  isRunning: boolean;
  isPaused: boolean;
  cycleCount: number;
  cyclesBeforeLong: number;
  isHost: boolean;
  pending: boolean;
  notice: string | null;
  onAction: (action: TimerAction) => void;
}

export type TimerAction = 'start' | 'pause' | 'resume' | 'reset' | 'skip';

function formatRemaining(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getRound(mode: TimerMode, cycleCount: number, cyclesBeforeLong: number): number {
  if (mode === 'idle') return 0;
  const currentRound = mode === 'focus' ? cycleCount + 1 : Math.max(1, cycleCount);
  return Math.min(currentRound, cyclesBeforeLong);
}

export function TimerPanel({
  remainingMs,
  mode,
  isRunning,
  isPaused,
  cycleCount,
  cyclesBeforeLong,
  isHost,
  pending,
  notice,
  onAction,
}: TimerPanelProps) {
  const modeLabel =
    mode === 'focus'
      ? copy.timer.focus
      : mode === 'short_break'
        ? copy.timer.shortBreak
        : mode === 'long_break'
          ? copy.timer.longBreak
          : copy.timer.ready;
  const round = getRound(mode, cycleCount, cyclesBeforeLong);

  return (
    <section aria-label={copy.timer.panelLabel} className={styles.panel}>
      <p className={styles.eyebrow}>{modeLabel}</p>
      <p aria-label={copy.timer.countdownLabel} className={styles.countdown} role="timer">
        {formatRemaining(remainingMs)}
      </p>
      {round > 0 && <p className={styles.round}>{copy.timer.round(round, cyclesBeforeLong)}</p>}

      {isHost ? (
        <div className={styles.controls}>
          {!isRunning && !isPaused && (
            <button disabled={pending} onClick={() => onAction('start')} type="button">
              {copy.timer.start}
            </button>
          )}
          {isRunning && (
            <button disabled={pending} onClick={() => onAction('pause')} type="button">
              {copy.timer.pause}
            </button>
          )}
          {isPaused && (
            <button disabled={pending} onClick={() => onAction('resume')} type="button">
              {copy.timer.resume}
            </button>
          )}
          {(isRunning || isPaused) && (
            <>
              <button disabled={pending} onClick={() => onAction('skip')} type="button">
                {copy.timer.skip}
              </button>
              <button disabled={pending} onClick={() => onAction('reset')} type="button">
                {copy.timer.reset}
              </button>
            </>
          )}
        </div>
      ) : (
        <p className={styles.hostNote}>{copy.timer.hostControls}</p>
      )}

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
