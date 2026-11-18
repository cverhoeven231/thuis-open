import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import type { ServerMessage } from '@thuis/shared';
import { loadConfig, type Config } from '../src/config';

export async function waitFor<T>(check: () => T | undefined | null | false, timeoutMs = 3000, label = 'condition'): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function tempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'thuis-test-'));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

export function testConfig(dataDir: string, env: Record<string, string> = {}): Config {
  return loadConfig(
    { THUIS_MODE: 'demo', APP_PASSCODE: '246810', DATA_DIR: dataDir, WEB_DIST: path.join(dataDir, 'no-web'), ...env },
    dataDir,
  );
}

/** A WebSocket client that records every server message. */
export class TestClient {
  readonly messages: ServerMessage[] = [];
  readonly ws: WebSocket;
  closeCode: number | null = null;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (raw) => this.messages.push(JSON.parse(raw.toString()) as ServerMessage));
    ws.on('close', (code) => {
      this.closeCode = code;
    });
  }

  /** Resolves once open, or rejects with the HTTP status of a refused upgrade. */
  static connect(url: string, headers: Record<string, string> = {}): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers });
      const client = new TestClient(ws);
      ws.once('open', () => resolve(client));
      ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
      ws.once('error', reject);
    });
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message));
  }

  of<K extends ServerMessage['type']>(type: K): Extract<ServerMessage, { type: K }>[] {
    return this.messages.filter((m): m is Extract<ServerMessage, { type: K }> => m.type === type);
  }

  next<K extends ServerMessage['type']>(
    type: K,
    predicate: (m: Extract<ServerMessage, { type: K }>) => boolean = () => true,
    timeoutMs = 3000,
  ): Promise<Extract<ServerMessage, { type: K }>> {
    return waitFor(() => this.of(type).find(predicate), timeoutMs, `${type} message`);
  }

  close(): void {
    this.ws.close();
  }
}
