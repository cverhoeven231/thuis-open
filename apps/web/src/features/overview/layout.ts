import type { TKey } from '../../i18n';
import type { LayoutMode } from '../../lib/environment';

/*
 * The home screen as a grid of two columns: each widget is half or full
 * width, in an order of the user's choosing, or hidden. Kept per device and
 * per layout (iPad landscape, iPad portrait, phone), since each has its own
 * room. Pure functions; the store keeps the result.
 */

export type WidgetId = 'clock' | 'solar' | 'trains' | 'agenda' | 'shopping' | 'indoor' | 'quick' | 'vacuum' | 'month' | 'rooms';
export type WidgetSize = 'half' | 'full';

export interface HomeLayout {
  items: Array<{ id: WidgetId; size: WidgetSize }>;
  hidden: WidgetId[];
}

/** The sizes each widget can have (the first is its natural one). Names: `overview.widgets.<id>` (see widgetLabel). */
export const WIDGET_INFO: Record<WidgetId, { sizes: WidgetSize[] }> = {
  clock: { sizes: ['full', 'half'] },
  solar: { sizes: ['full', 'half'] },
  trains: { sizes: ['full', 'half'] },
  agenda: { sizes: ['full', 'half'] },
  shopping: { sizes: ['full', 'half'] },
  indoor: { sizes: ['full', 'half'] },
  quick: { sizes: ['full', 'half'] },
  vacuum: { sizes: ['full'] },
  month: { sizes: ['half', 'full'] },
  rooms: { sizes: ['half', 'full'] },
};

/** The text key of a widget's name. */
export function widgetLabel(id: WidgetId): TKey {
  return `overview.widgets.${id}`;
}

const ORDER: WidgetId[] = ['clock', 'solar', 'trains', 'agenda', 'shopping', 'indoor', 'quick', 'vacuum', 'month', 'rooms'];

export function defaultLayout(mode: LayoutMode): HomeLayout {
  const items = (ids: WidgetId[], half: WidgetId[]) => ({
    items: ids.map((id) => ({ id, size: half.includes(id) ? 'half' : 'full' }) as const),
    hidden: [],
  });
  if (mode === 'phone') return items(['clock', 'solar', 'trains', 'agenda', 'shopping', 'indoor', 'quick', 'vacuum', 'rooms', 'month'], []);
  if (mode === 'tablet-portrait')
    return items(
      ['clock', 'indoor', 'solar', 'trains', 'agenda', 'shopping', 'quick', 'vacuum', 'month', 'rooms'],
      ['clock', 'indoor', 'month', 'rooms'],
    );
  return items(ORDER, ['month', 'rooms']);
}

/**
 * A stored layout made fit for this version: unknown widgets dropped, sizes
 * a widget can't have corrected, and widgets added since put in where the
 * default has them (after the widget before them there).
 */
export function normalize(stored: HomeLayout | null | undefined, mode: LayoutMode): HomeLayout {
  const base = defaultLayout(mode);
  if (!stored || !Array.isArray(stored.items)) return base;
  const seen = new Set<WidgetId>();
  const items: HomeLayout['items'] = [];
  for (const item of stored.items) {
    if (!item || !(item.id in WIDGET_INFO) || seen.has(item.id)) continue;
    seen.add(item.id);
    const sizes = WIDGET_INFO[item.id].sizes;
    items.push({ id: item.id, size: sizes.includes(item.size) ? item.size : sizes[0]! });
  }
  const hidden = (Array.isArray(stored.hidden) ? stored.hidden : []).filter((id) => id in WIDGET_INFO && !seen.has(id));
  hidden.forEach((id) => seen.add(id));
  base.items.forEach((item, i) => {
    if (seen.has(item.id)) return;
    // After the nearest widget that comes before it in the default and is on the screen.
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = items.findIndex((x) => x.id === base.items[j]!.id);
      if (k !== -1) {
        at = k + 1;
        break;
      }
    }
    items.splice(at, 0, { ...item });
  });
  return { items, hidden: [...new Set(hidden)] };
}

/** Moves a widget to another one's place (the others shift up or down). */
export function moveWidget(layout: HomeLayout, id: WidgetId, to: number): HomeLayout {
  const from = layout.items.findIndex((x) => x.id === id);
  if (from === -1 || to === from || to < 0 || to >= layout.items.length) return layout;
  const items = [...layout.items];
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item!);
  return { ...layout, items };
}

export function resizeWidget(layout: HomeLayout, id: WidgetId, size: WidgetSize): HomeLayout {
  if (!WIDGET_INFO[id].sizes.includes(size)) return layout;
  return { ...layout, items: layout.items.map((x) => (x.id === id ? { ...x, size } : x)) };
}

export function hideWidget(layout: HomeLayout, id: WidgetId): HomeLayout {
  if (!layout.items.some((x) => x.id === id)) return layout;
  return { items: layout.items.filter((x) => x.id !== id), hidden: [...layout.hidden, id] };
}

/** Back on the home screen, at the top: where it's seen. */
export function showWidget(layout: HomeLayout, id: WidgetId, mode: LayoutMode): HomeLayout {
  if (!layout.hidden.includes(id)) return layout;
  const size = defaultLayout(mode).items.find((x) => x.id === id)?.size ?? WIDGET_INFO[id].sizes[0]!;
  return { items: [{ id, size }, ...layout.items], hidden: layout.hidden.filter((x) => x !== id) };
}
