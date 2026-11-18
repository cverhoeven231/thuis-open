// Namespace 'trains' (Dutch). Same keys as ../en/trains.ts.
import type en from '../en/trains';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Treinen',
  fromStation: 'vanaf {station}',
  status: {
    onTime: 'Op tijd',
    late: '+{minutes} min',
    cancelled: 'Rijdt niet',
    unavailable: 'Niet beschikbaar',
    noTrain: 'Geen trein gevonden',
    alternativeTransport: 'Vervangend vervoer',
    disruption: 'Storing',
    maintenance: 'Werkzaamheden',
    changeNoticed: 'Gewijzigd',
    uncertain: 'Onzeker',
    notPossible: 'Niet mogelijk',
    transferNotPossible: 'Overstap niet haalbaar',
    additional: 'Extra trein',
  },
  platform: 'Spoor {platform}',
  platformChanged: 'Spoor {platform} (was {planned})',
  arrival: 'aankomst {time}',
  transfers: { one: '1 overstap', other: '{count} overstappen' },
  next: 'Daarna {time}',
  spoken: {
    departure: 'vertrek {time}',
    planned: 'gepland {time}',
    platformChanged: 'spoor gewijzigd naar {platform}',
    next: 'daarna {time}',
  },
};

export default nl;
