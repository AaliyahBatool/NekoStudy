import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clock3,
  KeyRound,
  LoaderCircle,
  Maximize2,
  MessageCircle,
  Minimize2,
  Settings2,
  Users,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';

import type {
  ChatMessage,
  ClientToServerEvents,
  RoomSnapshot,
  ServerToClientEvents,
  SocketAck,
  TimerState,
} from '@nekostudy/shared';
import { copy } from '../copy';
import { CottageActions } from '../components/CottageActions';
import { ChatPanel } from '../components/ChatPanel';
import {
  CottagePanel,
  type CottagePanelId,
  type CottagePanelState,
} from '../components/CottagePanel';
import type { ChatSendResult } from '../components/ChatPanel';
import { DoorKeyPanel } from '../components/DoorKeyPanel';
import { TimerPanel } from '../components/TimerPanel';
import { TimerSettingsPanel } from '../components/TimerSettingsPanel';
import type { TimerAction } from '../components/TimerPanel';
import { useTimer } from '../features/rooms/use-timer';
import { useAuth } from '../features/auth/use-auth';
import { ApiError, getRoom } from '../lib/api-client';
import styles from './CottagePage.module.css';

type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

type TimerActionAck = (error: Error | null, response?: SocketAck<{ timer: TimerState }>) => void;
type TimedSocket = ReturnType<Socket<ServerToClientEvents, ClientToServerEvents>['timeout']>;
type Popover = 'invite' | 'settings' | null;

const PANEL_STORAGE_KEY = 'nekostudy:cottage-panel-state';
const DEFAULT_PANEL_STATES: Record<CottagePanelId, CottagePanelState> = {
  neighbours: 'open',
  timer: 'open',
  chat: 'open',
};

function readPanelStates(): Record<CottagePanelId, CottagePanelState> {
  try {
    const stored = window.localStorage.getItem(PANEL_STORAGE_KEY);
    if (!stored) return DEFAULT_PANEL_STATES;

    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_PANEL_STATES;

    const value = parsed as Partial<Record<CottagePanelId, unknown>>;
    const isPanelState = (state: unknown): state is CottagePanelState =>
      state === 'open' || state === 'collapsed' || state === 'closed';

    return {
      neighbours: isPanelState(value.neighbours) ? value.neighbours : 'open',
      timer: isPanelState(value.timer) ? value.timer : 'open',
      chat: isPanelState(value.chat) ? value.chat : 'open',
    };
  } catch {
    return DEFAULT_PANEL_STATES;
  }
}

function formatRemainingTime(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1_000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function timerModeLabel(mode: TimerState['mode']): string {
  if (mode === 'focus') return copy.timer.focus;
  if (mode === 'short_break') return copy.timer.shortBreak;
  if (mode === 'long_break') return copy.timer.longBreak;
  return copy.timer.ready;
}

function MobileTimerChip({
  timer,
  serverOffsetMs,
  onClick,
}: {
  timer: TimerState;
  serverOffsetMs: number;
  onClick: () => void;
}) {
  const { remainingMs, mode } = useTimer(timer, serverOffsetMs);
  const label = timerModeLabel(mode);

  return (
    <button className={styles.timerChip} onClick={onClick} type="button">
      <Clock3 aria-hidden="true" size={14} />
      <span>{label}</span>
      <span className={styles.timerChipTime}>{formatRemainingTime(remainingMs)}</span>
    </button>
  );
}

function emitTimerAction(
  socket: TimedSocket,
  action: TimerAction,
  payload: { roomId: string; expectedVersion: number },
  ack: TimerActionAck,
): void {
  switch (action) {
    case 'start':
      socket.emit('timer:start', payload, ack);
      break;
    case 'pause':
      socket.emit('timer:pause', payload, ack);
      break;
    case 'resume':
      socket.emit('timer:resume', payload, ack);
      break;
    case 'reset':
      socket.emit('timer:reset', payload, ack);
      break;
    case 'skip':
      socket.emit('timer:skip', payload, ack);
      break;
  }
}

function neighbourCount(count: number) {
  return `${count} ${count === 1 ? copy.member.singular : copy.member.plural}`;
}

export function CottagePage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [pendingTimerAction, setPendingTimerAction] = useState<TimerAction | null>(null);
  const [timerNotice, setTimerNotice] = useState<string | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [popover, setPopover] = useState<Popover>(null);
  const [panelStates, setPanelStates] = useState(readPanelStates);
  const [mobileOpenPanel, setMobileOpenPanel] = useState<CottagePanelId | null>(null);
  const [isMobileLayout, setIsMobileLayout] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [fullscreenActive, setFullscreenActive] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  );
  const auth = useAuth();
  const timerRef = useRef<TimerState | null>(null);
  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const clockSyncedRef = useRef(false);
  const timerNoticeTimeoutRef = useRef<number | null>(null);

  const showTimerNotice = useCallback((notice: string) => {
    if (timerNoticeTimeoutRef.current !== null) {
      window.clearTimeout(timerNoticeTimeoutRef.current);
    }
    setTimerNotice(notice);
    timerNoticeTimeoutRef.current = window.setTimeout(() => {
      setTimerNotice(null);
      timerNoticeTimeoutRef.current = null;
    }, 3_500);
  }, []);

  const sendTimerAction = (action: TimerAction) => {
    const socket = socketRef.current;
    const currentTimer = timerRef.current;
    if (!socket || !currentTimer || pendingTimerAction) return;

    setPendingTimerAction(action);
    emitTimerAction(
      socket.timeout(5_000),
      action,
      { roomId, expectedVersion: currentTimer.version },
      (error, response) => {
        setPendingTimerAction(null);
        if (error) {
          showTimerNotice(copy.timer.serverUnreachable);
          return;
        }
        if (!response) return;
        if (response.ok) return;

        showTimerNotice(
          response.error.code === 'STALE_STATE' ? copy.timer.staleState : response.error.message,
        );
      },
    );
  };

  const sendChatMessage = useCallback(
    (text: string): Promise<ChatSendResult> =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket?.connected) {
          resolve({ ok: false, message: copy.chat.serverUnreachable });
          return;
        }

        socket
          .timeout(5_000)
          .emit('chat:send', { roomId, text: text.trim() }, (error, response) => {
            if (error || !response) {
              resolve({ ok: false, message: copy.chat.serverUnreachable });
              return;
            }
            if (response.ok) {
              resolve({ ok: true });
              return;
            }

            resolve({
              ok: false,
              message:
                response.error.code === 'RATE_LIMITED'
                  ? copy.chat.rateLimited
                  : response.error.message,
            });
          });
      }),
    [roomId],
  );

  const roomQuery = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => getRoom(roomId),
    enabled: roomId.length > 0,
    retry: false,
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mediaQuery) return;

    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener?.('change', updatePreference);

    return () => mediaQuery.removeEventListener?.('change', updatePreference);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(max-width: 699px)');
    if (!mediaQuery) return;

    const updateLayout = () => setIsMobileLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener?.('change', updateLayout);
    return () => mediaQuery.removeEventListener?.('change', updateLayout);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(panelStates));
    } catch {
      // The page remains usable when browser storage is blocked or unavailable.
    }
  }, [panelStates]);

  useEffect(() => {
    setFullscreenSupported(document.fullscreenEnabled);
    const updateFullscreen = () => setFullscreenActive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);

  useEffect(() => {
    if (!roomId || roomQuery.data?.room.closedAt !== null) return;

    const socket = io({
      withCredentials: true,
    }) as Socket<ServerToClientEvents, ClientToServerEvents>;
    socketRef.current = socket;
    let exitNotice: string | undefined;

    socket.on('connect', () => {
      setConnectionStatus('connecting');
      clockSyncedRef.current = false;
      const clientSentAt = Date.now();

      socket.emit('time:sync', { clientSentAt }, (response) => {
        if (!response.ok) return;
        const clientReceivedAt = Date.now();
        const midpoint = (clientSentAt + clientReceivedAt) / 2;
        const offset = Date.parse(response.serverTime) - midpoint;
        clockSyncedRef.current = true;
        setClockOffsetMs(offset);
      });

      socket.emit('room:join', { roomId }, (response) => {
        if (!response.ok) {
          setSocketError(response.error.message);
          setConnectionStatus('error');
          return;
        }

        setSocketError(null);
        setSnapshot(response.snapshot);
        setMessages(response.snapshot.chat.slice(-100));
        timerRef.current = response.snapshot.timer;
        setTimer(response.snapshot.timer);
        if (!clockSyncedRef.current) {
          setClockOffsetMs(Date.parse(response.snapshot.serverTime) - Date.now());
        }
        setConnectionStatus('connected');
      });
    });

    socket.on('disconnect', () => {
      setPendingTimerAction(null);
      setConnectionStatus('reconnecting');
    });

    socket.on('connect_error', () => {
      setConnectionStatus('reconnecting');
    });

    socket.on('room:snapshot', (nextSnapshot) => {
      if (nextSnapshot.room.id !== roomId) {
        void navigate('/rooms/' + nextSnapshot.room.id);
        return;
      }

      setSnapshot(nextSnapshot);
      setMessages(nextSnapshot.chat.slice(-100));
      timerRef.current = nextSnapshot.timer;
      setTimer(nextSnapshot.timer);
      if (!clockSyncedRef.current) {
        setClockOffsetMs(Date.parse(nextSnapshot.serverTime) - Date.now());
      }
    });

    socket.on('chat:message', ({ roomId: messageRoomId, message }) => {
      if (messageRoomId !== roomId) return;
      setMessages((current) => {
        if (current.some((existing) => existing.id === message.id)) return current;
        return [...current, message].slice(-100);
      });
    });

    socket.on('timer:state', ({ timer: nextTimer, reason }) => {
      const currentTimer = timerRef.current;
      if (currentTimer && nextTimer.version <= currentTimer.version) return;
      timerRef.current = nextTimer;
      setTimer(nextTimer);

      if (reason === 'completed') {
        showTimerNotice(
          nextTimer.mode === 'short_break'
            ? copy.timer.focusDone
            : nextTimer.mode === 'long_break'
              ? copy.timer.longFocusDone
              : copy.timer.teaBreakOver,
        );
      }
    });

    socket.on('presence:joined', (member) => {
      setSnapshot((current) => {
        if (!current || current.members.some((existing) => existing.userId === member.userId)) {
          return current;
        }

        return { ...current, members: [...current.members, member] };
      });
    });

    socket.on('presence:left', ({ userId: departedUserId }) => {
      setSnapshot((current) => {
        if (!current) return current;

        return {
          ...current,
          members: current.members.filter((member) => member.userId !== departedUserId),
        };
      });
    });

    socket.on('host:changed', ({ hostId }) => {
      setSnapshot((current) => (current ? { ...current, hostId } : current));
    });

    const navigateHome = () => {
      void navigate('/', exitNotice ? { state: { notice: exitNotice } } : undefined);
    };

    socket.on('room:left', navigateHome);

    socket.on('room:closed', () => {
      exitNotice = copy.home.cottageClosedNotice;
      navigateHome();
    });

    socket.on('room:deleted', () => {
      exitNotice = copy.home.cottageDeletedNotice;
      navigateHome();
    });

    return () => {
      socketRef.current = null;
      if (timerNoticeTimeoutRef.current !== null) {
        window.clearTimeout(timerNoticeTimeoutRef.current);
        timerNoticeTimeoutRef.current = null;
      }
      if (socket.connected) {
        socket.emit('room:leave', {}, () => undefined);
      }

      socket.disconnect();
    };
  }, [navigate, roomId, roomQuery.data?.room.closedAt, showTimerNotice]);

  useEffect(
    () => () => {
      if (timerNoticeTimeoutRef.current !== null) {
        window.clearTimeout(timerNoticeTimeoutRef.current);
      }
    },
    [],
  );

  const closePanel = (panelId: CottagePanelId) => {
    setPanelStates((current) => ({ ...current, [panelId]: 'closed' }));
    setMobileOpenPanel((current) => (current === panelId ? null : current));
  };

  const collapsePanel = (panelId: CottagePanelId) => {
    setPanelStates((current) => ({
      ...current,
      [panelId]: current[panelId] === 'collapsed' ? 'open' : 'collapsed',
    }));
  };

  const toggleDockPanel = (panelId: CottagePanelId) => {
    if (isMobileLayout) {
      if (mobileOpenPanel === panelId) {
        setMobileOpenPanel(null);
        setPanelStates((current) => ({ ...current, [panelId]: 'closed' }));
      } else {
        setMobileOpenPanel(panelId);
        setPanelStates((current) => ({ ...current, [panelId]: 'open' }));
      }
      return;
    }

    setPanelStates((current) => ({
      ...current,
      [panelId]: current[panelId] === 'open' ? 'closed' : 'open',
    }));
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen may be denied by the browser or embedding page.
    }
  };

  if (roomQuery.isPending) {
    return (
      <main className={styles.statePage}>
        <div className={styles.stateCard} role="status">
          <LoaderCircle aria-hidden="true" className={styles.spinner} size={20} />
          <p>{copy.room.loading}</p>
        </div>
      </main>
    );
  }

  if (roomQuery.isError) {
    const message =
      roomQuery.error instanceof ApiError ? roomQuery.error.message : copy.errors.unexpected;

    return (
      <main className={styles.statePage}>
        <div className={`${styles.stateCard} ${styles.stateCardAlert}`} role="alert">
          <p>{message}</p>
        </div>
      </main>
    );
  }

  const { room } = roomQuery.data;
  const cottageTitle = room.isOwner ? room.name : copy.room.ownedBy(room.ownerName);
  if (room.closedAt && !room.isOwner) {
    return (
      <main className={styles.closedStatePage}>
        <div aria-hidden="true" className={styles.scene}>
          <img alt="" className={styles.sceneMedia} src={room.scene.thumbnailUrl} />
        </div>

        <section className={styles.closedCard} aria-labelledby="closed-cottage-title">
          <p className={styles.closedEyebrow}>{cottageTitle}</p>
          <h1 className={styles.closedTitle} id="closed-cottage-title">
            {copy.home.closedCottageTitle}
          </h1>
          <p className={styles.closedDescription}>{copy.home.closedCottageDescription}</p>
          <Link className={styles.primaryLink} to="/">
            <ArrowLeft aria-hidden="true" size={16} />
            {copy.home.homeButton}
          </Link>
        </section>
      </main>
    );
  }

  const memberCount = snapshot
    ? `${snapshot.members.length} here · ${neighbourCount(room.memberCount)}`
    : neighbourCount(room.memberCount);
  const isClosed = Boolean(room.closedAt);
  const neighbourPanelTitle = copy.cottage.neighboursHeading(
    snapshot?.members.length ?? room.memberCount,
  );

  return (
    <main className={styles.page}>
      <div aria-hidden="true" className={styles.scene}>
        <video
          autoPlay={!prefersReducedMotion}
          className={styles.sceneMedia}
          loop
          muted
          playsInline
          poster={room.scene.thumbnailUrl}
          src={room.scene.assetUrl}
        />
      </div>
      <div aria-hidden="true" className={styles.vignette} />

      <header
        className={styles.topbar}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setPopover(null);
        }}
      >
        <div className={styles.topbarTitle}>
          <Link aria-label={copy.cottage.back} className={styles.backLink} to="/">
            <ArrowLeft aria-hidden="true" size={17} />
          </Link>
          <h1 className={styles.title} id="cottage-title">
            {cottageTitle}
          </h1>
        </div>

        <div className={styles.toolbar}>
          {room.isOwner && room.inviteUrl && (
            <button
              aria-expanded={popover === 'invite'}
              aria-haspopup="dialog"
              aria-label={copy.cottage.inviteButton}
              className={styles.toolbarButton}
              onClick={() => setPopover((current) => (current === 'invite' ? null : 'invite'))}
              type="button"
            >
              <KeyRound aria-hidden="true" size={16} />
              <span>{copy.cottage.inviteButton}</span>
            </button>
          )}
          <button
            aria-expanded={popover === 'settings'}
            aria-haspopup="dialog"
            aria-label={copy.cottage.settingsButton}
            className={styles.iconButton}
            onClick={() => setPopover((current) => (current === 'settings' ? null : 'settings'))}
            type="button"
          >
            <Settings2 aria-hidden="true" size={18} />
          </button>

          {popover === 'invite' && room.isOwner && room.inviteUrl && (
            <div
              aria-label={copy.cottage.inviteButton}
              className={`${styles.popover} ${styles.invitePopover}`}
              role="dialog"
            >
              <DoorKeyPanel inviteUrl={room.inviteUrl} closedAt={room.closedAt} />
            </div>
          )}
          {popover === 'settings' && (
            <div
              aria-label={copy.cottage.settingsButton}
              className={`${styles.popover} ${styles.settingsPopover}`}
              role="dialog"
            >
              {room.isOwner && (
                <TimerSettingsPanel
                  roomId={room.id}
                  focusMin={room.focusMin}
                  shortBreakMin={room.shortBreakMin}
                  longBreakMin={room.longBreakMin}
                />
              )}
              <CottageActions
                roomId={room.id}
                roomName={room.name}
                isOwner={room.isOwner}
                closedAt={room.closedAt}
              />
            </div>
          )}
        </div>
      </header>

      {!isClosed && connectionStatus !== 'connected' && (
        <p
          className={`${styles.connectionStatus} ${connectionStatus === 'error' ? styles.statusAlert : ''}`}
          role={connectionStatus === 'error' ? 'alert' : 'status'}
        >
          {connectionStatus === 'error' && socketError
            ? socketError
            : connectionStatus === 'connecting'
              ? copy.room.connecting
              : copy.room.reconnecting}
        </p>
      )}

      {isClosed ? (
        <section aria-labelledby="closed-cottage-title" className={styles.closedCard}>
          <p className={styles.closedBadge}>{copy.home.closedCottageBadge}</p>
          <h2 className={styles.closedTitle} id="closed-cottage-title">
            {copy.home.closedCottageTitle}
          </h2>
          <p className={styles.closedDescription}>{copy.home.closedCottageDescription}</p>
        </section>
      ) : (
        <>
          <div className={styles.stage}>
            <div className={styles.panelLayer}>
              <CottagePanel
                id="neighbours"
                title={neighbourPanelTitle}
                icon={Users}
                state={panelStates.neighbours}
                mobileActive={mobileOpenPanel === 'neighbours'}
                onCollapse={() => collapsePanel('neighbours')}
                onClose={() => closePanel('neighbours')}
              >
                <p className={styles.memberCount}>{memberCount}</p>
                {snapshot ? (
                  <ul aria-label={copy.room.neighboursLabel} className={styles.members}>
                    {snapshot.members.map((member) => (
                      <li className={styles.member} key={member.userId}>
                        <span aria-hidden="true" className={styles.memberAvatar}>
                          {member.displayName.trim().slice(0, 1).toLocaleUpperCase() || 'N'}
                        </span>
                        <span className={styles.memberIdentity}>
                          <span className={styles.memberName}>{member.displayName}</span>{' '}
                          {snapshot.hostId === member.userId && (
                            <span className={styles.hostLabel}>{copy.member.hostLabel}</span>
                          )}
                        </span>
                        {member.userId === auth.data?.user.id && (
                          <span className={styles.youLabel}>{copy.cottage.youLabel}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.memberPending} role="status">
                    {copy.room.connecting}
                  </p>
                )}
              </CottagePanel>

              {timer && (
                <CottagePanel
                  id="timer"
                  title={copy.cottage.timerPanel}
                  icon={Clock3}
                  state={panelStates.timer}
                  mobileActive={mobileOpenPanel === 'timer'}
                  onCollapse={() => collapsePanel('timer')}
                  onClose={() => closePanel('timer')}
                >
                  <TimerPanel
                    timer={timer}
                    serverOffsetMs={clockOffsetMs}
                    isHost={snapshot?.hostId === auth.data?.user.id}
                    pending={pendingTimerAction !== null}
                    notice={timerNotice}
                    onAction={sendTimerAction}
                  />
                </CottagePanel>
              )}

              <CottagePanel
                id="chat"
                title={copy.cottage.chatPanel}
                icon={MessageCircle}
                state={panelStates.chat}
                mobileActive={mobileOpenPanel === 'chat'}
                onCollapse={() => collapsePanel('chat')}
                onClose={() => closePanel('chat')}
              >
                <ChatPanel
                  embedded
                  messages={messages}
                  ownUserId={auth.data?.user.id}
                  connected={connectionStatus === 'connected'}
                  onSend={sendChatMessage}
                />
              </CottagePanel>
            </div>

            {isMobileLayout && mobileOpenPanel === null && timer && (
              <MobileTimerChip
                timer={timer}
                serverOffsetMs={clockOffsetMs}
                onClick={() => toggleDockPanel('timer')}
              />
            )}
          </div>

          <nav aria-label={copy.cottage.panelDock} className={styles.dock}>
            <button
              aria-label={copy.cottage.openPanel(copy.cottage.timerPanel)}
              aria-pressed={
                isMobileLayout ? mobileOpenPanel === 'timer' : panelStates.timer !== 'closed'
              }
              className={styles.dockButton}
              onClick={() => toggleDockPanel('timer')}
              type="button"
            >
              <Clock3 aria-hidden="true" size={17} />
              <span>{copy.cottage.timerPanel}</span>
            </button>
            <button
              aria-label={copy.cottage.openPanel(copy.cottage.neighboursPanel)}
              aria-pressed={
                isMobileLayout
                  ? mobileOpenPanel === 'neighbours'
                  : panelStates.neighbours !== 'closed'
              }
              className={styles.dockButton}
              onClick={() => toggleDockPanel('neighbours')}
              type="button"
            >
              <Users aria-hidden="true" size={17} />
              <span>{copy.cottage.neighboursPanel}</span>
            </button>
            <button
              aria-label={copy.cottage.openPanel(copy.cottage.chatPanel)}
              aria-pressed={
                isMobileLayout ? mobileOpenPanel === 'chat' : panelStates.chat !== 'closed'
              }
              className={styles.dockButton}
              onClick={() => toggleDockPanel('chat')}
              type="button"
            >
              <MessageCircle aria-hidden="true" size={17} />
              <span>{copy.cottage.chatPanel}</span>
            </button>
            {fullscreenSupported && (
              <button
                aria-label={
                  fullscreenActive ? copy.cottage.exitFullscreen : copy.cottage.fullscreen
                }
                aria-pressed={fullscreenActive}
                className={styles.dockButton}
                onClick={() => void toggleFullscreen()}
                type="button"
              >
                {fullscreenActive ? (
                  <Minimize2 aria-hidden="true" size={17} />
                ) : (
                  <Maximize2 aria-hidden="true" size={17} />
                )}
                <span>
                  {fullscreenActive ? copy.cottage.exitFullscreen : copy.cottage.fullscreen}
                </span>
              </button>
            )}
          </nav>
        </>
      )}
    </main>
  );
}
