// Namespace 'energy' (Dutch). Same keys as ../en/energy.ts.
import type en from '../en/energy';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Energie',
  view: { label: 'Wat je ziet', overview: 'Overzicht', solar: 'Zonnepanelen' },
  loading: 'Meters worden gelezen…',
  failed: 'De energiegegevens zijn niet te lezen',
  delay: 'Home Assistant werkt deze cijfers één keer per uur bij.',
  perStep: '{unit} {step}',
  used: 'Verbruikt',
  produced: 'Opgewekt',
  gridIn: 'Van het net',
  gridOut: 'Teruggeleverd',
  batteryIn: 'In de batterij',
  batteryOut: 'Uit de batterij',
  gas: 'Gas',
  water: 'Water',
  usedChart: 'Verbruik',
  producedChart: 'Opbrengst zonnepanelen',
  fromSolar: 'Zonnepanelen',
  fromBattery: 'Batterij',
  fromGrid: 'Net',
  devices: 'Per apparaat',
  costs: {
    title: 'Kosten',
    gridIn: 'Stroom van het net',
    gridOut: 'Teruggeleverde stroom',
    gas: 'Gas',
    water: 'Water',
    total: 'Totaal',
  },
  noMeter: {
    title: 'Verbruik komt met de slimme meter',
    body: 'Voeg je stroommeter toe aan het Energie-dashboard in Home Assistant. Wat je huis verbruikt, verschijnt hier dan vanzelf.',
  },
  setup: {
    title: 'Meer uit Home Assistant',
    body: 'Stel in Home Assistant het Energie-dashboard in, dan zie je hier ook totalen per dag, week, maand en jaar.',
  },
  empty: {
    title: 'Nog geen energiemeters',
    body: 'Kies de sensoren van je zonnepanelen bij Instellingen, onder Apparaten.',
    action: 'Open Instellingen',
  },
};

export default nl;
