/**
 * Rooms come from the floor plan (see plan.ts); their ids are chosen by the
 * user's plan, not by the app. A room's type decides its icon, the look of its
 * floor in 3D, and which Home Assistant names suggest it.
 */

export const ROOM_TYPES = [
  'living',
  'kitchen',
  'dining',
  'bedroom',
  'kids',
  'office',
  'bathroom',
  'toilet',
  'hall',
  'stairs',
  'laundry',
  'storage',
  'garage',
  'outdoor',
  'other',
] as const;

export type RoomType = (typeof ROOM_TYPES)[number];

/** Room ids are plan ids (see PLAN_ID_PATTERN). */
export type RoomId = string;

export function isRoomType(value: unknown): value is RoomType {
  return typeof value === 'string' && (ROOM_TYPES as readonly string[]).includes(value);
}

/**
 * Words (English and Dutch) that point to a room type in a Home Assistant
 * area, device or entity name. Short words must match as whole words.
 */
export const ROOM_TYPE_KEYWORDS: Record<RoomType, string[]> = {
  living: ['living', 'livingroom', 'lounge', 'sitting', 'family room', 'woonkamer', 'zitkamer', 'huiskamer'],
  kitchen: ['kitchen', 'keuken'],
  dining: ['dining', 'eetkamer', 'eettafel'],
  bedroom: ['bedroom', 'master', 'slaapkamer', 'slaap'],
  kids: ['kids', 'nursery', 'children', 'child', 'kinderkamer', 'kinderen', 'babykamer'],
  office: ['office', 'study', 'werkkamer', 'kantoor', 'studeerkamer'],
  bathroom: ['bathroom', 'bath', 'shower', 'badkamer', 'douche'],
  toilet: ['toilet', 'wc', 'restroom', 'powder'],
  hall: ['hall', 'hallway', 'entrance', 'entry', 'landing', 'corridor', 'gang', 'hal', 'entree', 'overloop'],
  stairs: ['stairs', 'staircase', 'trap', 'trappenhuis'],
  laundry: ['laundry', 'utility', 'washroom', 'bijkeuken', 'washok', 'wasruimte'],
  storage: ['storage', 'closet', 'pantry', 'attic', 'berging', 'zolder', 'kast', 'schuur'],
  garage: ['garage', 'carport'],
  outdoor: ['garden', 'balcony', 'terrace', 'patio', 'yard', 'porch', 'tuin', 'balkon', 'terras', 'veranda'],
  other: [],
};

function words(...texts: Array<string | null | undefined>): { haystack: string; set: Set<string> } {
  const haystack = texts
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_.\-]+/g, ' ');
  return { haystack, set: new Set(haystack.split(/\s+/).filter(Boolean)) };
}

function matches(keyword: string, text: { haystack: string; set: Set<string> }): boolean {
  // "hal" must match as a whole word (avoid "halogen"); longer words may be substrings.
  return keyword.length <= 4 && !keyword.includes(' ') ? text.set.has(keyword) : text.haystack.includes(keyword);
}

/** The room type a name suggests ("Keuken" → kitchen), if any. */
export function suggestRoomType(...texts: Array<string | null | undefined>): RoomType | null {
  const text = words(...texts);
  for (const type of ROOM_TYPES) {
    if (ROOM_TYPE_KEYWORDS[type].some((k) => matches(k, text))) return type;
  }
  return null;
}

/** Just enough of a room to suggest it. */
export interface RoomCandidate {
  id: string;
  name: string;
  type: RoomType;
  /** The plan floor it is on, to tell rooms with the same kind of name apart. */
  floorId?: string;
}

/** `by: 'type'` is the weakest: the text only names the kind of room. */
export interface RoomMatch {
  room: string;
  by: 'name' | 'type';
}

/** The words that tell rooms of one type apart ("Office Sam" → sam), without the word for the type itself. */
function ownWords(type: RoomType, text: { set: Set<string> }): string[] {
  return [...text.set].filter((w) => w.length > 2 && w !== 'room' && w !== 'kamer' && !ROOM_TYPE_KEYWORDS[type].some((k) => w.includes(k)));
}

const only = <T>(list: readonly T[]): T | null => (list.length === 1 ? list[0]! : null);

/**
 * The room a text points to, and how. The full name counts most. With a floor,
 * a looser match must be on that floor. Rooms the text can't tell apart (two
 * called "Office") give no match: no suggestion beats a wrong one.
 */
export function matchRoom(rooms: readonly RoomCandidate[], texts: ReadonlyArray<string | null | undefined>, floorId?: string): RoomMatch | null {
  const text = words(...texts);
  if (!text.set.size) return null;
  const byName = (room: RoomCandidate | null): RoomMatch | null => (room ? { room: room.id, by: 'name' } : null);
  const named = rooms.map((room) => ({ room, name: words(room.name) }));
  const nameOf = (n: { name: { set: Set<string> } }) => [...n.name.set].join(' ');
  const onFloor = (room: RoomCandidate) => !floorId || !room.floorId || room.floorId === floorId;

  const exact = named.filter((n) => nameOf(n) === [...text.set].join(' ')).map((n) => n.room);
  if (exact.length) return byName(only(exact) ?? only(exact.filter(onFloor)));

  // The room's own name within the text, longest first ("Kids room" before "Room").
  const here = named.filter((n) => onFloor(n.room));
  const within = here
    .filter((n) => {
      const name = nameOf(n);
      if (!name) return false;
      return (name.length > 4 && text.haystack.includes(name)) || [...n.name.set].every((w) => text.set.has(w));
    })
    .sort((a, b) => nameOf(b).length - nameOf(a).length);
  if (within.length) return byName(only(within.filter((n) => nameOf(n) === nameOf(within[0]!)))?.room ?? null);

  const type = suggestRoomType(...texts);
  if (!type) return null;
  const ofType = here.filter((n) => n.room.type === type);
  if (ofType.length === 1) return { room: ofType[0]!.room.id, by: 'type' };
  // "Study Sam" is the room "Office Sam", not "Office Kim".
  return byName(only(ofType.filter((n) => ownWords(type, n.name).some((w) => text.set.has(w))))?.room ?? null);
}

/**
 * Suggest one of the home's rooms for free text (area name, device name,
 * entity id): first by the room's own name, then by its type when only one
 * room has that type. Suggestions only; the user confirms them.
 */
export function suggestRoom(rooms: readonly RoomCandidate[], ...texts: Array<string | null | undefined>): string | null {
  return matchRoom(rooms, texts)?.room ?? null;
}

/**
 * Suggest a room for each of a list of places (Home Assistant areas, a robot's
 * segments). Together they say more than one by one: a room that one place
 * names is not also the room of another place that is merely the same type
 * ("Office Kim" is not "Office Sam", even if that is the only office drawn).
 */
export function matchPlaces<K>(rooms: readonly RoomCandidate[], places: ReadonlyArray<{ key: K; name: string; floorId?: string }>): Map<K, string> {
  const found = places.map((p) => ({ key: p.key, match: matchRoom(rooms, [p.name], p.floorId) }));
  const named = new Set(found.filter((f) => f.match?.by === 'name').map((f) => f.match!.room));
  const out = new Map<K, string>();
  for (const { key, match } of found) if (match && (match.by === 'name' || !named.has(match.room))) out.set(key, match.room);
  return out;
}
