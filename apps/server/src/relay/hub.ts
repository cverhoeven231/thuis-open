/**
 * App WebSocket connections: sends snapshots, batches state changes of
 * approved entities, and runs commands/requests on behalf of clients.
 */
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';
import type { HassEntity, ServerMessage } from '@thuis/shared';
import { toCommandError } from '../errors';
import type { HomeService } from '../home';
import type { Logger } from '../logger';
import type { PresenceService } from '../presence/service';
import { sanitizeEntity } from './sanitize';

export const WS_MAX_PAYLOAD = 16 * 1024;
/** Close code for an unauthenticated or revoked session (app-defined range 4000–4999). */
export const WS_CLOSE_UNAUTHORIZED = 4401;

const envelopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping'), t: z.number() }),
  z.object({ type: z.literal('command'), id: z.string().min(1).max(64), command: z.unknown() }),
  z.object({ type: z.literal('request'), id: z.string().min(1).max(64), request: z.unknown() }),
]);

/** Allows short bursts (a slider drag) but caps the sustained rate. */
class TokenBucket {
  private tokens: number;
  private last = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly perSecond: number,
  ) {
    this.tokens = capacity;
  }

  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

interface Client {
  socket: WebSocket;
  sessionId: string | null;
  bucket: TokenBucket;
  alive: boolean;
}

export interface RelayHubOptions {
  batchMs?: number;
  commandsPerSecond?: number;
  heartbeatMs?: number;
  /** Clients that cannot keep up (more than this queued) are disconnected. */
  maxBufferedBytes?: number;
}

export class RelayHub {
  private readonly clients = new Set<Client>();
  private readonly pending = new Map<string, HassEntity | null>();
  private flushTimer: NodeJS.Timeout | null = null;
  private readonly heartbeat: NodeJS.Timeout;
  private readonly opts: Required<RelayHubOptions>;

  constructor(
    private readonly home: HomeService,
    private readonly logger: Logger,
    options: RelayHubOptions = {},
    private readonly presence: PresenceService | null = null,
  ) {
    this.opts = {
      batchMs: options.batchMs ?? 50,
      commandsPerSecond: options.commandsPerSecond ?? 20,
      heartbeatMs: options.heartbeatMs ?? 30_000,
      maxBufferedBytes: options.maxBufferedBytes ?? 1024 * 1024,
    };
    home.on('state', (entityId, entity) => this.queueState(entityId, entity));
    home.on('status', (status) => {
      this.flush();
      this.broadcast({ type: 'status', status });
    });
    home.on('robot_pose', (pose) => this.broadcast({ type: 'robot_pose', pose }));
    home.on('todo', (entityId, items) => this.broadcast({ type: 'todo_items', entityId, items }));
    home.on('snapshot', () => this.broadcastSnapshot());
    home.on('plan', (plan) => this.broadcast({ type: 'plan', plan }));
    presence?.on('change', (people) => this.broadcast({ type: 'presence', people }));
    // Detects iPads that went to sleep without closing the socket.
    this.heartbeat = setInterval(() => this.checkAlive(), this.opts.heartbeatMs);
    this.heartbeat.unref();
  }

  get size(): number {
    return this.clients.size;
  }

  attach(socket: WebSocket, sessionId: string | null): void {
    const client: Client = {
      socket,
      sessionId,
      bucket: new TokenBucket(this.opts.commandsPerSecond, this.opts.commandsPerSecond),
      alive: true,
    };
    this.clients.add(client);
    socket.on('pong', () => {
      client.alive = true;
    });
    socket.on('message', (data, isBinary) => {
      void this.onMessage(client, data, isBinary);
    });
    socket.on('close', () => this.clients.delete(client));
    socket.on('error', (error) => this.logger.debug({ err: error.message }, 'App WebSocket error'));

    this.send(client, JSON.stringify({ type: 'snapshot', snapshot: this.home.snapshot() } satisfies ServerMessage));
    if (this.presence) this.send(client, JSON.stringify({ type: 'presence', people: this.presence.people() } satisfies ServerMessage));
    const pose = this.home.robotPose();
    if (pose) this.send(client, JSON.stringify({ type: 'robot_pose', pose } satisfies ServerMessage));
  }

  /** Disconnects every socket of a session that was logged out or revoked. */
  closeSession(sessionId: string): void {
    for (const client of this.clients) {
      if (client.sessionId === sessionId) client.socket.close(WS_CLOSE_UNAUTHORIZED, 'Session ended');
    }
  }

  close(): void {
    clearInterval(this.heartbeat);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    for (const client of this.clients) client.socket.close(1001, 'Server stopping');
    this.clients.clear();
  }

  // --- outgoing ------------------------------------------------------------------

  private queueState(entityId: string, entity: HassEntity | null): void {
    if (!this.home.isMapped(entityId)) return;
    this.pending.set(entityId, entity);
    this.flushTimer ??= setTimeout(() => this.flush(), this.opts.batchMs);
  }

  private flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (this.pending.size === 0) return;
    const changed: Record<string, HassEntity> = {};
    const removed: string[] = [];
    for (const [entityId, entity] of this.pending) {
      if (entity) changed[entityId] = sanitizeEntity(entity);
      else removed.push(entityId);
    }
    this.pending.clear();
    this.broadcast({ type: 'states', changed, removed });
  }

  private broadcastSnapshot(): void {
    // The snapshot already contains every pending change.
    this.pending.clear();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.broadcast({ type: 'snapshot', snapshot: this.home.snapshot() });
  }

  private broadcast(message: ServerMessage): void {
    if (this.clients.size === 0) return;
    const json = JSON.stringify(message);
    for (const client of this.clients) this.send(client, json);
  }

  private reply(client: Client, message: ServerMessage): void {
    this.send(client, JSON.stringify(message));
  }

  private send(client: Client, json: string): void {
    const { socket } = client;
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > this.opts.maxBufferedBytes) {
      this.logger.warn({}, 'Dropping slow app client');
      socket.terminate();
      return;
    }
    socket.send(json);
  }

  private checkAlive(): void {
    for (const client of this.clients) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      client.socket.ping();
    }
  }

  // --- incoming ------------------------------------------------------------------

  private async onMessage(client: Client, data: RawData, isBinary: boolean): Promise<void> {
    let parsed: unknown;
    try {
      if (isBinary) throw new Error('binary');
      parsed = JSON.parse(data.toString());
    } catch {
      this.reply(client, { type: 'error', error: { code: 'bad_request', message: 'Invalid message (not JSON)' } });
      return;
    }
    const envelope = envelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      this.reply(client, { type: 'error', error: { code: 'bad_request', message: 'Unknown message type' } });
      return;
    }

    const message = envelope.data;
    switch (message.type) {
      case 'ping':
        this.reply(client, { type: 'pong', t: message.t });
        return;
      case 'command': {
        if (!client.bucket.take()) {
          this.reply(client, { type: 'command_result', id: message.id, ok: false, error: rateLimited() });
          return;
        }
        const outcome = await this.home.runCommand(message.command);
        this.reply(client, outcome.ok ? { type: 'command_result', id: message.id, ok: true } : { type: 'command_result', id: message.id, ok: false, error: outcome.error });
        return;
      }
      case 'request': {
        if (!client.bucket.take()) {
          this.reply(client, { type: 'response', id: message.id, ok: false, error: rateLimited() });
          return;
        }
        try {
          const data = await this.home.handleRequest(message.request);
          this.reply(client, { type: 'response', id: message.id, ok: true, data });
        } catch (error) {
          this.reply(client, { type: 'response', id: message.id, ok: false, error: toCommandError(error) });
        }
        return;
      }
    }
  }
}

function rateLimited() {
  return { code: 'rate_limited' as const, message: 'Too many commands at once; try again shortly' };
}
