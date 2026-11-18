/** Minimal Home Assistant (WebSocket API + image HTTP endpoint) for tests. */
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import type { CompressedState } from '../src/ha/compressedStates';

export const HA_TOKEN = 'valid-token';
export const IMAGE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export const SPEECH_BYTES = Buffer.from('ID3-mock-mp3');

/** What the mock Assist pipeline hears and answers (see `assist_pipeline/run`). */
export interface MockPipeline {
  heard: string;
  answer: string;
  /** Sends `stt-vad-end` once this much audio arrived (before the app says stop). */
  vadAfterBytes?: number;
}

export type Reply =
  | { success: true; result: unknown }
  | { success: false; error: { code: string; message: string } }
  | 'ignore';

export class MockHa {
  readonly received: Record<string, unknown>[] = [];
  readonly sockets: WebSocket[] = [];
  readonly imageRequests: http.IncomingHttpHeaders[] = [];
  connections = 0;
  answerPings = true;
  states: Record<string, CompressedState> = {
    'light.lamp': { s: 'on', a: { brightness: 255 }, lc: 1_791_000_000 },
    'sensor.temp': { s: '21.0', a: {}, lc: 1_791_000_000 },
  };
  /** To-do lists for `todo/item/subscribe`, by entity id. */
  todoLists: Record<string, unknown[]> = {};
  /** Replies to other commands (registries, services, browse_media, …) by type. */
  commands: Record<string, unknown> = {};
  /** Binary messages received (Assist audio), with their handler byte. */
  readonly binary: Buffer[] = [];
  pipeline: MockPipeline = { heard: 'How warm is it?', answer: 'It is 20 degrees.' };
  private run: { socket: WebSocket; id: unknown; bytes: number } | null = null;
  onService: (msg: Record<string, unknown>) => Reply = () => ({ success: true, result: { context: { id: 'c' } } });

  private constructor(
    private readonly server: http.Server,
    private readonly wss: WebSocketServer,
  ) {
    wss.on('connection', (socket) => {
      this.connections += 1;
      this.sockets.push(socket);
      socket.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.10.0' }));
      socket.on('message', (raw, isBinary) => {
        if (isBinary) this.onBinary(raw as Buffer);
        else this.handle(socket, JSON.parse(raw.toString()) as Record<string, unknown>);
      });
    });
    server.on('request', (req, res) => {
      this.imageRequests.push(req.headers);
      if (req.headers.authorization !== `Bearer ${HA_TOKEN}`) {
        res.writeHead(401).end();
      } else if (req.url === '/api/tts_proxy/answer.mp3') {
        res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(SPEECH_BYTES);
      } else if (req.url?.startsWith('/api/media_player_proxy/')) {
        res.writeHead(200, { 'content-type': 'image/png' }).end(IMAGE_BYTES);
      } else {
        res.writeHead(404).end();
      }
    });
  }

  static start(): Promise<MockHa> {
    return new Promise((resolve) => {
      const server = http.createServer();
      const wss = new WebSocketServer({ server, path: '/api/websocket' });
      server.listen(0, '127.0.0.1', () => resolve(new MockHa(server, wss)));
    });
  }

  get httpUrl(): string {
    return `http://127.0.0.1:${(this.server.address() as { port: number }).port}`;
  }

  get url(): string {
    return `${this.httpUrl.replace('http', 'ws')}/api/websocket`;
  }

  of(type: string) {
    return this.received.filter((m) => m.type === type);
  }

  /** Pushes a compressed state change to all subscribers. */
  push(event: unknown): void {
    for (const socket of this.sockets) {
      const sub = this.received.filter((m) => m.type === 'subscribe_entities').at(-1);
      socket.send(JSON.stringify({ id: sub?.id, type: 'event', event }));
    }
  }

  /** Sends a to-do list's items to whoever subscribed to it. */
  pushTodo(entityId: string): void {
    for (const socket of this.sockets) {
      const sub = this.received.filter((m) => m.type === 'todo/item/subscribe' && m.entity_id === entityId).at(-1);
      if (sub) socket.send(JSON.stringify({ id: sub.id, type: 'event', event: { items: this.todoLists[entityId] } }));
    }
  }

  dropAll(): void {
    for (const socket of this.sockets) socket.terminate();
    this.sockets.length = 0;
  }

  close(): Promise<void> {
    this.dropAll();
    this.wss.close();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** Audio for the pipeline run: the handler byte, then PCM; the byte alone ends it (or the "VAD" does). */
  private onBinary(data: Buffer): void {
    this.binary.push(data);
    const run = this.run;
    if (!run || data[0] !== 1) return;
    const event = (type: string, eventData: unknown = {}) =>
      run.socket.send(JSON.stringify({ id: run.id, type: 'event', event: { type, data: eventData } }));
    if (data.length > 1) {
      run.bytes += data.length - 1;
      const vad = this.pipeline.vadAfterBytes;
      if (vad === undefined || run.bytes < vad) return;
      event('stt-vad-end', { timestamp: 1000 });
    }
    this.run = null;
    event('stt-end', { stt_output: { text: this.pipeline.heard } });
    event('intent-start', {});
    event('intent-end', {
      processed_locally: false,
      intent_output: {
        response: { speech: { plain: { speech: this.pipeline.answer, extra_data: null } }, response_type: 'action_done' },
        conversation_id: 'conv-1',
        continue_conversation: false,
      },
    });
    event('tts-start', {});
    event('tts-end', {
      tts_output: { media_id: 'media-source://tts/-stream-/answer.mp3', token: 'answer.mp3', url: '/api/tts_proxy/answer.mp3', mime_type: 'audio/mpeg' },
    });
    event('run-end');
  }

  private handle(socket: WebSocket, msg: Record<string, unknown>): void {
    this.received.push(msg);
    const send = (m: unknown) => socket.send(JSON.stringify(m));
    switch (msg.type) {
      case 'auth':
        if (msg.access_token === HA_TOKEN) send({ type: 'auth_ok', ha_version: '2026.10.0' });
        else send({ type: 'auth_invalid', message: 'Invalid access token or password' });
        return;
      case 'subscribe_entities':
        send({ id: msg.id, type: 'result', success: true, result: null });
        send({ id: msg.id, type: 'event', event: { a: this.states } });
        return;
      case 'ping':
        if (this.answerPings) send({ id: msg.id, type: 'pong' });
        return;
      case 'todo/item/subscribe': {
        const items = this.todoLists[String(msg.entity_id)];
        if (!items) {
          send({ id: msg.id, type: 'result', success: false, error: { code: 'invalid_entity_id', message: 'To-do list entity not found' } });
          return;
        }
        send({ id: msg.id, type: 'result', success: true, result: null });
        send({ id: msg.id, type: 'event', event: { items } });
        return;
      }
      case 'unsubscribe_events':
        send({ id: msg.id, type: 'result', success: true, result: null });
        return;
      case 'assist_pipeline/run': {
        send({ id: msg.id, type: 'result', success: true, result: null });
        this.run = { socket, id: msg.id, bytes: 0 };
        const event = (type: string, data: unknown = {}) => send({ id: msg.id, type: 'event', event: { type, data } });
        event('run-start', { pipeline: 'thuis', language: 'nl', runner_data: { stt_binary_handler_id: 1, timeout: 60 } });
        event('stt-start', { engine: 'stt.mock' });
        return;
      }
      case 'call_service': {
        const reply = this.onService(msg);
        if (reply !== 'ignore') send({ id: msg.id, type: 'result', ...reply });
        return;
      }
      default:
        if (typeof msg.type === 'string' && msg.type in this.commands) {
          send({ id: msg.id, type: 'result', success: true, result: this.commands[msg.type] });
        } else {
          send({ id: msg.id, type: 'result', success: false, error: { code: 'unknown_command', message: 'Unknown command.' } });
        }
    }
  }
}
