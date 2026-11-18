import { describe, expect, it } from 'vitest';
import type { HassEntity } from '@thuis/shared';
import type { ServiceCall } from '../src/commands/execute';
import { ServiceError } from '../src/errors';
import { SpeakerQueues } from '../src/media/queue';
import { silentLogger } from '../src/logger';
import type { HomeProvider } from '../src/providers/types';
import { shortHash } from '../src/util/hash';
import { sleep, waitFor } from './helpers';

const SPEAKER = 'media_player.living_room';

const track = (id: string, enqueue?: 'add' | 'next'): ServiceCall => ({
  domain: 'media_player',
  service: 'play_media',
  data: { media_content_id: id, media_content_type: 'spotify://track', ...(enqueue ? { enqueue } : {}) },
  target: { entity_id: SPEAKER },
});

const sonosUri = (id: string) => `x-sonos-spotify:${encodeURIComponent(`spotify:track:${id}`)}?sid=9&flags=8232&sn=2`;

/** Home Assistant with a little latency per action; records what it was asked, and checks one at a time. */
function provider(
  options: {
    queue?: unknown[];
    fail?: (call: ServiceCall) => ServiceError | null;
    /** Keeps an action busy until the promise settles. */
    hold?: (call: ServiceCall) => Promise<void> | undefined;
  } = {},
) {
  const calls: string[] = [];
  let busy = 0;
  let overlapped = false;
  const p = {
    async callService(domain: string, service: string, data: Record<string, unknown> = {}, target?: Record<string, unknown>) {
      if (domain === 'sonos' && service === 'get_queue') return { [String(target?.entity_id)]: options.queue ?? [] };
      const call = { domain, service, data, target: target as ServiceCall['target'] };
      busy += 1;
      if (busy > 1) overlapped = true;
      await sleep(3);
      await options.hold?.(call);
      busy -= 1;
      const label = `${service}${data.enqueue ? `:${String(data.enqueue)}` : ''} ${String(data.media_content_id ?? data.queue_position)}`;
      const error = options.fail?.(call);
      calls.push(error ? `${label} (failed)` : label);
      if (error) throw error;
      return null;
    },
  } as unknown as HomeProvider;
  return { p, calls, overlapped: () => overlapped };
}

/** Waits for that many calls, and a moment longer for any that shouldn't come. */
const settle = async (calls: string[], count: number) => {
  await waitFor(() => calls.length >= count, 2000, `${count} calls`);
  await sleep(20);
};

describe('SpeakerQueues', () => {
  it('plays a list: the first track at once, the others after it in order, one at a time', async () => {
    const { p, calls, overlapped } = provider();
    const queues = new SpeakerQueues(p, silentLogger);
    await queues.playTracks(SPEAKER, track('a'), [track('b', 'add'), track('c', 'add'), track('d', 'add')]);
    // Resolves as soon as the first track plays; the rest follows in the background.
    expect(calls).toEqual(['play_media a']);
    await settle(calls, 4);
    expect(calls).toEqual(['play_media a', 'play_media:add b', 'play_media:add c', 'play_media:add d']);
    expect(overlapped()).toBe(false);
  });

  it('stops adding a list when something else replaces the queue', async () => {
    let release = () => {};
    let underway = false;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { p, calls } = provider({
      hold: (call) => {
        if (call.data.media_content_id !== 'c') return undefined;
        underway = true;
        return held;
      },
    });
    const queues = new SpeakerQueues(p, silentLogger);
    await queues.playTracks(SPEAKER, track('a'), ['b', 'c', 'd', 'e', 'f'].map((id) => track(id, 'add')));
    await waitFor(() => underway);
    // Comes while c is being added: it waits for that, and the rest of the list is dropped.
    const replacing = queues.change(SPEAKER, track('x'), 'replace');
    release();
    await replacing;
    await sleep(30);
    expect(calls).toEqual(['play_media a', 'play_media:add b', 'play_media:add c', 'play_media x']);
  });

  it('a second list replaces the first, also while the first one starts', async () => {
    const { p, calls } = provider();
    const queues = new SpeakerQueues(p, silentLogger);
    const first = queues.playTracks(SPEAKER, track('a1'), [track('a2', 'add'), track('a3', 'add')]);
    const second = queues.playTracks(SPEAKER, track('b1'), [track('b2', 'add')]);
    await Promise.all([first, second]);
    await settle(calls, 3);
    expect(calls).toEqual(['play_media a1', 'play_media b1', 'play_media:add b2']);
  });

  it('adds to the end after the list that is still going in, and plays next right away', async () => {
    const { p, calls } = provider();
    const queues = new SpeakerQueues(p, silentLogger);
    await queues.playTracks(SPEAKER, track('a'), ['b', 'c', 'd'].map((id) => track(id, 'add')));
    await queues.change(SPEAKER, track('end', 'add'), 'append');
    await queues.change(SPEAKER, track('soon', 'next'), 'in_place');
    await settle(calls, 6);
    expect(calls.indexOf('play_media:next soon')).toBeLessThan(calls.indexOf('play_media:add d'));
    expect(calls.at(-1)).toBe('play_media:add end');
    expect(calls.filter((c) => c.startsWith('play_media:add'))).toEqual(['play_media:add b', 'play_media:add c', 'play_media:add d', 'play_media:add end']);
  });

  it('passes on what fails while the first track starts', async () => {
    const { p, calls } = provider({ fail: (call) => (call.data.media_content_id === 'a' ? new ServiceError('ha_error', 'Sonos says no') : null) });
    const queues = new SpeakerQueues(p, silentLogger);
    await expect(queues.playTracks(SPEAKER, track('a'), [track('b', 'add')])).rejects.toMatchObject({ message: 'Sonos says no' });
    await sleep(20);
    expect(calls).toEqual(['play_media a (failed)']);
  });

  it('skips a track that can’t be added, but gives up after three in a row or without Home Assistant', async () => {
    const failing = new Set(['b', 'd', 'e', 'f']);
    const { p, calls } = provider({ fail: (call) => (failing.has(String(call.data.media_content_id)) ? new ServiceError('ha_error', 'not available') : null) });
    const queues = new SpeakerQueues(p, silentLogger);
    await queues.playTracks(SPEAKER, track('a'), ['b', 'c', 'd', 'e', 'f', 'g'].map((id) => track(id, 'add')));
    await settle(calls, 6);
    expect(calls).toEqual(['play_media a', 'play_media:add b (failed)', 'play_media:add c', 'play_media:add d (failed)', 'play_media:add e (failed)', 'play_media:add f (failed)']);

    const offline = provider({ fail: (call) => (call.data.media_content_id === 'b' ? new ServiceError('not_connected', 'gone') : null) });
    const again = new SpeakerQueues(offline.p, silentLogger);
    await again.playTracks(SPEAKER, track('a'), ['b', 'c'].map((id) => track(id, 'add')));
    await settle(offline.calls, 2);
    expect(offline.calls).toEqual(['play_media a', 'play_media:add b (failed)']);
  });

  it('lists the queue with what plays now, artwork it knows and a key per item', async () => {
    const queue = [
      { media_title: 'Iconisch', media_artist: 'Bankzitters', media_album_name: 'Iconisch', media_content_id: sonosUri('1') },
      { media_title: 'Halo', media_artist: 'Beyoncé', media_content_id: sonosUri('2') },
      { media_title: '', media_content_id: sonosUri('3') },
    ];
    const { p } = provider({ queue });
    const queues = new SpeakerQueues(p, silentLogger, (entityId, contentId) => (contentId === sonosUri('2') ? `/art/${entityId}` : undefined));
    const state = (attributes: Record<string, unknown>): HassEntity => ({ entity_id: SPEAKER, state: 'playing', attributes, last_changed: '', last_updated: '' });

    const listed = await queues.list(SPEAKER, state({ queue_position: 2, media_content_id: sonosUri('2') }));
    expect(listed).toEqual({
      current: 1,
      total: 3,
      items: [
        { position: 0, title: 'Iconisch', artist: 'Bankzitters', key: shortHash(sonosUri('1')) },
        { position: 1, title: 'Halo', artist: 'Beyoncé', thumbnail: `/art/${SPEAKER}`, key: shortHash(sonosUri('2')) },
        { position: 2, title: 'Unknown track', key: shortHash(sonosUri('3')) },
      ],
    });
    // The radio plays: nothing of the queue does.
    expect((await queues.list(SPEAKER, state({ queue_position: 2, media_content_id: 'x-sonosapi-stream:s1234?sid=254' }))).current).toBeNull();
    expect((await queues.list(SPEAKER, state({ queue_position: 9 }))).current).toBeNull();
  });

  it('cuts a very long queue off around what plays now', async () => {
    const queue = Array.from({ length: 700 }, (_, i) => ({ media_title: `Nummer ${i}`, media_content_id: sonosUri(String(i)) }));
    const { p } = provider({ queue });
    const queues = new SpeakerQueues(p, silentLogger);
    const listed = await queues.list(SPEAKER, { entity_id: SPEAKER, state: 'playing', attributes: { queue_position: 401 }, last_changed: '', last_updated: '' });
    expect(listed.total).toBe(700);
    expect(listed.items).toHaveLength(500);
    expect(listed.items[0]!.position).toBe(200);
    expect(listed.items.find((i) => i.position === 400)).toBeDefined();
  });

  it('plays from or removes an item only when it is still the one the app saw', async () => {
    const queue = [
      { media_title: 'Iconisch', media_content_id: sonosUri('1') },
      { media_title: 'Halo', media_content_id: sonosUri('2') },
    ];
    const { p, calls } = provider({ queue });
    const queues = new SpeakerQueues(p, silentLogger);
    const remove: ServiceCall = { domain: 'sonos', service: 'remove_from_queue', data: { queue_position: 1 }, target: { entity_id: SPEAKER } };
    await expect(queues.atPosition(SPEAKER, remove, 1, shortHash(sonosUri('1')))).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(queues.atPosition(SPEAKER, remove, 5, shortHash(sonosUri('2')))).rejects.toMatchObject({ code: 'invalid_params' });
    expect(calls).toEqual([]);
    await queues.atPosition(SPEAKER, remove, 1, shortHash(sonosUri('2')));
    expect(calls).toEqual(['remove_from_queue 1']);
  });
});
