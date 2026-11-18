// Namespace 'shopping' (Dutch). Same keys as ../en/shopping.ts.
import type en from '../en/shopping';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Boodschappen',
  needed: '{count} nodig',
  placeholder: 'Wat is er op?',
  addTo: 'Toevoegen aan {list}',
  loading: 'Lijst laden…',
  unavailable: 'Lijst niet beschikbaar',
  allStocked: 'Alles is in huis',
  bought: 'Eerder gekocht',
  clear: 'Wissen',
  clearConfirm: 'Alles wissen?',
  putBack: '{item} weer op de lijst',
  noMatches: 'Nog niet eerder gekocht',
};

export default nl;
