/**
 * The drawing surface: tracing image, grid, the floor below as a ghost, rooms,
 * walls, openings, labels, the selection and what follows the pointer. Fills
 * the editor; the panels float over it.
 */
import { floorBounds, labelAnchor, type PlanFloor, type Rect } from '@thuis/shared';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { currentLocale, useLang } from '../../../i18n';
import { fitView, gridSteps, scaleBar, viewBox, type View } from '../model/view';
import { formatLength } from '../model/format';
import { currentFloor, floorBelow, useEditor, useView } from '../store';
import { DraftOverlay } from './DraftOverlay';
import { GhostLayer, LabelsLayer, OpeningSelection, OpeningsLayer, RoomSelection, RoomsLayer, TracingImage, WallSelection, WallsLayer } from './layers';
import { useCanvasGestures } from './useCanvasGestures';

/** What "fit" frames: the floor's drawing and its tracing image, or a default area when both are empty. */
export function floorFrame(floor: PlanFloor | undefined): Rect | null {
  if (!floor) return null;
  const rects: Rect[] = [];
  const drawn = floorBounds(floor);
  if (drawn) rects.push(drawn);
  const bg = floor.background;
  if (bg && !drawn) {
    const w = bg.width * bg.scale;
    const h = bg.height * bg.scale;
    rects.push([bg.origin[0], bg.origin[1] - h, bg.origin[0] + w, bg.origin[1]]);
  }
  if (!rects.length) return null;
  return [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
}

export function fitToFloor() {
  const { size, insets } = useView.getState();
  useView.setState({ view: fitView(floorFrame(currentFloor()), size, insets), fitted: true });
}

function gridStyle(view: View, size: { width: number; height: number }): React.CSSProperties {
  const { minor, major } = gridSteps(view.scale);
  const ox = size.width / 2 - view.cx * view.scale;
  const oy = size.height / 2 + view.cy * view.scale;
  return {
    '--grid-minor': `${minor * view.scale}px`,
    '--grid-major': `${major * view.scale}px`,
    '--grid-x': `${ox}px`,
    '--grid-y': `${oy}px`,
  } as React.CSSProperties;
}

function ScaleBar({ scale, locale }: { scale: number; locale: string }) {
  const { metres, px } = scaleBar(scale, 110);
  return (
    <div className="planner__scale" aria-hidden="true">
      <span className="planner__scale-bar" style={{ width: px }} />
      <span className="planner__scale-text tabular">{formatLength(metres, locale)}</span>
    </div>
  );
}

export function PlanCanvas({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const plan = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const imageMode = useEditor((s) => s.imageMode);
  const view = useView((s) => s.view);
  const size = useView((s) => s.size);
  const fitted = useView((s) => s.fitted);
  const lang = useLang();
  const locale = currentLocale(lang);
  const floor = useMemo(() => currentFloor(), [plan, floorId]);
  const below = useMemo(() => (floor ? floorBelow(plan, floor.id) : undefined), [plan, floor]);
  const labels = useMemo(() => floor?.rooms.filter((r) => r.polygon.length >= 3).map((r) => labelAnchor(r.polygon)) ?? [], [floor?.rooms]);

  useCanvasGestures(ref);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      useView.setState({ size: { width: Math.max(1, r.width), height: Math.max(1, r.height) } });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Frame the drawing once the canvas has its size (and again after "start from the example").
  useEffect(() => {
    if (!fitted && size.width > 1) fitToFloor();
  }, [fitted, size.width, size.height]);

  const box = viewBox(view, size);
  const selectedWall = selection?.kind === 'wall' ? floor?.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpening = selection?.kind === 'opening' ? floor?.openings.find((o) => o.id === selection.id) : undefined;
  const openingWall = selectedOpening ? floor?.walls.find((w) => w.id === selectedOpening.wallId) : undefined;
  const selectedRoom = selection?.kind === 'room' ? floor?.rooms.find((r) => r.id === selection.id && r.polygon.length >= 3) : undefined;
  const mode = imageMode ? `image-${imageMode}` : tool;

  return (
    <div ref={ref} className={`planner__canvas ${className}`} data-tool={mode}>
      {floor?.background && (
        <svg className="planner__layer" viewBox={box} preserveAspectRatio="none" aria-hidden="true">
          <TracingImage background={floor.background} />
        </svg>
      )}
      <div className="planner__grid" style={gridStyle(view, size)} aria-hidden="true" />
      <svg className="planner__layer planner__svg" viewBox={box} preserveAspectRatio="none" role="img" aria-label={floor?.name}>
        {floor && <RoomsLayer rooms={floor.rooms} />}
        {below && <GhostLayer floor={below} />}
        {floor && (
          <>
            <WallsLayer floor={floor} />
            <OpeningsLayer walls={floor.walls} openings={floor.openings} />
            {selectedRoom && <RoomSelection room={selectedRoom} scale={view.scale} />}
            <LabelsLayer rooms={floor.rooms} scale={view.scale} locale={locale} selectedId={selectedRoom?.id ?? null} />
            {selectedWall && <WallSelection wall={selectedWall} scale={view.scale} locale={locale} labels={labels} />}
            {selectedOpening && openingWall && <OpeningSelection wall={openingWall} openingId={selectedOpening.id} floor={floor} scale={view.scale} locale={locale} />}
            <DraftOverlay floor={floor} scale={view.scale} locale={locale} />
          </>
        )}
      </svg>
      <ScaleBar scale={view.scale} locale={locale} />
    </div>
  );
}
