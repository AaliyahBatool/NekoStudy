import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createInvite, getActiveInvite, revokeInvite } from '../../lib/api-client';

export const roomInviteQueryKey = (roomId: string) => ['room', roomId, 'active-invite'] as const;

export function useActiveInvite(roomId: string) {
  return useQuery({
    queryKey: roomInviteQueryKey(roomId),
    queryFn: () => getActiveInvite(roomId),
    retry: false,
  });
}

export function useCreateInvite(roomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => createInvite(roomId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: roomInviteQueryKey(roomId) });
    },
  });
}

export function useRevokeInvite(roomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => revokeInvite(roomId),
    onSuccess: () => {
      queryClient.setQueryData(roomInviteQueryKey(roomId), null);
    },
  });
}
