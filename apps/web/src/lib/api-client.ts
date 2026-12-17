import { copy } from '../copy';

export interface Scene {
  id: string;
  name: string;
  category: string;
  thumbnailUrl: string;
  ambientAudioUrl: string | null;
}

export interface ApiHealth {
  status: string;
  database?: string;
  redis?: string;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  timezone: string;
  createdAt: string;
}

export interface Session {
  user: User;
  ownedRoomCount: number;
}

export interface SignupInput {
  email: string;
  password: string;
  displayName: string;
  timezone: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface InvitePreview {
  state: 'valid' | 'revoked' | 'expired' | 'full';
  roomName: string;
  ownerName: string;
  sceneThumbnailUrl: string;
  memberCount: number;
}

export interface AcceptedInvite {
  roomId: string;
}

export interface CottageRoom {
  id: string;
  name: string;
  isOwner: boolean;
  memberCount: number;
  closedAt: string | null;
  scene: {
    name: string;
    assetUrl: string;
    thumbnailUrl: string;
    ambientAudioUrl: string | null;
  };
}

export interface CreateRoomInput {
  name: string;
  sceneId: string;
}

export interface RoomInvite {
  url: string;
  expiresAt: string;
}

export interface ActiveRoomInvite {
  createdAt: string;
  expiresAt: string;
}

export function createRoom(input: CreateRoomInput): Promise<{ room: CottageRoom }> {
  return request<{ room: CottageRoom }>('/api/v1/rooms', {
    method: 'POST',
    body: input,
    csrf: true,
  });
}

export function createInvite(roomId: string): Promise<RoomInvite> {
  return request<RoomInvite>('/api/v1/rooms/' + encodeURIComponent(roomId) + '/invites', {
    method: 'POST',
    body: {},
    csrf: true,
  });
}

export async function getActiveInvite(roomId: string): Promise<ActiveRoomInvite | null> {
  try {
    return await request<ActiveRoomInvite>(
      '/api/v1/rooms/' + encodeURIComponent(roomId) + '/invites/active',
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function revokeInvite(roomId: string): Promise<void> {
  return request<void>('/api/v1/rooms/' + encodeURIComponent(roomId) + '/invites/active', {
    method: 'DELETE',
    csrf: true,
  });
}

export function closeRoom(roomId: string): Promise<{ room: CottageRoom }> {
  return request<{ room: CottageRoom }>('/api/v1/rooms/' + encodeURIComponent(roomId) + '/close', {
    method: 'POST',
    body: {},
    csrf: true,
  });
}

export function deleteRoom(roomId: string): Promise<void> {
  return request<void>('/api/v1/rooms/' + encodeURIComponent(roomId), {
    method: 'DELETE',
    csrf: true,
  });
}

export function leaveRoom(roomId: string): Promise<void> {
  return request<void>('/api/v1/rooms/' + encodeURIComponent(roomId) + '/members/me', {
    method: 'DELETE',
    csrf: true,
  });
}

export function getRoom(roomId: string): Promise<{ room: CottageRoom }> {
  return request<{ room: CottageRoom }>(`/api/v1/rooms/${encodeURIComponent(roomId)}`);
}

export function getInvitePreview(token: string): Promise<InvitePreview> {
  return request<InvitePreview>(`/api/v1/invites/${encodeURIComponent(token)}`);
}

export function acceptInvite(token: string): Promise<AcceptedInvite> {
  return request<AcceptedInvite>(`/api/v1/invites/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: {},
    csrf: true,
  });
}

export function listRooms(): Promise<{ rooms: CottageRoom[] }> {
  return request<{ rooms: CottageRoom[] }>('/api/v1/rooms');
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let refreshing: Promise<void> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    csrf?: boolean;
  } = {},
  retryOnUnauthorized = true,
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.csrf) {
    headers['x-csrf-protection'] = '1';
  }

  let response: Response;

  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } catch {
    throw new ApiError(copy.errors.network, 0, 'NETWORK_ERROR');
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const body = isRecord(payload) && isRecord(payload.error) ? payload.error : null;

    const message =
      body && typeof body.message === 'string' ? body.message : copy.errors.unexpected;

    const code = body && typeof body.code === 'string' ? body.code : 'UNKNOWN_ERROR';

    if (response.status === 401 && retryOnUnauthorized && !path.startsWith('/api/v1/auth/')) {
      await refreshOnce();
      return request<T>(path, options, false);
    }

    throw new ApiError(message, response.status, code);
  }

  return payload as T;
}

export function getScenes(): Promise<Scene[]> {
  return request<Scene[]>('/api/v1/scenes');
}

export function getHealth(): Promise<ApiHealth> {
  return request<ApiHealth>('/api/v1/health');
}

export async function getSession(): Promise<Session> {
  return request<Session>('/api/v1/me');
}

export async function refreshSession(): Promise<void> {
  await request<void>('/api/v1/auth/refresh', {
    method: 'POST',
    csrf: true,
  });
}

function refreshOnce(): Promise<void> {
  refreshing ??= refreshSession().finally(() => {
    refreshing = null;
  });

  return refreshing;
}

export async function restoreSession(): Promise<Session | null> {
  try {
    return await getSession();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }

    throw error;
  }
}

export function login(input: LoginInput): Promise<{ user: User }> {
  return request<{ user: User }>('/api/v1/auth/login', {
    method: 'POST',
    body: input,
  });
}

export function signup(input: SignupInput): Promise<{ user: User }> {
  return request<{ user: User }>('/api/v1/auth/signup', {
    method: 'POST',
    body: input,
  });
}

export async function logout(): Promise<void> {
  await request<void>('/api/v1/auth/logout', {
    method: 'POST',
    csrf: true,
  });
}
