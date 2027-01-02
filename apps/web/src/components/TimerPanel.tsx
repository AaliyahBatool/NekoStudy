import type { TimerMode, TimerState } from '@nekostudy/shared';
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react';

import { copy } from '../copy';
import { useTimer } from '../features/rooms/use-timer';
import styles from './TimerPanel.module.css';

interface TimerPanelProps {
  timer: TimerState;
  serverOffsetMs: number;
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
  const currentRound =
    mode === 'focus' || mode === 'idle' ? cycleCount + 1 : Math.max(1, cycleCount);
  return Math.min(currentRound, cyclesBeforeLong);
}

export function TimerPanel({
  timer,
  serverOffsetMs,
  isHost,
  pending,
  notice,
  onAction,
}: TimerPanelProps) {
  const { remainingMs, mode, isRunning, isPaused } = useTimer(timer, serverOffsetMs);
  const cycleCount = timer.cycleCount;
  const cyclesBeforeLong = timer.settings.cyclesBeforeLong;
  const modeLabel =
    mode === 'focus'
      ? copy.timer.focus
      : mode === 'short_break'
        ? copy.timer.shortBreak
        : mode === 'long_break'
          ? copy.timer.longBreak
          : copy.timer.ready;
  const round = getRound(mode, cycleCount, cyclesBeforeLong);
  const progress = timer.durationMs
    ? Math.min(100, Math.max(0, ((timer.durationMs - remainingMs) / timer.durationMs) * 100))
    : 0;

  return (
    <section aria-label={copy.timer.panelLabel} className={styles.panel}>
      <p className={styles.eyebrow}>{modeLabel}</p>
      <p aria-label={copy.timer.countdownLabel} className={styles.countdown} role="timer">
        {formatRemaining(remainingMs)}
      </p>
      <div
        aria-label={copy.cottage.timerProgress}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={Math.round(progress)}
        className={styles.progress}
        role="progressbar"
      >
        <span style={{ width: `${progress}%` }} />
      </div>
      <p className={styles.round}>{copy.timer.round(round, cyclesBeforeLong)}</p>

      {isHost ? (
        <div className={styles.controls}>
          {!isRunning && !isPaused && (
            <button
              aria-label={copy.timer.start}
              disabled={pending}
              onClick={() => onAction('start')}
              type="button"
            >
              <Play aria-hidden="true" size={15} />
              {copy.timer.start}
            </button>
          )}
          {isRunning && (
            <button
              aria-label={copy.timer.pause}
              disabled={pending}
              onClick={() => onAction('pause')}
              type="button"
            >
              <Pause aria-hidden="true" size={15} />
              {copy.timer.pause}
            </button>
          )}
          {isPaused && (
            <button
              aria-label={copy.timer.resume}
              disabled={pending}
              onClick={() => onAction('resume')}
              type="button"
            >
              <Play aria-hidden="true" size={15} />
              {copy.timer.resume}
            </button>
          )}
          {(isRunning || isPaused) && (
            <>
              <button
                aria-label={copy.timer.skip}
                disabled={pending}
                onClick={() => onAction('skip')}
                type="button"
              >
                <SkipForward aria-hidden="true" size={15} />
                {copy.timer.skip}
              </button>
              <button
                aria-label={copy.timer.reset}
                disabled={pending}
                onClick={() => onAction('reset')}
                type="button"
              >
                <RotateCcw aria-hidden="true" size={15} />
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
