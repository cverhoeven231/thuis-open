// Namespace 'lights' (Dutch). Same keys as ../en/lights.ts.
import type en from '../en/lights';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Licht',
  someOn: '{on} van {total} lampen aan',
  allAreOff: 'Alle lampen zijn uit',
  allLights: 'Alle lampen',
  allOff: 'Alles uit',
  roomLights: 'Lampen {room}',
  onOf: '{on} van {total} aan',
  turnOn: '{name} aanzetten',
  turnOff: '{name} uitzetten',
  unavailable: 'Niet bereikbaar',
  brightness: 'Helderheid',
  roomBrightness: 'Helderheid kamer',
  colorOf: 'Kleur van {name}',
  colorTemperature: 'Kleurtemperatuur',
  color: 'Kleur',
  tileOne: 'Lamp',
  tileMany: 'Licht',
  empty: {
    title: 'Geen lampen gekoppeld',
    body: 'Koppel je lampen aan kamers in Instellingen.',
    action: 'Naar instellingen',
  },
  colors: {
    amber: 'Amber',
    coral: 'Koraal',
    pink: 'Roze',
    lavender: 'Lavendel',
    blue: 'Blauw',
    turquoise: 'Turquoise',
    green: 'Groen',
    lemon: 'Citroen',
  },
};

export default nl;
