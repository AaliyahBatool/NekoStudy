import { useMemo } from 'react';

import type { CottageRoom } from '../../lib/api-client';
import { useRooms } from './use-rooms';

export function useMyCottages() {
  const rooms = useRooms();
  const roomsData = rooms.data?.rooms;

  const ownedRooms = useMemo(() => roomsData?.filter((room) => room.isOwner) ?? [], [roomsData]);
  const joinedRooms = useMemo(() => roomsData?.filter((room) => !room.isOwner) ?? [], [roomsData]);
  // The API lists cottages newest first, so the oldest owned cottage is the last one.
  const defaultCottage: CottageRoom | null = ownedRooms.at(-1) ?? null;

  return { rooms, ownedRooms, joinedRooms, defaultCottage };
}
