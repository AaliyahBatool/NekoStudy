import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';

import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from '@nekostudy/shared';
import { copy } from '../copy';
import { CottageActions } from '../components/CottageActions';
import { DoorKeyPanel } from '../components/DoorKeyPanel';
import { ApiError, getRoom } from '../lib/api-client';

type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export function CottagePage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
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
    let exitNotice: string | undefined;

    socket.on('connect', () => {
      setConnectionStatus('connecting');

      socket.emit('room:join', { roomId }, (response) => {
        if (!response.ok) {
          setSocketError(response.error.message);
          setConnectionStatus('error');
          return;
        }

        setSocketError(null);
        setSnapshot(response.snapshot);
        setConnectionStatus('connected');
      });
    });

    socket.on('disconnect', () => {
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
      if (socket.connected) {
        socket.emit('room:leave', {}, () => undefined);
      }

      socket.disconnect();
    };
  }, [navigate, roomId, roomQuery.data?.room.closedAt]);

  if (roomQuery.isPending) {
    return (
      <main className="cottage-loading" role="status">
        Loading cottage…
      </main>
    );
  }

  if (roomQuery.isError) {
    const message =
      roomQuery.error instanceof ApiError ? roomQuery.error.message : copy.errors.unexpected;

    return (
      <main className="cottage-loading" role="alert">
        {message}
      </main>
    );
  }

  const { room } = roomQuery.data;
  if (room.closedAt && !room.isOwner) {
    return (
      <main className="cottage-loading">
        <section aria-labelledby="closed-cottage-title">
          <p className="eyebrow">{room.name}</p>
          <h1 id="closed-cottage-title">{copy.home.closedCottageTitle}</h1>
          <p>{copy.home.closedCottageDescription}</p>
          <Link className="text-button" to="/">
            {copy.home.homeButton}
          </Link>
        </section>
      </main>
    );
  }
  const memberCount = snapshot
    ? `${snapshot.members.length} here · ${room.memberCount} ${copy.member.plural}`
    : `${room.memberCount} ${copy.member.plural}`;

  return (
    <main className="cottage-page">
      <video
        autoPlay={!prefersReducedMotion}
        className="cottage-background"
        loop
        muted
        playsInline
        poster={room.scene.thumbnailUrl}
        src={room.scene.assetUrl}
        aria-hidden="true"
      />

      <div className="cottage-overlay" aria-hidden="true" />

      <section className="cottage-content">
        <Link className="cottage-home-link" to="/">
          ← {copy.brand.name}
        </Link>
        <p className="eyebrow">{room.scene.name}</p>
        <h1>{room.name}</h1>
        <p>{memberCount}</p>

        {!room.closedAt && connectionStatus === 'connecting' && (
          <p role="status">Connecting to cottage…</p>
        )}
        {!room.closedAt && connectionStatus === 'reconnecting' && (
          <p role="status">Connection lost. Reconnecting…</p>
        )}
        {!room.closedAt && connectionStatus === 'error' && socketError && (
          <p role="alert">{socketError}</p>
        )}

        {snapshot && (
          <ul aria-label="Neighbours in this cottage">
            {snapshot.members.map((member) => (
              <li key={member.userId}>
                <span>{member.displayName}</span>{' '}
                {snapshot.hostId === member.userId && (
                  <span className="cottage-host-label">{copy.member.hostLabel}</span>
                )}
              </li>
            ))}
          </ul>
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
      </section>
    </main>
  );
}
