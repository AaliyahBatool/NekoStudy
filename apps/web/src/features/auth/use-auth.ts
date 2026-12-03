import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  login,
  logout,
  restoreSession,
  signup,
  type LoginInput,
  type SignupInput,
} from '../../lib/api-client';

export const SESSION_QUERY_KEY = ['session'] as const;

export function useAuth() {
  return useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: restoreSession,
    staleTime: 60_000,
    retry: false,
  });
}

async function reloadSession(queryClient: ReturnType<typeof useQueryClient>) {
  await queryClient.fetchQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: restoreSession,
    staleTime: 0,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: LoginInput) => login(input),
    onSuccess: () => reloadSession(queryClient),
  });
}

export function useSignup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: SignupInput) => signup(input),
    onSuccess: () => reloadSession(queryClient),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
    },
  });
}
