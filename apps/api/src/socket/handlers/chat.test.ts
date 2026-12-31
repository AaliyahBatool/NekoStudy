import { createServer } from 'node:http';

import { Server as SocketIOServer } from 'socket.io';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatMessage,
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketAck,
} from '@nekostudy/shared';
import type { SocketData } from '../../types/socket.js';
import { ChatError } from '../../services/chat/chat-service-error.js';
import { sendChatMessage } from '../../services/chat/chat-service.js';
import { registerChatHandler } from './chat.js';

vi.mock('../../services/chat/chat-service.js', () => ({ sendChatMessage: vi.fn() }));

type TestSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

let ioServer: TestSocketServer | undefined;
const clients: TestClient[] = [];
const roomId = '166c144d-20bc-4a99-97f0-5da41f38013f';
const userId = '41277e1a-3256-4b8b-b19c-cc822aa4c627';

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

async function connectClients(): Promise<[TestClient, TestClient]> {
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
    registerChatHandler(ioServer!, socket);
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

function send(client: TestClient, payload: { roomId: string; text: string }): Promise<SocketAck> {
  return new Promise((resolve) => client.emit('chat:send', payload, resolve));
}

describe('chat socket handler', () => {
  it('acks an invalid payload without calling the service or broadcasting', async () => {
    const [first, second] = await connectClients();
    const firstMessage = vi.fn();
    const secondMessage = vi.fn();
    first.on('chat:message', firstMessage);
    second.on('chat:message', secondMessage);

    const response = await send(first, { roomId: 'invalid', text: 'hello' });

    expect(response).toEqual({
      ok: false,
      error: { code: 'INVALID_PAYLOAD', message: 'Invalid chat message payload.' },
    });
    expect(sendChatMessage).not.toHaveBeenCalled();
    expect(firstMessage).not.toHaveBeenCalled();
    expect(secondMessage).not.toHaveBeenCalled();
  });

  it.each([
    [new ChatError('FORBIDDEN', 'You must be in this cottage to send a message.'), 'FORBIDDEN'],
    [new ChatError('RATE_LIMITED', 'You are sending messages too quickly.'), 'RATE_LIMITED'],
  ] as const)('acks %s and does not broadcast a failed message', async (error, code) => {
    vi.mocked(sendChatMessage).mockRejectedValue(error);
    const [first, second] = await connectClients();
    const firstMessage = vi.fn();
    const secondMessage = vi.fn();
    first.on('chat:message', firstMessage);
    second.on('chat:message', secondMessage);

    const response = await send(first, { roomId, text: 'hello' });

    expect(response).toEqual({ ok: false, error: { code, message: error.message } });
    expect(firstMessage).not.toHaveBeenCalled();
    expect(secondMessage).not.toHaveBeenCalled();
  });

  it('broadcasts a successful message to both clients in the cottage', async () => {
    const message: ChatMessage = {
      id: 'message-1',
      userId,
      displayName: 'Mina',
      text: 'hello',
      createdAt: '2026-12-22T12:00:00.000Z',
    };
    vi.mocked(sendChatMessage).mockResolvedValue(message);
    const [first, second] = await connectClients();
    const firstEvent = new Promise<{ roomId: string; message: ChatMessage }>((resolve) =>
      first.once('chat:message', resolve),
    );
    const secondEvent = new Promise<{ roomId: string; message: ChatMessage }>((resolve) =>
      second.once('chat:message', resolve),
    );

    const [firstPayload, secondPayload, response] = await Promise.all([
      firstEvent,
      secondEvent,
      send(first, { roomId, text: 'hello' }),
    ]);

    expect(response).toEqual({ ok: true });
    expect(firstPayload).toEqual({ roomId, message });
    expect(secondPayload).toEqual(firstPayload);
    expect(sendChatMessage).toHaveBeenCalledWith(userId, { roomId, text: 'hello' });
  });
});
