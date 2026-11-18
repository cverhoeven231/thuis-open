/**
 * Device sessions. Only a SHA-256 of each session token is stored, so the
 * sessions file cannot be used to log in.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { silentLogger, type Logger } from '../logger';
import { SerialQueue, writeJsonAtomic } from '../util/atomicWrite';
import { sha256 } from '../util/hash';

const TOUCH_INTERVAL_MS = 60 * 60_000;
const MAX_SESSIONS = 50;

const storedSessionSchema = z.object({
  id: z.string(),
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().max(60),
  createdAt: z.string(),
  lastSeenAt: z.string(),
  /** Paired on the remote address; only valid there (and home pairings only at home). */
  remote: z.boolean().optional(),
});

export type StoredSession = z.infer<typeof storedSessionSchema>;

const fileSchema = z.object({ version: z.literal(1), sessions: z.array(storedSessionSchema) });

function hashToken(token: string): string {
  return sha256(token).toString('hex');
}

export class SessionStore extends EventEmitter<{ revoked: [sessionId: string] }> {
  /** keyed by token hash */
  private readonly sessions = new Map<string, StoredSession>();
  private readonly queue = new SerialQueue();

  constructor(
    private readonly file: string,
    private readonly logger: Logger = silentLogger,
  ) {
    super();
  }

  async load(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    try {
      const parsed = fileSchema.parse(JSON.parse(raw));
      for (const session of parsed.sessions) this.sessions.set(session.tokenHash, session);
    } catch {
      // Losing sessions only means logging in again; never refuse to start over it.
      this.logger.error({ file: this.file }, 'Sessions file is invalid; starting without sessions');
    }
  }

  async create(name: string, options: { remote?: boolean } = {}): Promise<{ token: string; session: StoredSession }> {
    const token = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    const session: StoredSession = {
      id: randomUUID(),
      tokenHash: hashToken(token),
      name,
      createdAt: now,
      lastSeenAt: now,
      ...(options.remote ? { remote: true } : {}),
    };
    this.sessions.set(session.tokenHash, session);
    this.evictOldest();
    await this.persist();
    return { token, session };
  }

  /** Looks up a session by its token and records activity (at most hourly). */
  authenticate(token: string | undefined): StoredSession | null {
    if (!token || token.length > 128) return null;
    const session = this.sessions.get(hashToken(token));
    if (!session) return null;
    if (Date.now() - Date.parse(session.lastSeenAt) > TOUCH_INTERVAL_MS) {
      session.lastSeenAt = new Date().toISOString();
      this.persist().catch((error: Error) => this.logger.error({ err: error.message }, 'Could not save sessions'));
    }
    return session;
  }

  list(): StoredSession[] {
    return [...this.sessions.values()].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  async revoke(sessionId: string): Promise<boolean> {
    const entry = [...this.sessions.entries()].find(([, s]) => s.id === sessionId);
    if (!entry) return false;
    this.sessions.delete(entry[0]);
    await this.persist();
    this.emit('revoked', sessionId);
    return true;
  }

  /** Signs out every device paired on the remote address; returns how many. */
  async revokeRemote(): Promise<number> {
    const remote = [...this.sessions.entries()].filter(([, s]) => s.remote);
    for (const [hash] of remote) this.sessions.delete(hash);
    if (remote.length) await this.persist();
    for (const [, s] of remote) this.emit('revoked', s.id);
    return remote.length;
  }

  private evictOldest(): void {
    const sessions = this.list();
    for (const stale of sessions.slice(MAX_SESSIONS)) {
      this.sessions.delete(stale.tokenHash);
      this.emit('revoked', stale.id);
    }
  }

  private persist(): Promise<void> {
    return this.queue.run(() => writeJsonAtomic(this.file, { version: 1, sessions: [...this.sessions.values()] }));
  }
}
