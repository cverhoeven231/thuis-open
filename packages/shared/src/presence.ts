/**
 * Who is home: the people on the hallway screen. Someone can follow a person
 * (or device tracker) in Home Assistant, be set by hand on the screen, or both.
 */

/** A person as set up in Settings. */
export interface PresencePerson {
  id: string;
  name: string;
  /** person.* or device_tracker.* to follow; null = only set by hand. */
  entityId: string | null;
}

/** A person as shown on the hallway screen. No location: only home or not. */
export interface PresenceState {
  id: string;
  name: string;
  /** null = not known yet. */
  home: boolean | null;
  /** Follows Home Assistant ('auto'), or was set on a screen instead ('manual'); null = always set on a screen. */
  source: 'auto' | 'manual' | null;
  /** ISO time since when they are home or away; null when not known. */
  since: string | null;
}

/** GET /api/presence: the setup, and what in Home Assistant can be followed. */
export interface PresenceSetup {
  people: PresencePerson[];
  available: Array<{ entityId: string; name: string }>;
}

export const PRESENCE_DOMAINS: readonly string[] = ['person', 'device_tracker'];
/** More tiles than this don't fit a small screen. */
export const PRESENCE_MAX_PEOPLE = 6;
export const PRESENCE_NAME_MAX = 24;
