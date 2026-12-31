import { useMutation, useQueryClient } from '@tanstack/react-query';

import { updateRoomSettings, type UpdateRoomSettingsInput } from '../../lib/api-client';

export function useRoomSettings(roomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateRoomSettingsInput) => updateRoomSettings(roomId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['room', roomId] });
    },
  });
}
