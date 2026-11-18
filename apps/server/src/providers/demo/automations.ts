/**
 * The demo's rules, the kind a family sets up in Home Assistant: heating down
 * at night, lights on at sunset, a warm office on days someone works from
 * home. They don't run; they can be switched on and off, and show when they
 * "last ran".
 */
import { ServiceError } from '../../errors';
import type { DemoWorld } from './world';

interface DemoRule {
  entityId: string;
  name: string;
  description: string;
  /** When it runs, local time "HH:MM": it last ran at the latest such moment before now. */
  at: string;
}

/** The latest moment at local time HH:MM before `now`. */
function lastAt(now: number, at: string): number {
  const [h, m] = at.split(':').map(Number);
  const t = new Date(now);
  t.setHours(h!, m!, 0, 0);
  if (t.getTime() > now) t.setDate(t.getDate() - 1);
  return t.getTime();
}

export const DEMO_RULES: DemoRule[] = [
  {
    entityId: 'automation.heating_down_at_night',
    name: 'Heating down at night',
    description: 'At 23:00, every radiator that is heating and set above 16° goes to 16°. Radiators that are off stay off.',
    at: '23:00',
  },
  {
    entityId: 'automation.lights_on_at_sunset',
    name: 'Lights on at sunset',
    description: 'At sunset, when someone is home, the living room floor lamp and the garden lights come on at 40%.',
    at: '17:12',
  },
  {
    entityId: 'automation.office_warm_when_working_from_home',
    name: 'Office warm on work-from-home days',
    description:
      "On days with 'Working from home' in the Work calendar: if it is colder than 12° outside at 08:30, the office radiator goes to 20°. At 17:30 it goes back to 16°, unless someone changed it by hand.",
    at: '08:30',
  },
];

export class DemoAutomations {
  constructor(private readonly world: DemoWorld) {
    for (const rule of DEMO_RULES) {
      world.set(rule.entityId, 'on', {
        friendly_name: rule.name,
        id: rule.entityId.split('.')[1],
        last_triggered: new Date(lastAt(world.now(), rule.at)).toISOString(),
        mode: 'single',
        current: 0,
      });
    }
  }

  has(entityId: string): boolean {
    return DEMO_RULES.some((r) => r.entityId === entityId);
  }

  description(entityId: string): string {
    const rule = DEMO_RULES.find((r) => r.entityId === entityId);
    if (!rule) throw new ServiceError('ha_error', `Automation not found: ${entityId}`);
    return rule.description;
  }

  handle(entityId: string, service: string): void {
    if (service !== 'turn_on' && service !== 'turn_off') throw new ServiceError('ha_error', `Action automation.${service} not found`);
    this.world.patch(entityId, { state: service === 'turn_on' ? 'on' : 'off' });
  }
}
