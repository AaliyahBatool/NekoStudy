import { createServer } from 'node:http';

import { Server as SocketIOServer } from 'socket.io';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketAck,
  TimerState,
  TimerStateEvent,
} from '@nekostudy/shared';
import type { SocketData } from '../../types/socket.js';

import { applyTimerAction } from '../../services/timer/timer-service.js';
import { TimerError } from '../../services/timer/timer-service-error.js';
import { registerTimerHandler } from './timer.js';

vi.mock('../../services/timer/timer-service.js', () => ({
  applyTimerAction: vi.fn(),
}));

vi.mock('../../services/timer/timer-service-error.js', () => ({
  TimerError: class TimerError extends Error {
    code: string;

    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

type TestSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

let ioServer: TestSocketServer | undefined;
const clients: TestClient[] = [];
const roomId = '3f2a702d-e93d-46d2-8db2-2478ebda3abc';
const ownerId = 'c8ed6700-90e8-47bc-99c6-5c6823943c45';

afterEach(async () => {
  clients.splice(0).forEach((client) => client.close());

  if (ioServer) {
    await ioServer.close();
    ioServer = undefined;
  }
  vi.clearAllMocks();
});

function connect(client: TestClient): Promise<void> {
  return new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
  });
}

function nextTimerState(client: TestClient): Promise<TimerStateEvent> {
  return new Promise((resolve) => client.once('timer:state', resolve));
}

async function connectClients(userId: string | undefined): Promise<[TestClient, TestClient]> {
  const httpServer = createServer();
  ioServer = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer);

  ioServer.on('connection', (socket) => {
    socket.data.userId = userId;
    void socket.join(`room:${roomId}`);
    registerTimerHandler(ioServer!, socket);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(0, '127.0.0.1', resolve);
  });

  const address = httpServer.address();
  if (!address || typeof address === 'string') throw new Error('No test server address');
  const url = `http://127.0.0.1:${address.port}`;
  const firstClient = createClient(url, { transports: ['websocket'], reconnection: false });
  const secondClient = createClient(url, { transports: ['websocket'], reconnection: false });
  clients.push(firstClient, secondClient);
  await Promise.all([connect(firstClient), connect(secondClient)]);
  return [firstClient, secondClient];
}

function emitStart(
  client: TestClient,
  payload: { roomId: string; expectedVersion: number },
): Promise<SocketAck<{ timer: TimerState }>> {
  return new Promise((resolve) => client.emit('timer:start', payload, resolve));
}

describe('timer socket handler', () => {
  it('broadcasts timer:state to both connected cottage clients after a successful action', async () => {
    const timer: TimerState = {
      mode: 'focus',
      startedAt: '2026-12-22T12:00:00.000Z',
      durationMs: 25 * 60_000,
      pausedAt: null,
      accumulatedMs: 0,
      cycleCount: 0,
      version: 1,
      settings: {
        focusMin: 25,
        shortBreakMin: 5,
        longBreakMin: 15,
        cyclesBeforeLong: 4,
      },
    };
    vi.mocked(applyTimerAction).mockResolvedValue({ timer, reason: 'started' });
    const [firstClient, secondClient] = await connectClients(ownerId);

    const firstEvent = nextTimerState(firstClient);
    const secondEvent = nextTimerState(secondClient);
    const ack = emitStart(firstClient, { roomId, expectedVersion: 0 });

    const [firstPayload, secondPayload, response] = await Promise.all([
      firstEvent,
      secondEvent,
      ack,
    ]);

    expect(response).toEqual({ ok: true, timer });
    expect(firstPayload).toMatchObject({ roomId, timer, reason: 'started' });
    expect(secondPayload).toEqual(firstPayload);
    expect(firstPayload.serverTime).toEqual(expect.any(String));
    expect(applyTimerAction).toHaveBeenCalledWith(ownerId, 'start', { roomId, expectedVersion: 0 });
  });

  it('acks an invalid payload without calling the service or broadcasting', async () => {
    const [firstClient, secondClient] = await connectClients(ownerId);
    const firstEvent = vi.fn();
    const secondEvent = vi.fn();
    firstClient.on('timer:state', firstEvent);
    secondClient.on('timer:state', secondEvent);

    const response = await emitStart(firstClient, { roomId: 'not-a-uuid', expectedVersion: -1 });

    expect(response).toEqual({
      ok: false,
      error: { code: 'INVALID_PAYLOAD', message: 'Invalid timer action payload' },
    });
    expect(applyTimerAction).not.toHaveBeenCalled();
    expect(firstEvent).not.toHaveBeenCalled();
    expect(secondEvent).not.toHaveBeenCalled();
  });

  it('acks a TimerError and does not broadcast timer state', async () => {
    vi.mocked(applyTimerAction).mockRejectedValue(
      new TimerError('STALE_STATE', 'Timer state changed. Refresh to get the latest state.'),
    );
    const [firstClient, secondClient] = await connectClients(ownerId);
    const firstEvent = vi.fn();
    const secondEvent = vi.fn();
    firstClient.on('timer:state', firstEvent);
    secondClient.on('timer:state', secondEvent);

    const response = await emitStart(firstClient, { roomId, expectedVersion: 4 });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(response).toEqual({
      ok: false,
      error: {
        code: 'STALE_STATE',
        message: 'Timer state changed. Refresh to get the latest state.',
      },
    });
    expect(firstEvent).not.toHaveBeenCalled();
    expect(secondEvent).not.toHaveBeenCalled();
  });

  it('requires an authenticated socket user', async () => {
    const [firstClient, secondClient] = await connectClients(undefined);
    const firstEvent = vi.fn();
    const secondEvent = vi.fn();
    firstClient.on('timer:state', firstEvent);
    secondClient.on('timer:state', secondEvent);

    const response = await emitStart(firstClient, { roomId, expectedVersion: 0 });

    expect(response).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
    expect(applyTimerAction).not.toHaveBeenCalled();
    expect(firstEvent).not.toHaveBeenCalled();
    expect(secondEvent).not.toHaveBeenCalled();
  });
});
