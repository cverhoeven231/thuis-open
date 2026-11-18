// Namespace 'room' (Dutch). Same keys as ../en/room.ts.
import type en from '../en/room';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  backToOverview: 'Overzicht',
  source: {
    sensor: 'Temperatuursensor',
    thermostat: 'Thermostaat (geen kamersensor)',
  },
  humidity: '{value} luchtvochtigheid',
  noTemperature: 'Geen temperatuurmeting in deze kamer.',
  empty: {
    title: 'Nog niets gekoppeld',
    body: 'Er zijn nog geen Home Assistant-apparaten aan deze kamer gekoppeld.',
    action: 'Apparaten koppelen',
  },
  controls: 'Verwarming en licht',
  scenes: 'Scènes',
  music: 'Muziek',
  devices: 'Apparaten',
  highHumidity: 'Hoge luchtvochtigheid ({value}). Even ventileren helpt.',
  scene: 'Scène {name}',
  kind: {
    thermostat: 'Thermostaat',
    sensor: 'Sensor',
    light: 'Lamp',
    speaker: 'Speaker',
    vacuum: 'Robotstofzuiger',
  },
  unavailable: 'Niet bereikbaar',
  connected: 'Verbonden',
};

export default nl;
