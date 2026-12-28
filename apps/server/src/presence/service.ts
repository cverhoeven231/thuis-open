/**
 * Who is home. Someone follows a person in Home Assistant when one is chosen;
 * a tap on the hallway screen overrules that until Home Assistant reports that
 * they came home or left. People without a phone are only set by hand.
 *
 * Kept in `<dataDir>/<mode>/presence.json`, so a restart changes nothing.
 * Only home or away leaves this class: a person's coordinates and zone stay
 * on the server.
 */
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  domainOf,
  friendlyName,
  PRESENCE_DOMAINS,
  PRESENCE_MAX_PEOPLE,
  PRESENCE_NAME_MAX,
  type HassEntity,
  type PresencePerson,
  type PresenceSetup,
  type PresenceState,
} from '@thuis/shared';
import { silentLogger, type Logger } from '../logger';
import { entityIdSchema } from '../mapping/schema';
import { DEMO_PEOPLE } from '../providers/demo/presence';
import type { HomeProvider } from '../providers/types';
import { SerialQueue, writeJsonAtomic } from '../util/atomicWrite';

const idSchema = z.string().regex(/^[a-z0-9_-]{1,40}$/);

const personSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(PRESENCE_NAME_MAX),
  entityId: entityIdSchema.refine((id) => PRESENCE_DOMAINS.includes(domainOf(id)), 'must be a person or device tracker').nullable(),
});

/** What is remembered of someone between restarts. */
const recordSchema = personSchema.extend({
  home: z.boolean().nullable().default(null),
  since: z.string().nullable().default(null),
  /** Set by hand: this holds until Home Assistant reports something other than `auto`. */
  manual: z.boolean().default(false),
  /** What Home Assistant last reported (null = nothing usable yet). */
  auto: z.boolean().nullable().default(null),
});
type PersonRecord = z.infer<typeof recordSchema>;

const unique = (people: Array<{ id: string }>) => new Set(people.map((p) => p.id)).size === people.length;

const fileSchema = z.object({ version: z.literal(1), people: z.array(recordSchema).max(PRESENCE_MAX_PEOPLE).refine(unique) });

const setupSchema = z.object({
  // A new person has no id yet (an unknown one counts as new).
  people: z
    .array(personSchema.extend({ id: idSchema.or(z.literal('')) }))
    .max(PRESENCE_MAX_PEOPLE)
    .refine((people) => unique(people.filter((p) => p.id)), 'someone is listed twice'),
});

export function presenceFile(dataDir: string, mode: 'demo' | 'live'): string {
  return path.join(dataDir, mode, 'presence.json');
}

/** Home or not, as Home Assistant reports it; null when it doesn't know. Another zone (work, school) is away. */
export function homeFrom(entity: HassEntity | null | undefined): boolean | null {
  if (!entity || ['unknown', 'unavailable', ''].includes(entity.state)) return null;
  return entity.state === 'home';
}

const newRecord = (person: PresencePerson): PersonRecord => ({ ...person, home: null, since: null, manual: false, auto: null });

export class PresenceService extends EventEmitter<{ change: [people: PresenceState[]] }> {
  private records: PersonRecord[] = [];
  private readonly queue = new SerialQueue();

  constructor(
    private readonly provider: HomeProvider,
    private readonly file: string,
    private readonly logger: Logger = silentLogger,
    private readonly now: () => number = Date.now,
  ) {
    super();
  }

  async start(): Promise<void> {
    this.records = await this.load();
    this.provider.on('state', (entityId, entity) => {
      if (this.records.some((r) => r.entityId === entityId) && this.follow(entityId, entity)) void this.changed();
    });
    this.provider.on('status', (status) => {
      if (status.ha === 'connected') this.followAll();
    });
    this.followAll();
  }

  /** Waits for the last save, so stopping right after a tap loses nothing. */
  async stop(): Promise<void> {
    await this.queue.run(async () => undefined);
  }

  people(): PresenceState[] {
    return this.records.map((r) => ({ id: r.id, name: r.name, home: r.home, source: !r.entityId ? null : r.manual ? 'manual' : 'auto', since: r.since }));
  }

  setup(): PresenceSetup {
    const available = [...this.provider.states().values()]
      .filter((e) => PRESENCE_DOMAINS.includes(domainOf(e.entity_id)))
      .map((e) => ({ entityId: e.entity_id, name: friendlyName(e, e.entity_id) }))
      // People first: a person can combine several trackers.
      .sort((a, b) => Number(domainOf(b.entityId) === 'person') - Number(domainOf(a.entityId) === 'person') || a.name.localeCompare(b.name));
    return { people: this.records.map(({ id, name, entityId }) => ({ id, name, entityId })), available };
  }

  /** Replaces the list of people; who stays keeps their status. Null = invalid input. */
  async updateSetup(input: unknown): Promise<PresenceSetup | null> {
    const parsed = setupSchema.safeParse(input);
    if (!parsed.success) return null;
    this.records = parsed.data.people.map((p) => {
      const before = this.records.find((r) => r.id === p.id);
      if (!before) return newRecord({ ...p, id: randomBytes(6).toString('hex') });
      // Following something else: what the old one reported no longer counts.
      return before.entityId === p.entityId ? { ...before, name: p.name } : { ...before, ...p, manual: false, auto: null };
    });
    for (const r of this.records) if (r.entityId) this.follow(r.entityId, this.provider.states().get(r.entityId) ?? null);
    await this.changed();
    return this.setup();
  }

  /** Sets someone by hand. False = no such person. */
  async set(id: string, home: boolean): Promise<boolean> {
    const record = this.records.find((r) => r.id === id);
    if (!record) return false;
    this.setByHand(record, home);
    await this.changed();
    return true;
  }

  async everyoneAway(): Promise<void> {
    for (const record of this.records) this.setByHand(record, false);
    await this.changed();
  }

  // --- internals ------------------------------------------------------------------

  private setByHand(record: PersonRecord, home: boolean): void {
    this.apply(record, home, new Date(this.now()).toISOString());
    // The same as Home Assistant says: nothing to overrule, so keep following it.
    record.manual = record.entityId !== null && record.auto !== home;
  }

  private followAll(): void {
    let changed = false;
    for (const { entityId } of this.records) {
      if (entityId && this.follow(entityId, this.provider.states().get(entityId) ?? null)) changed = true;
    }
    if (changed) void this.changed();
  }

  /** Takes over what Home Assistant reports. True when something changed. */
  private follow(entityId: string, entity: HassEntity | null): boolean {
    const auto = homeFrom(entity);
    // Not reachable for a moment is no news: everyone stays where they were.
    if (auto === null || !entity) return false;
    let changed = false;
    for (const record of this.records) {
      if (record.entityId !== entityId || record.auto === auto) continue;
      const first = record.auto === null;
      record.auto = auto;
      changed = true;
      // The first report after setting someone by hand is only the starting point to compare with.
      if (record.manual && first && record.home !== auto) continue;
      record.manual = false;
      this.apply(record, auto, entity.last_changed);
    }
    return changed;
  }

  /** `since` only moves when someone really comes or goes, not when the source changes. */
  private apply(record: PersonRecord, home: boolean, since: string): void {
    if (record.home === home) return;
    record.home = home;
    record.since = since;
  }

  private async changed(): Promise<void> {
    this.emit('change', this.people());
    const people = structuredClone(this.records);
    try {
      await this.queue.run(() => writeJsonAtomic(this.file, { version: 1, people }));
    } catch (error) {
      // The screen still works; only a restart would forget this.
      this.logger.error({ err: (error as Error).message }, 'Could not save who is home');
    }
  }

  private async load(): Promise<PersonRecord[]> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return this.provider.mode === 'demo' ? DEMO_PEOPLE.map(newRecord) : [];
    }
    try {
      return fileSchema.parse(JSON.parse(raw)).people;
    } catch {
      this.logger.error({ file: this.file }, 'The file with who is home is invalid; ignoring it');
      return [];
    }
  }
}
