/** The demo household: one person who follows a (pretend) phone, one who is only set by hand. */
import type { PresencePerson } from '@thuis/shared';
import type { DemoWorld } from './world';

export const DEMO_PERSON_ID = 'person.sam';

export const DEMO_PEOPLE: PresencePerson[] = [
  { id: 'sam', name: 'Sam', entityId: DEMO_PERSON_ID },
  { id: 'kim', name: 'Kim', entityId: null },
];

export function addDemoPerson(world: DemoWorld): void {
  world.set(DEMO_PERSON_ID, 'home', { friendly_name: 'Sam' });
}
