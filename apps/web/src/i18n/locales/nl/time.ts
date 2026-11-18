// Namespace 'time' (Dutch). Same keys as ../en/time.ts.
import type en from '../en/time';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  greeting: {
    night: 'Goedenacht',
    morning: 'Goedemorgen',
    afternoon: 'Goedemiddag',
    evening: 'Goedenavond',
  },
  justNow: 'zojuist',
  minutesAgo: '{count} min geleden',
  atTime: 'om {time}',
  unknown: 'onbekend',
  hours: { one: '{n} uur', other: '{n} uur' },
  minutes: '{n} min',
  hoursShort: '{n}u',
  minutesShort: '{n}m',
};

export default nl;
