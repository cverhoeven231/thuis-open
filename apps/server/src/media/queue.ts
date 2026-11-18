/**
 * Each speaker's queue (Sonos), as Thuis changes it: one change at a time per
 * speaker, so they reach it in the order they were made.
 *
 * Home Assistant adds one item per action. A list of tracks (a folder such as
 * Je topnummers, which Sonos can't play as a whole) is therefore played by
 * replacing the queue with its first track and adding the others one by one
 * in the background. Anything else that replaces the queue stops that, and
 * what is added to the end meanwhile waits until the list is in.
 */
import type { HassEntity, MediaQueue, QueueItem } from '@thuis/shared';
import type { ServiceCall } from '../commands/execute';
import { ServiceError } from '../errors';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';
import { shortHash } from '../util/hash';

/** What a call does to the queue: replace it, add to its end, or change it in place. */
export type QueueChange = 'replace' | 'append' | 'in_place';

/** One item as sonos.get_queue answers it. */
interface RawItem {
  media_title?: unknown;
  media_artist?: unknown;
  media_content_id?: unknown;
}

interface Speaker {
  /** The change in progress; the next one starts after it. */
  tail: Promise<unknown>;
  /** Raised by every replacement: what was waiting for the old queue is dropped. */
  generation: number;
  /** Still to add to the end, in order. */
  pending: Array<{ call: ServiceCall; generation: number }>;
  filling: boolean;
}

/** A queue this long is cut off around what plays now. */
const MAX_ITEMS = 500;
/** Played items still shown when it is cut off. */
const KEEP_PLAYED = 50;
/** Tracks that fail in a row before the rest of a list is given up. */
const MAX_FAILURES = 3;

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const keyOf = (item: RawItem) => shortHash(String(item.media_content_id ?? item.media_title ?? ''));

export class SpeakerQueues {
  private readonly speakers = new Map<string, Speaker>();

  constructor(
    private readonly provider: HomeProvider,
    private readonly logger: Logger,
    /** Artwork for a queue item by the content id Sonos plays it with, when known. */
    private readonly artwork: (entityId: string, contentId: string) => string | undefined = () => undefined,
  ) {}

  /** Runs a call that changes the queue, in turn with the speaker's other changes. */
  async change(entityId: string, call: ServiceCall, change: QueueChange): Promise<void> {
    const speaker = this.speaker(entityId);
    if (change === 'replace') this.reset(speaker);
    else if (change === 'append' && (speaker.filling || speaker.pending.length)) {
      // After the list that is still going in, not halfway through it.
      speaker.pending.push({ call, generation: speaker.generation });
      return;
    }
    await this.inTurn(speaker, () => this.call(call));
  }

  /**
   * Replaces the queue with the first call's track, which plays at once; the
   * others (play_media calls that add to the end) follow in the background.
   * Resolves once the first track plays.
   */
  async playTracks(entityId: string, first: ServiceCall, rest: ServiceCall[]): Promise<void> {
    const speaker = this.speaker(entityId);
    const generation = this.reset(speaker);
    await this.inTurn(speaker, () => this.call(first));
    // Something else replaced the queue while the first track started.
    if (speaker.generation !== generation) return;
    speaker.pending.push(...rest.map((call) => ({ call, generation })));
    void this.fill(entityId, speaker);
  }

  /** Stops adding what is still waiting (the speaker joined or left a group). */
  stop(entityId: string): void {
    const speaker = this.speakers.get(entityId);
    if (speaker) this.reset(speaker);
  }

  /** The queue as the app shows it. `entity` is the speaker's state, for what plays now. */
  async list(entityId: string, entity: HassEntity | undefined): Promise<MediaQueue> {
    const raw = await this.read(entityId);
    const position = entity?.attributes.queue_position;
    const playing = entity?.attributes.media_content_id;
    let current: number | null = null;
    // Sonos counts from 1. Radio or TV plays something that isn't the item there.
    if (typeof position === 'number' && Number.isInteger(position) && position >= 1 && position <= raw.length) {
      if (typeof playing !== 'string' || raw[position - 1]!.media_content_id === playing) current = position - 1;
    }
    const start = raw.length <= MAX_ITEMS ? 0 : Math.max(0, Math.min((current ?? 0) - KEEP_PLAYED, raw.length - MAX_ITEMS));
    const items = raw.slice(start, start + MAX_ITEMS).map((item, i): QueueItem => {
      const artist = text(item.media_artist);
      const thumbnail = typeof item.media_content_id === 'string' ? this.artwork(entityId, item.media_content_id) : undefined;
      return {
        position: start + i,
        title: text(item.media_title) ?? 'Unknown track',
        ...(artist ? { artist } : {}),
        ...(thumbnail ? { thumbnail } : {}),
        key: keyOf(item),
      };
    });
    return { items, current, total: raw.length };
  }

  /**
   * Plays from, or takes out, the item at a position (a sonos.play_queue or
   * remove_from_queue call), but only when it is still the item the app was
   * shown: the queue may have changed since.
   */
  async atPosition(entityId: string, call: ServiceCall, position: number, key: string): Promise<void> {
    const speaker = this.speaker(entityId);
    await this.inTurn(speaker, async () => {
      const item = (await this.read(entityId))[position];
      if (!item || keyOf(item) !== key) throw new ServiceError('invalid_params', 'The queue just changed; take another look');
      await this.call(call);
    });
  }

  // --- internals ------------------------------------------------------------------

  private speaker(entityId: string): Speaker {
    let speaker = this.speakers.get(entityId);
    if (!speaker) {
      speaker = { tail: Promise.resolve(), generation: 0, pending: [], filling: false };
      this.speakers.set(entityId, speaker);
    }
    return speaker;
  }

  private reset(speaker: Speaker): number {
    speaker.pending = [];
    return ++speaker.generation;
  }

  /** Runs after the speaker's change in progress, whatever its outcome. */
  private inTurn<T>(speaker: Speaker, task: () => Promise<T>): Promise<T> {
    const run = speaker.tail.then(task);
    speaker.tail = run.catch(() => undefined);
    return run;
  }

  private async call(call: ServiceCall): Promise<void> {
    await this.provider.callService(call.domain, call.service, call.data, call.target);
  }

  private async read(entityId: string): Promise<RawItem[]> {
    const response = (await this.provider.callService('sonos', 'get_queue', {}, { entity_id: entityId }, true)) as
      | Record<string, unknown>
      | undefined;
    const items = response?.[entityId];
    return Array.isArray(items) ? items.filter((i): i is RawItem => !!i && typeof i === 'object') : [];
  }

  private async fill(entityId: string, speaker: Speaker): Promise<void> {
    if (speaker.filling) return;
    speaker.filling = true;
    const started = Date.now();
    let added = 0;
    let failures = 0;
    try {
      for (let entry = speaker.pending.shift(); entry; entry = speaker.pending.shift()) {
        const { call, generation } = entry;
        try {
          await this.inTurn(speaker, async () => {
            if (generation !== speaker.generation) return;
            await this.call(call);
            added += 1;
          });
          failures = 0;
        } catch (error) {
          failures += 1;
          const code = error instanceof ServiceError ? error.code : undefined;
          this.logger.warn({ entityId, contentId: call.data.media_content_id, err: (error as Error).message }, 'Could not add to the queue');
          if (code === 'not_connected' || failures >= MAX_FAILURES) {
            this.logger.warn({ entityId, left: speaker.pending.length }, 'Stopped adding a list to the queue');
            speaker.pending = [];
          }
        }
      }
    } finally {
      speaker.filling = false;
      if (added) this.logger.info({ entityId, added, ms: Date.now() - started }, 'Added to the queue');
    }
  }
}
