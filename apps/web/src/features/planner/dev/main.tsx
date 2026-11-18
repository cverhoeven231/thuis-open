/**
 * Development harness for the plan editor (apps/web/planner-dev.html): the
 * editor on its own, without the app shell or a server. Saving runs the
 * server's own validation (parsePlan) in the browser; uploaded images stay in
 * the page. Options in the URL:
 *
 *   ?plan=demo|empty|big   start plan (default demo; big = ~500 walls for performance)
 *   ?theme=dark        dark theme
 *   ?lang=nl           Dutch
 *   ?remote=1          as if used from outside the home
 */
import { DEMO_PLAN, emptyPlan, type HomePlan, type MappedEntity } from '@thuis/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { parsePlan } from '../../../../../server/src/plan/schema';
import { useLangStore } from '../../../i18n';
import { setState, useApp } from '../../../state/store';
import { useUi } from '../../../state/ui';
import { setPlanImageUrl } from '../api';
import PlanEditor from '../PlanEditor';
import { PlannerSettings } from '../PlannerSettings';
import { useDraft, useEditor, useView } from '../store';
import '../../../styles/tokens.css';
import '../../../styles/app.css';
import '../../../styles/planner.css';

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';
useLangStore.setState({ pref: params.get('lang') === 'nl' ? 'nl' : 'en' });

/** A floor of 16 × 15 rooms of 3 m: 511 walls, 120 rooms and 120 doors. */
function bigPlan(): HomePlan {
  const cols = 16;
  const rows = 15;
  const walls: HomePlan['floors'][number]['walls'] = [];
  const openings: HomePlan['floors'][number]['openings'] = [];
  const rooms: HomePlan['floors'][number]['rooms'] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c < cols; c++) walls.push({ id: `h-${r}-${c}`, a: [c * 3, r * 3], b: [c * 3 + 3, r * 3], thickness: r === 0 || r === rows ? 0.3 : 0.1 });
  for (let c = 0; c <= cols; c++) for (let r = 0; r < rows; r++) walls.push({ id: `v-${c}-${r}`, a: [c * 3, r * 3], b: [c * 3, r * 3 + 3], thickness: c === 0 || c === cols ? 0.3 : 0.1 });
  for (let i = 0; i < 120; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    rooms.push({ id: `room-${i}`, name: `Room ${i + 1}`, type: 'other', kind: 'indoor', polygon: [[c * 3, r * 3], [c * 3 + 3, r * 3], [c * 3 + 3, r * 3 + 3], [c * 3, r * 3 + 3]] });
    openings.push({ id: `door-${i}`, wallId: `h-${r}-${c}`, type: 'door', offset: 1.5, width: 0.9, sill: 0, head: 2.1, hinge: 'start', swing: 'left' });
  }
  return { ...emptyPlan(), floors: [{ id: 'ground', name: 'Ground floor', elevation: 0, height: 2.6, walls, openings, rooms }] };
}

const start: HomePlan = params.get('plan') === 'empty' ? emptyPlan() : params.get('plan') === 'big' ? bigPlan() : structuredClone(DEMO_PLAN);
const entities = ['living', 'kitchen', 'bedroom'].map(
  (room, i) => ({ entityId: `light.dev_${i}`, role: 'light', room }) as unknown as MappedEntity,
);
setState({
  plan: start,
  hasSnapshot: true,
  mapping: { ...useApp.getState().mapping, entities },
  session: { remote: params.get('remote') === '1' } as never,
});

// --- a fake server -----------------------------------------------------------------

const images = new Map<string, string>();
setPlanImageUrl((id) => images.get(id) ?? '');
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? 'GET').toUpperCase();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.endsWith('api/plan') && method === 'PUT') {
    await new Promise((r) => setTimeout(r, 350));
    if (params.get('remote') === '1') return json(403, { error: 'Only at home' });
    const result = parsePlan(JSON.parse(String(init?.body)));
    if (!result.ok) return json(400, { error: 'Invalid floor plan', details: result.errors });
    const plan = { ...result.plan, updatedAt: new Date().toISOString() };
    (window as unknown as { __savedPlan: HomePlan }).__savedPlan = plan;
    return json(200, plan);
  }
  if (url.endsWith('api/plan/images') && method === 'POST') {
    const blob = init?.body as Blob;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    images.set(id, URL.createObjectURL(blob));
    return json(200, { imageId: id });
  }
  return realFetch(input, init);
};

Object.assign(window, { __planner: { editor: useEditor, view: useView, draft: useDraft, app: useApp } });

if (params.get('closed') !== '1') useUi.getState().openPlanner();

function Harness() {
  const open = useUi((s) => s.plannerOpen);
  const close = useUi((s) => s.closePlanner);
  return open ? (
    <PlanEditor onClose={close} />
  ) : (
    <main style={{ maxWidth: 560, margin: '40px auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PlannerSettings />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
