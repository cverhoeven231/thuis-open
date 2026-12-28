// Namespace 'hallway' (Dutch). Same keys as ../en/hallway.ts.
import type en from '../en/hallway';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Wie is er thuis',
  home: 'Thuis',
  away: 'Weg',
  unknown: 'Onbekend',
  auto: 'Automatisch',
  manual: 'Zelf ingesteld',
  tapToSet: 'Tik om in te stellen',
  since: 'sinds {time}',
  tileHome: '{name}: thuis. Tik voor weg.',
  tileAway: '{name}: weg. Tik voor thuis.',
  tileUnknown: '{name}: onbekend. Tik voor thuis.',
  everyoneAway: 'Iedereen weg',
  everyoneIsAway: 'Iedereen is weg',
  failed: 'Dat is niet gelukt',
  empty: 'Er staat nog niemand op dit scherm',
  emptyText: 'Kies in Thuis wie erop staan: Instellingen → Gangscherm.',
  settings: {
    people: 'Personen',
    peopleText: 'Je wisselt de status door op het scherm te tikken. Iemand kan ook een persoon uit Home Assistant volgen en wisselt dan vanzelf; een tik gaat voor, tot Home Assistant meldt dat diegene thuiskomt of weggaat.',
    name: 'Naam',
    follows: 'Volgt',
    byHand: 'Alleen met de hand',
    gone: '{entity} (niet gevonden)',
    remove: '{name} verwijderen',
    add: 'Persoon toevoegen',
    saved: 'Het gangscherm is bijgewerkt',
    saveFailed: 'Niet bewaard',
    loadFailed: 'De personen konden niet worden geladen',
    screen: 'Op het scherm',
    screenText: 'Open dit adres in de browser van het scherm en koppel het één keer met je toegangscode:',
    open: 'Gangscherm openen',
  },
};

export default nl;
