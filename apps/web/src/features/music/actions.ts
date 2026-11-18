import { PLAY_TRACKS_MAX, type Command, type HassEntity, type LibraryItem, type MediaEnqueue, type MediaTransportAction, type QueueItem } from '@thuis/shared';
import { runCommand } from '../../state/commands';

const CONFIRM_MS = 8000;

export function transport(entityId: string, action: MediaTransportAction, label: string, nextState?: string) {
  return runCommand({ action, entityIds: [entityId] } as Command, {
    label,
    patches: nextState ? { [entityId]: { state: nextState } } : undefined,
    confirmWindowMs: CONFIRM_MS,
  });
}

export function setVolume(entityIds: string[], level: number, label: string) {
  const volume = Math.round(Math.min(1, Math.max(0, level)) * 100) / 100;
  return runCommand(
    { action: 'media_player.volume_set', entityIds, data: { volume_level: volume } },
    {
      label,
      patches: Object.fromEntries(entityIds.map((id) => [id, { attributes: { volume_level: volume } }])),
      confirmWindowMs: CONFIRM_MS,
    },
  );
}

export function setMute(entityId: string, muted: boolean, label: string) {
  return runCommand(
    { action: 'media_player.volume_mute', entityIds: [entityId], data: { is_volume_muted: muted } },
    { label, patches: { [entityId]: { attributes: { is_volume_muted: muted } } }, confirmWindowMs: CONFIRM_MS },
  );
}

export function setShuffle(entityId: string, shuffle: boolean, label: string) {
  return runCommand(
    { action: 'media_player.shuffle_set', entityIds: [entityId], data: { shuffle } },
    { label, patches: { [entityId]: { attributes: { shuffle } } }, confirmWindowMs: CONFIRM_MS },
  );
}

const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' } as const;

export function cycleRepeat(entityId: string, current: string | undefined, label: string) {
  const repeat = REPEAT_NEXT[(current as keyof typeof REPEAT_NEXT) ?? 'off'] ?? 'all';
  return runCommand(
    { action: 'media_player.repeat_set', entityIds: [entityId], data: { repeat } },
    { label, patches: { [entityId]: { attributes: { repeat } } }, confirmWindowMs: CONFIRM_MS },
  );
}

const GROUP_CONFIRM_MS = 10_000;

/** Every member reports the whole group, so all of them get the expected list. */
function groupPatches(groups: string[][]) {
  return Object.fromEntries(groups.flatMap((g) => g.map((id) => [id, { attributes: { group_members: g } }])));
}

/** Adds speakers to the group of `group[0]` (the coordinator), which keeps playing. */
export function addSpeakers(group: string[], add: string[], label: string) {
  const [coordinator] = group;
  const next = [...group, ...add.filter((id) => !group.includes(id))];
  return runCommand(
    { action: 'media_player.join', entityIds: [coordinator!], data: { group_members: next.slice(1) } },
    { label, patches: groupPatches([next]), confirmWindowMs: GROUP_CONFIRM_MS },
  );
}

/**
 * Takes one speaker out of its group; the others keep playing. When the
 * coordinator leaves, Sonos hands the music to one of the others.
 */
export function removeSpeaker(group: string[], speaker: string, label: string) {
  const rest = group.filter((id) => id !== speaker);
  return runCommand(
    { action: 'media_player.unjoin', entityIds: [speaker] },
    { label, patches: groupPatches(rest.length ? [[speaker], rest] : [[speaker]]), confirmWindowMs: GROUP_CONFIRM_MS },
  );
}

/** What tapping a speaker does for this group. */
export function speakerToggle(group: string[], speaker: string): 'add' | 'remove' | 'none' {
  if (!group.includes(speaker)) return 'add';
  // The last speaker of a group can't leave it: the music has to play somewhere.
  return group.length > 1 ? 'remove' : 'none';
}

export function playFavorite(entityId: string, fav: { media_content_id: string; media_content_type: string; title: string }, label: string) {
  return runCommand(
    {
      action: 'media_player.play_favorite',
      entityIds: [entityId],
      data: { media_content_id: fav.media_content_id, media_content_type: fav.media_content_type },
    },
    { label: `${label}: ${fav.title}`, quiet: true },
  );
}

/** Plays a library item, replacing the queue; with `enqueue` it goes into the queue instead. */
export function playLibraryItem(entityId: string, item: LibraryItem, label: string, enqueue?: MediaEnqueue) {
  return runCommand(
    {
      action: 'media_player.play_media',
      entityIds: [entityId],
      data: { media_content_id: item.node.id, media_content_type: item.node.type, ...(enqueue ? { enqueue } : {}) },
    },
    { label: `${label}: ${item.title}`, quiet: true },
  );
}

/** The tracks of a list, from `start` on; the ones before it follow at the end, so the whole list plays. */
export function listFrom(items: LibraryItem[], start?: LibraryItem): string[] {
  const ids = [...new Set(items.filter((i) => i.kind === 'track' && i.canPlay).map((i) => i.node.id))];
  const at = Math.max(0, start ? ids.indexOf(start.node.id) : 0);
  return [...ids.slice(at), ...ids.slice(0, at)].slice(0, PLAY_TRACKS_MAX);
}

/** Plays tracks as one list: the first at once, the others after it in the speaker's queue. */
export function playTracks(entityId: string, ids: string[], label: string) {
  return runCommand({ action: 'media_player.play_tracks', entityIds: [entityId], data: { media_content_ids: ids } }, { label, quiet: true });
}

export function playFromQueue(entityId: string, item: QueueItem, label: string) {
  return runCommand(
    { action: 'sonos.play_queue', entityIds: [entityId], data: { queue_position: item.position, key: item.key } },
    { label: `${label}: ${item.title}` },
  );
}

export function removeFromQueue(entityId: string, item: QueueItem, label: string) {
  return runCommand(
    { action: 'sonos.remove_from_queue', entityIds: [entityId], data: { queue_position: item.position, key: item.key } },
    { label: `${label}: ${item.title}` },
  );
}

/** Server rewrites artwork to a token-free path; make it relative so it also works behind ingress. */
export function artworkUrl(entity: HassEntity | undefined): string | null {
  const pic = entity?.attributes.entity_picture;
  if (typeof pic !== 'string' || !pic) return null;
  return pic.startsWith('/api/') ? pic.slice(1) : pic.startsWith('api/') ? pic : null;
}

/** Sonos groups: the coordinator is listed first in group_members. */
export function groupOf(entity: HassEntity | undefined): string[] {
  const members = entity?.attributes.group_members;
  return Array.isArray(members) && members.length ? (members as string[]) : entity ? [entity.entity_id] : [];
}

/** Current playback position in seconds, extrapolated while playing. */
export function livePosition(entity: HassEntity | undefined, now: number): number | null {
  const pos = entity?.attributes.media_position;
  if (typeof pos !== 'number') return null;
  if (entity?.state !== 'playing') return pos;
  const updated = Date.parse(String(entity.attributes.media_position_updated_at ?? ''));
  if (!Number.isFinite(updated)) return pos;
  const duration = Number(entity.attributes.media_duration ?? Infinity);
  return Math.min(duration, pos + (now - updated) / 1000);
}
