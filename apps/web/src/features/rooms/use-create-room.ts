import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createRoom } from '../../lib/api-client';
import { ROOMS_QUERY_KEY } from './use-rooms';

export function useCreateRoom() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createRoom,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ROOMS_QUERY_KEY });
    },
  });
}
