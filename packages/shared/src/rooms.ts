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
}

/**
 * Suggest one of the home's rooms for free text (area name, device name,
 * entity id): first by the room's own name, then by its type when only one
 * room has that type. Suggestions only; the user confirms them.
 */
export function suggestRoom(rooms: readonly RoomCandidate[], ...texts: Array<string | null | undefined>): string | null {
  const text = words(...texts);
  if (!text.set.size) return null;
  // The room's own name, longest first ("Kids room" before "Room").
  const byName = [...rooms].sort((a, b) => b.name.length - a.name.length);
  for (const room of byName) {
    const name = words(room.name).haystack.trim();
    if (name && (name.length <= 4 ? text.set.has(name) : text.haystack.includes(name))) return room.id;
  }
  const type = suggestRoomType(...texts);
  if (!type) return null;
  const ofType = rooms.filter((r) => r.type === type);
  return ofType.length === 1 ? ofType[0]!.id : null;
}
