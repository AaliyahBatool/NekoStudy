import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';

import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from '@nekostudy/shared';
import { copy } from '../copy';
import { ApiError, getRoom } from '../lib/api-client';

export function CottagePage() {
  const { roomId = '' } = useParams();
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);

  const roomQuery = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => getRoom(roomId),
    enabled: roomId.length > 0,
    retry: false,
  });

  useEffect(() => {
    if (!roomId) return;

    const socket = io({
      withCredentials: true,
    }) as Socket<ServerToClientEvents, ClientToServerEvents>;

    socket.on('connect', () => {
      socket.emit('room:join', { roomId }, (response) => {
        if (!response.ok) {
          setSocketError(response.error.message);
          return;
        }

        setSocketError(null);
        setSnapshot(response.snapshot);
      });
    });

    socket.on('room:snapshot', (nextSnapshot) => {
      setSnapshot(nextSnapshot);
    });

    socket.on('connect_error', () => {
      setSocketError('Could not connect to the live cottage.');
    });

    return () => {
      if (socket.connected) {
        socket.emit('room:leave', {}, () => undefined);
      }

      socket.disconnect();
    };
  }, [roomId]);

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
  const memberCount = snapshot?.members.length ?? room.memberCount;

  return (
    <main className="cottage-page">
      <video
        autoPlay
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
        <p>
          {memberCount} {copy.member.plural}
        </p>

        {socketError && <p role="alert">{socketError}</p>}

        {snapshot && (
          <ul aria-label="Neighbours in this cottage">
            {snapshot.members.map((member) => (
              <li key={member.userId}>{member.displayName}</li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
