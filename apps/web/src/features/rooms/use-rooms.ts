import { useQuery } from '@tanstack/react-query';
import { listRooms } from '../../lib/api-client';

export const ROOMS_QUERY_KEY = ['rooms'] as const;

export function useRooms() {
  return useQuery({
    queryKey: ROOMS_QUERY_KEY,
    queryFn: listRooms,
  });
}
