// Namespace 'setup' (Dutch). Same keys as ../en/setup.ts.
import type en from '../en/setup';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Je woning instellen',
  progress: '{done} van {total} klaar',
  hide: 'Verbergen',
  done: 'klaar',
  connect: {
    title: 'Home Assistant koppelen',
    body: 'Thuis wacht op Home Assistant. Kijk in Home Assistant naar de configuratie van de app; de melding hierboven zegt wat er ontbreekt.',
  },
  plan: {
    title: 'Teken je plattegrond',
    body: 'Teken de muren, zet er deuren en ramen in en tik in elke ruimte om er een kamer van te maken. Thuis maakt er de 3D-weergave van.',
    action: 'Plattegrond tekenen',
  },
  devices: {
    title: 'Kies je apparaten',
    body: 'Kies welke lampen, thermostaten, speakers en sensoren Thuis toont, en in welke kamer ze staan. De voorstellen volgen je ruimtes in Home Assistant.',
    action: 'Apparaten kiezen',
  },
};

export default nl;
