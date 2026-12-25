// Namespace 'energy' (Dutch). Same keys as ../en/energy.ts.
import type en from '../en/energy';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Energie',
  empty: {
    title: 'Nog geen energiemeters',
    body: 'Kies de sensoren van je zonnepanelen bij Instellingen, onder Apparaten.',
    action: 'Open Instellingen',
  },
};

export default nl;
