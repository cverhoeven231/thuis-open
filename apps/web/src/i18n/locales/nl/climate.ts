// Namespace 'climate' (Dutch). Same keys as ../en/climate.ts.
import type en from '../en/climate';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Klimaat',
  heatingCount: { one: '{count} thermostaat verwarmt', other: '{count} thermostaten verwarmen' },
  noneHeating: 'Geen thermostaat verwarmt nu',
  empty: {
    title: 'Geen klimaatgegevens',
    body: 'Koppel thermostaten en temperatuursensoren aan kamers.',
    action: 'Naar instellingen',
  },
  byRoom: 'Per kamer',
  table: {
    measured: 'Gemeten',
    thermostat: 'Thermostaat',
    humidity: 'luchtvochtigheid {value}',
    fromThermostat: 'thermostaat',
    none: 'geen',
  },
  thermostats: 'Thermostaten',
  footnote:
    'De meting van een thermostaat kan afwijken van die in de rest van de kamer; welke sensor hij volgt, stel je in Home Assistant in. Schema’s en regels maak je in Home Assistant; gekoppelde regels zie je hier en zet je aan of uit.',
  modes: {
    off: 'Uit',
    heat: 'Verwarmen',
    cool: 'Koelen',
    heat_cool: 'Verwarmen/koelen',
    auto: 'Automatisch',
  },
  status: {
    unavailable: 'Niet bereikbaar',
    heating: 'Verwarmt',
    idle: 'Niet actief',
    atTemperature: 'Op temperatuur',
  },
  thermostat: 'Thermostaat',
  measured: '{temp} gemeten',
  targetOf: 'Doeltemperatuur {name}',
  caption: 'Doel',
  captionOff: 'Verwarming',
  colder: 'Kouder',
  warmer: 'Warmer',
  colderOf: 'Kouder, {name}',
  warmerOf: 'Warmer, {name}',
  modeOf: 'Stand {name}',
  heating: 'Verwarming',
  facts: {
    temperature: 'Temperatuur thermostaat',
    activity: 'Activiteit',
    updated: 'Bijgewerkt',
  },
  rules: {
    title: 'Regels',
    description: 'Ze draaien in Home Assistant, ook als dit scherm uit is.',
    unavailable: 'Niet beschikbaar',
    off: 'Staat uit: gebeurt niet',
    lastRun: 'Laatst uitgevoerd {when}',
    neverRun: 'Nog niet uitgevoerd',
    toggle: '{name} aan',
  },
};

export default nl;
