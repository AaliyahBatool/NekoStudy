import { useMutation, useQueryClient } from '@tanstack/react-query';
import { closeRoom, deleteRoom, leaveRoom } from '../../lib/api-client';
import { ROOMS_QUERY_KEY } from './use-rooms';

function useRoomLifecycleMutation<TData>(roomId: string, mutationFn: () => Promise<TData>) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ROOMS_QUERY_KEY });
    },
  });
}

export function useCloseRoom(roomId: string) {
  return useRoomLifecycleMutation(roomId, () => closeRoom(roomId));
}

export function useDeleteRoom(roomId: string) {
  return useRoomLifecycleMutation(roomId, () => deleteRoom(roomId));
}

export function useLeaveRoom(roomId: string) {
  return useRoomLifecycleMutation(roomId, () => leaveRoom(roomId));
}
