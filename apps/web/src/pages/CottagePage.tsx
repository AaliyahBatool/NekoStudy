import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, LoaderCircle, MapPin } from 'lucide-react';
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
import type { ChatSendResult } from '../components/ChatPanel';
import { DoorKeyPanel } from '../components/DoorKeyPanel';
import { TimerPanel } from '../components/TimerPanel';
import { TimerSettingsPanel } from '../components/TimerSettingsPanel';
import { LeafDecor } from '../components/LeafDecor';
import type { TimerAction } from '../components/TimerPanel';
import { useAuth } from '../features/auth/use-auth';
import { ApiError, getRoom } from '../lib/api-client';
import styles from './CottagePage.module.css';

type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

type TimerActionAck = (error: Error | null, response?: SocketAck<{ timer: TimerState }>) => void;
type TimedSocket = ReturnType<Socket<ServerToClientEvents, ClientToServerEvents>['timeout']>;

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
  if (room.closedAt && !room.isOwner) {
    return (
      <main className={styles.statePage}>
        <div aria-hidden="true" className={styles.scene}>
          <img alt="" className={styles.sceneMedia} src={room.scene.thumbnailUrl} />
        </div>

        <section className={styles.closedCard} aria-labelledby="closed-cottage-title">
          <p className={styles.closedEyebrow}>{room.name}</p>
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
      <LeafDecor variant="cottage" />

      <header className={styles.topbar}>
        <Link className={styles.backLink} to="/">
          <ArrowLeft aria-hidden="true" size={16} />
          {copy.brand.name}
        </Link>
        <p className={styles.viewTag}>
          <MapPin aria-hidden="true" size={14} />
          <span className={styles.viewName}>{room.scene.name}</span>
        </p>
      </header>

      <div className={styles.stage}>
        <section className={styles.intro} aria-labelledby="cottage-title">
          <p className={styles.eyebrow}>{copy.room.eyebrow}</p>
          <h1 className={styles.title} id="cottage-title">
            {room.name}
          </h1>
          <p className={styles.memberCount}>{memberCount}</p>

          {isClosed && <p className={styles.closedBadge}>{copy.home.closedCottageBadge}</p>}

          {!isClosed && connectionStatus === 'connecting' && (
            <p className={styles.status} role="status">
              {copy.room.connecting}
            </p>
          )}
          {!isClosed && connectionStatus === 'reconnecting' && (
            <p className={styles.status} role="status">
              {copy.room.reconnecting}
            </p>
          )}
          {!isClosed && connectionStatus === 'error' && socketError && (
            <p className={`${styles.status} ${styles.statusAlert}`} role="alert">
              {socketError}
            </p>
          )}

          {snapshot && (
            <div className={styles.neighbours}>
              <p className={styles.neighboursLabel}>{copy.member.Plural}</p>
              <ul aria-label={copy.room.neighboursLabel} className={styles.members}>
                {snapshot.members.map((member) => (
                  <li className={styles.member} key={member.userId}>
                    <span
                      aria-label={copy.member.status[member.status]}
                      className={styles.memberMark}
                      data-status={member.status}
                      role="img"
                    />
                    <span className={styles.memberName}>{member.displayName}</span>{' '}
                    {snapshot.hostId === member.userId && (
                      <span className={styles.hostLabel}>{copy.member.hostLabel}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <div className={styles.tools}>
          {timer && (
            <TimerPanel
              timer={timer}
              serverOffsetMs={clockOffsetMs}
              isHost={snapshot?.hostId === auth.data?.user.id}
              pending={pendingTimerAction !== null}
              notice={timerNotice}
              onAction={sendTimerAction}
            />
          )}
          {!isClosed && (
            <ChatPanel
              messages={messages}
              ownUserId={auth.data?.user.id}
              connected={connectionStatus === 'connected'}
              onSend={sendChatMessage}
            />
          )}
          {room.isOwner && (
            <TimerSettingsPanel
              roomId={room.id}
              focusMin={room.focusMin}
              shortBreakMin={room.shortBreakMin}
              longBreakMin={room.longBreakMin}
            />
          )}
          {room.isOwner && room.inviteUrl && (
            <DoorKeyPanel inviteUrl={room.inviteUrl} closedAt={room.closedAt} />
          )}
          <CottageActions
            roomId={room.id}
            roomName={room.name}
            isOwner={room.isOwner}
            closedAt={room.closedAt}
          />
        </div>
      </div>
    </main>
  );
}
