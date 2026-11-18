/**
 * The single WebSocket connection to Home Assistant.
 *
 * Authenticates, subscribes to all entity states (compressed format) and to
 * whatever else was asked for (to-do list items), keeps the connection alive
 * with pings and reconnects with exponential backoff.
 * A rejected token is never retried automatically: repeated failed logins can
 * get the server's IP banned by Home Assistant.
 */
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { BackendStatus, HassEntity } from '@thuis/shared';
import { MESSAGES, ServiceError } from '../errors';
import { silentLogger, type Logger } from '../logger';
import { applyEntitiesEvent, type EntitiesEvent } from './compressedStates';

export type HaStatus = Omit<BackendStatus, 'mode'>;

export interface HaClientOptions {
  /** e.g. ws://homeassistant.local:8123/api/websocket */
  url: string;
  token: string;
  logger?: Logger;
  requestTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  pongTimeoutMs?: number;
  /** Time allowed from opening the socket until auth_ok. */
  authTimeoutMs?: number;
  backoff?: {
    initialMs?: number;
    maxMs?: number;
    /** A connection that lasted this long resets the backoff. */
    stableAfterMs?: number;
  };
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface HaMessage {
  type?: string;
  id?: number;
  success?: boolean;
  result?: unknown;
  error?: { code?: string; message?: string };
  event?: unknown;
  ha_version?: string;
  message?: string;
}

/** A command answered with a series of events under its own id (an Assist pipeline run). */
interface ActiveStream {
  onEvent: (event: unknown) => void;
  onLost: (error: Error) => void;
}

/** One command that answers with a series of events; see HaClient.stream. */
export interface HaStream {
  /** Home Assistant's answer to the command itself; the events follow it. */
  result: Promise<unknown>;
  /** Sends a binary message on the connection the stream runs on; dropped once that connection has gone. */
  sendBinary(data: Buffer): void;
  /** Stops passing on events; with `cancel`, also asks Home Assistant to stop the command. */
  close(cancel?: boolean): void;
}

/** A subscription that is renewed on every connection until it is stopped. */
interface Subscription {
  message: { type: string } & Record<string, unknown>;
  onEvent: (event: unknown) => void;
  onError: (error: Error) => void;
  /** Its id on the current connection, once sent. */
  id: number | null;
}

export interface HaClientEvents {
  status: [HaStatus];
  state: [string, HassEntity | null];
}

export class HaClient extends EventEmitter<HaClientEvents> {
  private readonly opts: Required<Omit<HaClientOptions, 'backoff'>> & {
    backoff: Required<NonNullable<HaClientOptions['backoff']>>;
  };
  private ws: WebSocket | null = null;
  private authenticated = false;
  private authFailed = false;
  private stopped = true;
  private nextId = 1;
  private subscriptionId: number | null = null;
  private awaitingInitialStates = false;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly subscriptions = new Set<Subscription>();
  private readonly subscriptionsById = new Map<number, Subscription>();
  private readonly streamsById = new Map<number, ActiveStream>();
  private readonly entityStates = new Map<string, HassEntity>();
  private attempt = 0;
  private connectedAt: number | null = null;
  private lastError: string | null = null;
  private haVersion: string | undefined;
  private timers: {
    reconnect?: NodeJS.Timeout;
    heartbeat?: NodeJS.Timeout;
    pong?: NodeJS.Timeout;
    auth?: NodeJS.Timeout;
  } = {};
  private currentStatus: HaStatus = { ha: 'connecting', since: new Date().toISOString() };

  constructor(options: HaClientOptions) {
    super();
    this.opts = {
      url: options.url,
      token: options.token,
      logger: options.logger ?? silentLogger,
      requestTimeoutMs: options.requestTimeoutMs ?? 10_000,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? 30_000,
      pongTimeoutMs: options.pongTimeoutMs ?? 10_000,
      authTimeoutMs: options.authTimeoutMs ?? 15_000,
      backoff: {
        initialMs: options.backoff?.initialMs ?? 1_000,
        maxMs: options.backoff?.maxMs ?? 30_000,
        stableAfterMs: options.backoff?.stableAfterMs ?? 60_000,
      },
    };
  }

  // --- public API ------------------------------------------------------------

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timers.reconnect);
    this.dropSocket();
  }

  /** Manual retry, also after auth_failed (e.g. once the token was fixed in HA). */
  reconnect(): void {
    this.stopped = false;
    this.authFailed = false;
    this.attempt = 0;
    clearTimeout(this.timers.reconnect);
    this.dropSocket();
    this.connect();
  }

  status(): HaStatus {
    return this.currentStatus;
  }

  states(): ReadonlyMap<string, HassEntity> {
    return this.entityStates;
  }

  /** Sends any HA WebSocket command and resolves with its `result`. */
  sendCommand<T = unknown>(message: { type: string } & Record<string, unknown>): Promise<T> {
    return this.request(message).promise as Promise<T>;
  }

  /**
   * Subscribes to a Home Assistant event stream (e.g. `todo/item/subscribe`),
   * now if connected and again after every reconnect. `onError` hears when
   * Home Assistant refuses it (it is tried again on the next connection).
   * Returns a function that ends it.
   */
  subscribe(
    message: { type: string } & Record<string, unknown>,
    onEvent: (event: unknown) => void,
    onError: (error: Error) => void = () => undefined,
  ): () => void {
    const sub: Subscription = { message, onEvent, onError, id: null };
    this.subscriptions.add(sub);
    if (this.authenticated) this.startSubscription(sub);
    return () => {
      if (!this.subscriptions.delete(sub) || sub.id === null) return;
      this.subscriptionsById.delete(sub.id);
      const subscription = sub.id;
      sub.id = null;
      this.request({ type: 'unsubscribe_events', subscription }).promise.catch(() => undefined);
    };
  }

  /**
   * Sends a command that answers with a series of events under its own id
   * (an Assist pipeline run) and passes them to `onEvent` until it is closed.
   * If the connection drops first, `onLost` hears it. Unlike subscriptions,
   * streams are not started again after a reconnect.
   */
  stream(
    message: { type: string } & Record<string, unknown>,
    onEvent: (event: unknown) => void,
    onLost: (error: Error) => void,
  ): HaStream {
    const ws = this.ws;
    const { id, promise } = this.request(message);
    if (ws && this.authenticated) this.streamsById.set(id, { onEvent, onLost });
    // A refused command sends no events.
    promise.catch(() => this.streamsById.delete(id));
    return {
      result: promise,
      sendBinary: (data) => {
        // Home Assistant drops the connection on an empty binary message.
        if (data.length === 0 || !this.streamsById.has(id) || this.ws !== ws || ws?.readyState !== WebSocket.OPEN) return;
        ws.send(data);
      },
      close: (cancel = false) => {
        if (!this.streamsById.delete(id) || !cancel || this.ws !== ws) return;
        this.request({ type: 'unsubscribe_events', subscription: id }).promise.catch(() => undefined);
      },
    };
  }

  async callService(
    domain: string,
    service: string,
    serviceData: Record<string, unknown> = {},
    target?: Record<string, unknown>,
    returnResponse = false,
  ): Promise<unknown> {
    const result = await this.sendCommand<{ response?: unknown } | null>({
      type: 'call_service',
      domain,
      service,
      service_data: serviceData,
      ...(target ? { target } : {}),
      return_response: returnResponse,
    });
    return returnResponse ? result?.response : result;
  }

  // --- connection lifecycle --------------------------------------------------

  private connect(): void {
    clearTimeout(this.timers.reconnect);
    this.setStatus({ ha: 'connecting' });
    const ws = new WebSocket(this.opts.url, { handshakeTimeout: this.opts.authTimeoutMs });
    this.ws = ws;
    this.authenticated = false;

    ws.on('message', (data) => {
      if (this.ws === ws) this.onRawMessage(data.toString());
    });
    ws.on('error', (error) => {
      if (this.ws !== ws) return;
      this.lastError = error.message;
      this.opts.logger.warn({ err: error.message }, 'Home Assistant connection error');
    });
    ws.on('close', () => {
      if (this.ws === ws) this.onClose();
    });
    this.timers.auth = setTimeout(() => {
      if (this.ws === ws && !this.authenticated) {
        this.lastError = 'authentication timed out';
        ws.terminate();
      }
    }, this.opts.authTimeoutMs);
  }

  private onClose(): void {
    const wasConnected = this.connectedAt !== null;
    if (wasConnected && Date.now() - (this.connectedAt ?? 0) >= this.opts.backoff.stableAfterMs) this.attempt = 0;
    this.dropSocket();
    if (this.stopped || this.authFailed) return;

    const delay = this.backoffDelay();
    this.attempt += 1;
    const detail = this.lastError ? ` (${this.lastError})` : '';
    this.setStatus({
      ha: 'disconnected',
      message: wasConnected
        ? `Lost the connection to Home Assistant${detail}`
        : `Cannot reach Home Assistant${detail}`,
      nextRetryAt: new Date(Date.now() + delay).toISOString(),
    });
    this.opts.logger.info({ delayMs: Math.round(delay) }, 'Reconnecting to Home Assistant');
    this.timers.reconnect = setTimeout(() => this.connect(), delay);
  }

  /** Closes the current socket (if any) and fails everything waiting on it. */
  private dropSocket(): void {
    const ws = this.ws;
    this.ws = null;
    this.authenticated = false;
    this.subscriptionId = null;
    this.subscriptionsById.clear();
    for (const sub of this.subscriptions) sub.id = null;
    this.awaitingInitialStates = false;
    this.connectedAt = null;
    clearTimeout(this.timers.auth);
    clearInterval(this.timers.heartbeat);
    clearTimeout(this.timers.pong);
    this.timers.pong = undefined;
    if (ws) {
      ws.removeAllListeners('message');
      ws.removeAllListeners('close');
      ws.on('error', () => undefined);
      ws.terminate();
    }
    const error = new ServiceError('not_connected', MESSAGES.notConnected);
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
    const streams = [...this.streamsById.values()];
    this.streamsById.clear();
    for (const stream of streams) stream.onLost(error);
  }

  private backoffDelay(): number {
    const { initialMs, maxMs } = this.opts.backoff;
    const base = Math.min(maxMs, initialMs * 2 ** this.attempt);
    // ±20 % jitter so several clients do not hammer HA in lockstep after a restart.
    return Math.min(maxMs, base * (0.8 + Math.random() * 0.4));
  }

  private setStatus(status: Omit<HaStatus, 'since' | 'haVersion'>): void {
    this.currentStatus = {
      ...status,
      since: new Date().toISOString(),
      ...(this.haVersion ? { haVersion: this.haVersion } : {}),
    };
    this.emit('status', this.currentStatus);
  }

  // --- messages ----------------------------------------------------------------

  private onRawMessage(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.opts.logger.warn({}, 'Ignoring non-JSON message from Home Assistant');
      return;
    }
    // HA may coalesce several messages into one array.
    for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
      if (message && typeof message === 'object') this.onMessage(message as HaMessage);
    }
  }

  private onMessage(message: HaMessage): void {
    switch (message.type) {
      case 'auth_required':
        this.ws?.send(JSON.stringify({ type: 'auth', access_token: this.opts.token }));
        break;
      case 'auth_ok':
        this.onAuthenticated(message.ha_version);
        break;
      case 'auth_invalid':
        this.onAuthInvalid(message.message);
        break;
      case 'result':
        this.settle(message);
        break;
      case 'event':
        if (message.id !== undefined && message.id === this.subscriptionId) {
          this.onEntitiesEvent(message.event as EntitiesEvent);
        } else if (message.id !== undefined) {
          (this.subscriptionsById.get(message.id) ?? this.streamsById.get(message.id))?.onEvent(message.event);
        }
        break;
      case 'pong':
        clearTimeout(this.timers.pong);
        this.timers.pong = undefined;
        break;
    }
  }

  private onAuthenticated(haVersion: string | undefined): void {
    clearTimeout(this.timers.auth);
    this.authenticated = true;
    this.lastError = null;
    this.haVersion = haVersion;
    this.opts.logger.info({ haVersion }, 'Authenticated with Home Assistant');

    const { id, promise } = this.request({ type: 'subscribe_entities' });
    this.subscriptionId = id;
    this.awaitingInitialStates = true;
    promise.catch((error: Error) => {
      if (error instanceof ServiceError && error.code === 'not_connected') return;
      this.opts.logger.error({ err: error.message }, 'subscribe_entities failed');
      this.lastError = error.message;
      this.ws?.close();
    });
    for (const sub of this.subscriptions) this.startSubscription(sub);
    this.startHeartbeat();
  }

  private startSubscription(sub: Subscription): void {
    const { id, promise } = this.request(sub.message);
    sub.id = id;
    this.subscriptionsById.set(id, sub);
    promise.catch((error: Error) => {
      if (sub.id !== id) return;
      this.subscriptionsById.delete(id);
      sub.id = null;
      if (error instanceof ServiceError && error.code === 'not_connected') return;
      this.opts.logger.warn({ type: sub.message.type, err: error.message }, 'Home Assistant subscription failed');
      sub.onError(error);
    });
  }

  private onAuthInvalid(message: string | undefined): void {
    this.authFailed = true;
    this.opts.logger.error({}, 'Home Assistant rejected the access token; not retrying automatically');
    this.setStatus({
      ha: 'auth_failed',
      message: `Home Assistant refused the access token${message ? ` (${message})` : ''}. Check the token and try again.`,
    });
    this.dropSocket();
  }

  private onEntitiesEvent(event: EntitiesEvent): void {
    if (!event || typeof event !== 'object') return;
    const initial = this.awaitingInitialStates;
    const { changed, removed } = applyEntitiesEvent(this.entityStates, event, initial);
    for (const [entityId, entity] of changed) this.emit('state', entityId, entity);
    for (const entityId of removed) this.emit('state', entityId, null);
    if (initial) {
      this.awaitingInitialStates = false;
      this.connectedAt = Date.now();
      this.setStatus({ ha: 'connected' });
    }
  }

  private startHeartbeat(): void {
    clearInterval(this.timers.heartbeat);
    this.timers.heartbeat = setInterval(() => {
      if (!this.authenticated || this.timers.pong) return;
      this.ws?.send(JSON.stringify({ id: this.nextId++, type: 'ping' }));
      this.timers.pong = setTimeout(() => {
        this.opts.logger.warn({}, 'Home Assistant did not answer ping; reconnecting');
        this.lastError = 'no answer to ping';
        this.ws?.terminate();
      }, this.opts.pongTimeoutMs);
    }, this.opts.heartbeatIntervalMs);
  }

  private request(message: { type: string } & Record<string, unknown>): { id: number; promise: Promise<unknown> } {
    const id = this.nextId++;
    const ws = this.ws;
    if (!ws || !this.authenticated || ws.readyState !== WebSocket.OPEN) {
      return { id, promise: Promise.reject(new ServiceError('not_connected', MESSAGES.notConnected)) };
    }
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ServiceError('timeout', MESSAGES.timeout));
      }, this.opts.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
    ws.send(JSON.stringify({ ...message, id }));
    return { id, promise };
  }

  private settle(message: HaMessage): void {
    if (message.id === undefined) return;
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.success) {
      request.resolve(message.result);
    } else {
      request.reject(
        new ServiceError('ha_error', message.error?.message || 'Home Assistant returned an error', message.error?.code),
      );
    }
  }
}
