import type { ClientMessage, CommandError, RequestBody, ServerMessage } from '@thuis/shared';
import { t } from '../i18n';
import { applySnapshot, applyStates, applyTodo, getState, setState } from './store';

type Pending = {
  resolve: (value: { ok: true; data?: unknown } | { ok: false; error: CommandError }) => void;
  timer: number;
};

const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
const MAX_BACKOFF_MS = 15_000;

/**
 * One WebSocket to the Thuis server. Reconnects with backoff, keeps the last
 * known states (marked stale by the UI) while disconnected, and never queues
 * commands: anything in flight when the socket drops is reported as failed.
 */
class ThuisSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pongTimer: number | null = null;
  private pending = new Map<string, Pending>();
  private stopped = true;
  private onUnauthorized: (() => void) | null = null;

  start(onUnauthorized: () => void) {
    this.onUnauthorized = onUnauthorized;
    if (!this.stopped) return;
    this.stopped = false;
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('online', this.onOnline);
    this.connect();
  }

  stop() {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('online', this.onOnline);
    this.clearTimers();
    this.ws?.close(1000);
    this.ws = null;
  }

  private url() {
    const url = new URL('api/ws', document.baseURI);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  }

  private connect() {
    if (this.stopped) return;
    this.clearTimers();
    setState({ socket: 'connecting', socketSince: Date.now() });
    const ws = new WebSocket(this.url());
    this.ws = ws;
    let opened = false;

    ws.onopen = () => {
      opened = true;
      this.attempt = 0;
      setState({ socket: 'open', socketSince: Date.now() });
      this.schedulePing();
    };
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.failPending(t('errors.socket.closed'));
      setState({ socket: 'closed', socketSince: Date.now(), robotPose: null });
      this.clearTimers();
      if (ev.code === 4401 || (!opened && ev.code === 1006 && this.attempt >= 1)) {
        // 4401 = session not valid. A failed upgrade (1006 before open) may also be a 401;
        // re-check the session before hammering the server.
        void this.checkSession();
      }
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows; nothing else to do.
    };
  }

  private async checkSession() {
    try {
      const res = await fetch('api/session', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const info = await res.json();
      if (info.authRequired && !info.authenticated) {
        this.stop();
        this.onUnauthorized?.();
      }
    } catch {
      // offline: keep retrying the socket
    }
  }

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'snapshot':
        applySnapshot(msg.snapshot);
        break;
      case 'states':
        applyStates(msg.changed, msg.removed ?? []);
        break;
      case 'status':
        setState({ status: msg.status });
        break;
      case 'robot_pose':
        setState({ robotPose: msg.pose });
        break;
      case 'plan':
        setState({ plan: msg.plan });
        break;
      case 'presence':
        setState({ presence: msg.people });
        break;
      case 'todo_items':
        applyTodo(msg.entityId, msg.items);
        break;
      case 'command_result':
      case 'response': {
        const p = this.pending.get(msg.id);
        if (!p) break;
        this.pending.delete(msg.id);
        window.clearTimeout(p.timer);
        if (msg.ok) p.resolve({ ok: true, data: msg.type === 'response' ? msg.data : undefined });
        else p.resolve({ ok: false, error: msg.error });
        break;
      }
      case 'pong':
        if (this.pongTimer) window.clearTimeout(this.pongTimer);
        this.pongTimer = null;
        break;
      case 'error':
        console.warn('[thuis] server error', msg.error);
        break;
    }
  }

  isOpen() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Send a message that expects a command_result/response with the same id. */
  call(message: Extract<ClientMessage, { id: string }>, timeoutMs = 12_000) {
    return new Promise<{ ok: true; data?: unknown } | { ok: false; error: CommandError }>((resolve) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        resolve({ ok: false, error: { code: 'not_connected', message: t('errors.socket.notConnected') } });
        return;
      }
      const timer = window.setTimeout(() => {
        this.pending.delete(message.id);
        resolve({ ok: false, error: { code: 'timeout', message: t('errors.socket.noAnswer') } });
      }, timeoutMs);
      this.pending.set(message.id, { resolve, timer });
      this.ws.send(JSON.stringify(message));
    });
  }

  request(request: RequestBody) {
    return this.call({ type: 'request', id: newId(), request }, 15_000);
  }

  private failPending(message: string) {
    for (const [id, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.resolve({ ok: false, error: { code: 'not_connected', message } });
      this.pending.delete(id);
    }
  }

  private schedulePing() {
    this.pingTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(JSON.stringify({ type: 'ping', t: Date.now() } satisfies ClientMessage));
      if (this.pongTimer) return;
      this.pongTimer = window.setTimeout(() => {
        // iPadOS can leave a dead socket open after sleep; force a reconnect.
        this.ws?.close(4000);
      }, PONG_TIMEOUT_MS);
    }, PING_EVERY_MS);
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = Math.min(MAX_BACKOFF_MS, 600 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
    this.attempt++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private clearTimers() {
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    if (this.pongTimer) window.clearTimeout(this.pongTimer);
    this.reconnectTimer = this.pingTimer = this.pongTimer = null;
  }

  private onVisibility = () => {
    if (document.visibilityState !== 'visible') return;
    // Coming back from sleep: the socket may be dead without having closed yet.
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.attempt = 0;
      this.connect();
    } else {
      this.ws.send(JSON.stringify({ type: 'ping', t: Date.now() } satisfies ClientMessage));
    }
  };

  private onOnline = () => this.onVisibility();
}

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export const socket = new ThuisSocket();

export function socketDebugState() {
  const s = getState();
  return { socket: s.socket, ha: s.status?.ha };
}
