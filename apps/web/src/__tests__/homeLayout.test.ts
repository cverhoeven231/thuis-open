import { describe, expect, it } from 'vitest';
import { defaultLayout, hideWidget, moveWidget, normalize, resizeWidget, showWidget, type HomeLayout } from '../features/overview/layout';

const ids = (l: HomeLayout) => l.items.map((x) => x.id);

describe('home screen arrangement', () => {
  it('starts from the layout each screen had', () => {
    expect(ids(defaultLayout('wide'))).toEqual(['clock', 'solar', 'trains', 'agenda', 'shopping', 'indoor', 'quick', 'vacuum', 'month', 'rooms']);
    expect(
      defaultLayout('wide')
        .items.filter((x) => x.size === 'half')
        .map((x) => x.id),
    ).toEqual(['month', 'rooms']);
    expect(ids(defaultLayout('phone')).slice(-2)).toEqual(['rooms', 'month']);
    expect(defaultLayout('phone').items.every((x) => x.size === 'full')).toBe(true);
    expect(defaultLayout('tablet-portrait').items.slice(0, 2)).toEqual([
      { id: 'clock', size: 'half' },
      { id: 'indoor', size: 'half' },
    ]);
  });

  it('moves, resizes, hides and brings back', () => {
    let l = defaultLayout('wide');
    l = moveWidget(l, 'indoor', 1);
    expect(ids(l).slice(0, 3)).toEqual(['clock', 'indoor', 'solar']);
    l = resizeWidget(l, 'agenda', 'half');
    expect(l.items.find((x) => x.id === 'agenda')?.size).toBe('half');
    // The vacuum has one size only.
    expect(resizeWidget(l, 'vacuum', 'half')).toBe(l);
    l = hideWidget(l, 'quick');
    expect(ids(l)).not.toContain('quick');
    expect(l.hidden).toEqual(['quick']);
    l = showWidget(l, 'quick', 'wide');
    expect(l.items[0]).toEqual({ id: 'quick', size: 'full' });
    expect(l.hidden).toEqual([]);
  });

  it('repairs what was stored by another version', () => {
    const stored = {
      items: [
        { id: 'rooms', size: 'full' },
        { id: 'weather-radar', size: 'half' },
        { id: 'vacuum', size: 'half' },
        { id: 'rooms', size: 'half' },
        { id: 'clock', size: 'half' },
      ],
      hidden: ['agenda', 'nonsense'],
    } as unknown as HomeLayout;
    const l = normalize(stored, 'wide');
    // Unknown and duplicate widgets dropped, an impossible size corrected.
    expect(l.items.filter((x) => ['rooms', 'vacuum', 'clock'].includes(x.id))).toEqual([
      { id: 'rooms', size: 'full' },
      { id: 'vacuum', size: 'full' },
      { id: 'clock', size: 'half' },
    ]);
    expect(l.hidden).toEqual(['agenda']);
    // Widgets it didn't know yet come in after the one before them in the default (skipping hidden ones).
    expect(ids(l)).toEqual(['rooms', 'vacuum', 'month', 'clock', 'solar', 'trains', 'shopping', 'indoor', 'quick']);
    expect(normalize(null, 'phone')).toEqual(defaultLayout('phone'));
  });
});
