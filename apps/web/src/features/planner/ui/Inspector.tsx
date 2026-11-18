/**
 * The details of what is selected: a wall, an opening or a room. With nothing
 * selected it shows the floor (name, levels, its rooms, the tracing image)
 * and the home's north. A side panel on wide screens, a sheet on narrow ones.
 */
import {
  PLAN_DEFAULTS,
  ROOM_TYPES,
  floorStyleOf,
  polygonArea,
  sortedFloors,
  suggestRoomType,
  wallLength,
  type HomePlan,
  type OpeningType,
  type PlanFloor,
  type PlanOpening,
  type PlanRoom,
  type PlanWall,
  type RoomType,
} from '@thuis/shared';
import { useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '../../../components/Icon';
import { Toggle } from '../../../components/Toggle';
import { Button, Segmented } from '../../../components/ui';
import { currentLocale, useLang, useT, type TKey } from '../../../i18n';
import { useApp } from '../../../state/store';
import * as edit from '../model/edit';
import { formatArea, formatCentimetres, formatLength } from '../model/format';
import { warningText } from './TopBar';
import { floorWarnings } from '../model/warnings';
import {
  commit,
  commitFloor,
  currentFloor,
  deleteFloor,
  deleteSelection,
  drawPendingRoom,
  findAllRooms,
  finishGesture,
  flipSelectedDoor,
  preview,
  roomTypeLabel,
  say,
  select,
  useEditor,
} from '../store';
import { askConfirm } from './ConfirmDialog';
import { CompassDial } from './Compass';
import { Group, NumberField, Row, SelectField, TextField } from './fields';
import { TracingImageSection } from './TracingImageSection';

function useDeviceCount(roomIds: readonly string[]): number {
  const entities = useApp((s) => s.mapping.entities);
  return useMemo(() => {
    const ids = new Set(roomIds);
    return entities.filter((e) => e.room && ids.has(e.room)).length;
  }, [entities, roomIds.join('|')]);
}

function PanelHeader({ icon, title, subtitle, onDone }: { icon: IconName; title: string; subtitle?: string; onDone?: () => void }) {
  const t = useT();
  return (
    <header className="pl-panel__header">
      <span className="pl-panel__icon">
        <Icon name={icon} size={20} />
      </span>
      <div className="pl-panel__heading">
        <h2 className="pl-panel__title">{title}</h2>
        {subtitle && <p className="pl-panel__subtitle">{subtitle}</p>}
      </div>
      {onDone && (
        <Button size="sm" variant="secondary" onClick={onDone}>
          {t('planner.inspector.deselect')}
        </Button>
      )}
    </header>
  );
}

// --- wall ------------------------------------------------------------------------------

function WallPanel({ wall, floor }: { wall: PlanWall; floor: PlanFloor }) {
  const t = useT();
  const locale = currentLocale(useLang());
  const openings = floor.openings.filter((o) => o.wallId === wall.id).length;
  const quick = [PLAN_DEFAULTS.exteriorWall, PLAN_DEFAULTS.interiorWall];
  return (
    <>
      <PanelHeader icon="wall" title={t('planner.wall.title')} subtitle={formatLength(wallLength(wall), locale)} onDone={() => select(null)} />
      <Group>
        <NumberField
          label={t('planner.wall.length')}
          value={wallLength(wall)}
          min={0.05}
          max={200}
          onCommit={(v) => commitFloor((f) => edit.setWallLength(f, wall.id, v))}
          help={t('planner.wall.lengthHelp')}
        />
        <NumberField
          label={t('planner.wall.thickness')}
          value={wall.thickness * 100}
          unit="cm"
          digits={1}
          min={2}
          max={200}
          onCommit={(v) => commitFloor((f) => edit.patchWall(f, wall.id, { thickness: v / 100 }))}
          help={
            <span className="pl-quick">
              {quick.map((q) => (
                <button key={q} type="button" className={`pl-quick__chip${Math.abs(wall.thickness - q) < 1e-6 ? ' is-selected' : ''}`} onClick={() => commitFloor((f) => edit.patchWall(f, wall.id, { thickness: q }))}>
                  {q === PLAN_DEFAULTS.exteriorWall ? t('planner.thickness.exterior') : t('planner.thickness.interior')} · {formatCentimetres(q, locale)}
                </button>
              ))}
            </span>
          }
        />
        <Row label={t('planner.wall.heightCeiling')}>
          <Toggle
            checked={wall.height === undefined}
            label={t('planner.wall.heightCeiling')}
            onChange={(on) => commitFloor((f) => edit.patchWall(f, wall.id, { height: on ? null : (floor.height ?? PLAN_DEFAULTS.ceilingHeight) }))}
          />
        </Row>
        {wall.height !== undefined && (
          <NumberField label={t('planner.wall.height')} value={wall.height} min={0.3} max={20} onCommit={(v) => commitFloor((f) => edit.patchWall(f, wall.id, { height: v }))} />
        )}
      </Group>
      <p className="pl-panel__note">{t('planner.wall.openings', { count: openings })}</p>
      <Button variant="ghost" icon="trash" className="pl-danger-btn" onClick={deleteSelection}>
        {t('planner.wall.delete')}
      </Button>
    </>
  );
}

// --- opening -----------------------------------------------------------------------------

const OPENING_ICONS: Record<OpeningType, IconName> = { door: 'doorPlan', window: 'windowPlan', opening: 'openingPlan', slidingDoor: 'slidingPlan' };

function OpeningPanel({ opening, wall }: { opening: PlanOpening; wall: PlanWall }) {
  const t = useT();
  const locale = currentLocale(useLang());
  const patch = (p: edit.OpeningPatch) => commitFloor((f) => edit.patchOpening(f, opening.id, p));
  const label = t(`planner.tools.${opening.type}` as TKey);
  return (
    <>
      <PanelHeader icon={OPENING_ICONS[opening.type]} title={label} subtitle={formatLength(opening.width, locale)} onDone={() => select(null)} />
      <div className="pl-types" role="radiogroup" aria-label={t('planner.opening.type')}>
        {(Object.keys(OPENING_ICONS) as OpeningType[]).map((type) => (
          <button key={type} type="button" role="radio" aria-checked={opening.type === type} className={`pl-types__tile${opening.type === type ? ' is-selected' : ''}`} onClick={() => opening.type !== type && patch({ type })}>
            <Icon name={OPENING_ICONS[type]} size={22} />
            <span>{t(`planner.tools.${type}` as TKey)}</span>
          </button>
        ))}
      </div>
      <Group>
        <NumberField label={t('planner.opening.width')} value={opening.width} min={0.1} max={Math.min(30, wallLength(wall))} onCommit={(v) => patch({ width: v })} />
        {opening.type === 'window' ? (
          <>
            <NumberField label={t('planner.opening.sill')} value={opening.sill} min={0} max={19.8} onCommit={(v) => patch({ sill: v })} />
            <NumberField label={t('planner.opening.head')} value={opening.head} min={0.1} max={20} onCommit={(v) => patch({ head: v })} />
          </>
        ) : (
          <NumberField label={t('planner.opening.doorHeight')} value={opening.head} min={0.5} max={20} onCommit={(v) => patch({ head: v, sill: 0 })} />
        )}
      </Group>
      {opening.type === 'door' && (
        <Group>
          <Row label={t('planner.opening.hinge')}>
            <Segmented
              animated={false}
              label={t('planner.opening.hinge')}
              value={opening.hinge ?? 'start'}
              onChange={(hinge) => patch({ hinge })}
              options={[
                { value: 'start', label: t('planner.opening.hingeStart') },
                { value: 'end', label: t('planner.opening.hingeEnd') },
              ]}
            />
          </Row>
          <Row label={t('planner.opening.swing')}>
            <Segmented
              animated={false}
              label={t('planner.opening.swing')}
              value={opening.swing ?? 'left'}
              onChange={(swing) => patch({ swing })}
              options={[
                { value: 'left', label: t('planner.opening.swingLeft') },
                { value: 'right', label: t('planner.opening.swingRight') },
              ]}
            />
          </Row>
          <div className="pl-group__footer">
            <Button size="sm" variant="secondary" icon="flip" onClick={flipSelectedDoor} title={t('planner.tools.withKey', { name: t('planner.opening.flip'), key: 'F' })}>
              {t('planner.opening.flip')}
            </Button>
          </div>
        </Group>
      )}
      <Button variant="ghost" icon="trash" className="pl-danger-btn" onClick={deleteSelection}>
        {t('planner.opening.delete')}
      </Button>
    </>
  );
}

// --- room --------------------------------------------------------------------------------

const ROOM_ICONS: Partial<Record<RoomType, IconName>> = { living: 'sofa', kitchen: 'pot', bedroom: 'bed', kids: 'bed', office: 'desk', bathroom: 'bath', toilet: 'drop', outdoor: 'sun', hall: 'door', garage: 'box', storage: 'box' };

export function roomIcon(type: RoomType): IconName {
  return ROOM_ICONS[type] ?? 'home';
}

function RoomPanel({ room, plan }: { room: PlanRoom; plan: HomePlan }) {
  const t = useT();
  const locale = currentLocale(useLang());
  const [typing, setTyping] = useState<string | null>(null);
  const devices = useDeviceCount([room.id]);
  const floors = sortedFloors(plan);
  const floorOf = floors.find((f) => f.rooms.some((r) => r.id === room.id));
  const suggestion = typing ? suggestRoomType(typing) : null;
  const patch = (p: edit.RoomPatch) => commit(edit.patchRoom(plan, room.id, p));
  const remove = () => {
    if (!devices) return deleteSelection();
    askConfirm({
      title: t('planner.room.deleteTitle', { name: room.name }),
      body: t('planner.room.deleteDevices', { count: devices }),
      cancel: t('common.cancel'),
      actions: [{ label: t('planner.room.delete'), variant: 'danger', onClick: deleteSelection }],
    });
  };
  return (
    <>
      <PanelHeader icon={roomIcon(room.type)} title={room.name} subtitle={room.polygon.length >= 3 ? formatArea(polygonArea(room.polygon), locale) : t('planner.floor.notDrawn')} onDone={() => select(null)} />
      <Group>
        <TextField
          label={t('planner.room.name')}
          value={room.name}
          onType={setTyping}
          onCommit={(name) => {
            const type = suggestRoomType(name);
            // A name that clearly says what the room is sets the type while it is still the default.
            patch(type && room.type === 'other' ? { name, type, kind: type === 'outdoor' ? 'outdoor' : room.kind } : { name });
            setTyping(null);
          }}
        />
        {suggestion && suggestion !== room.type && (
          <div className="pl-suggest">
            <button type="button" className="pl-quick__chip" onPointerDown={(e) => e.preventDefault()} onClick={() => patch({ type: suggestion, kind: suggestion === 'outdoor' ? 'outdoor' : room.kind })}>
              <Icon name={roomIcon(suggestion)} size={15} />
              {roomTypeLabel(suggestion)}
            </button>
          </div>
        )}
        <SelectField<RoomType>
          label={t('planner.room.type')}
          value={room.type}
          options={ROOM_TYPES.map((type) => ({ value: type, label: roomTypeLabel(type) }))}
          onChange={(type) => patch({ type, kind: type === 'outdoor' ? 'outdoor' : room.kind === 'outdoor' && room.type === 'outdoor' ? 'indoor' : room.kind })}
        />
        <Row label={t('planner.room.kind')}>
          <Segmented
            animated={false}
            label={t('planner.room.kind')}
            value={room.kind}
            onChange={(kind) => patch({ kind })}
            options={[
              { value: 'indoor', label: t('planner.room.indoor') },
              { value: 'outdoor', label: t('planner.room.outdoor') },
            ]}
          />
        </Row>
        <SelectField<'auto' | 'dry' | 'wet' | 'utility' | 'outdoor'>
          label={t('planner.room.floorStyle')}
          value={room.floorStyle ?? 'auto'}
          options={[
            { value: 'auto', label: `${t(`planner.room.floorStyles.${floorStyleOf({ type: room.type, kind: room.kind })}` as TKey)} · ${t('planner.room.floorStyles.auto')}` },
            ...(['dry', 'wet', 'utility', 'outdoor'] as const).map((s) => ({ value: s, label: t(`planner.room.floorStyles.${s}` as TKey) })),
          ]}
          onChange={(s) => patch({ floorStyle: s === 'auto' ? null : s })}
        />
        {floors.length > 1 && floorOf && (
          <SelectField
            label={t('planner.room.onFloor')}
            value={floorOf.id}
            options={floors.map((f) => ({ value: f.id, label: f.name }))}
            onChange={(floorId) => {
              commit(edit.moveRoomToFloor(plan, room.id, floorId));
              useEditor.setState({ floorId, selection: { kind: 'room', id: room.id } });
            }}
          />
        )}
      </Group>
      {room.polygon.length < 3 && <p className="pl-panel__note">{t('planner.room.notDrawn')}</p>}
      <div className="pl-panel__actions">
        <Button size="sm" variant="secondary" icon="roomTap" onClick={() => drawPendingRoom(room.id)}>
          {room.polygon.length >= 3 ? t('planner.room.redraw') : t('planner.floor.draw')}
        </Button>
      </div>
      <Button variant="ghost" icon="trash" className="pl-danger-btn" onClick={remove}>
        {t('planner.room.delete')}
      </Button>
    </>
  );
}

// --- floor -------------------------------------------------------------------------------

function RoomList({ floor }: { floor: PlanFloor }) {
  const t = useT();
  const locale = currentLocale(useLang());
  return (
    <Group
      title={t('planner.floor.rooms')}
      action={
        floor.walls.length > 0 && (
          <button
            type="button"
            className="text-btn pl-group__action"
            title={t('planner.floor.findRoomsHelp')}
            onClick={() => say({ tone: 'info', key: 'planner.floor.found', params: { count: findAllRooms() } })}
          >
            <Icon name="sparkle" size={16} />
            {t('planner.floor.findRooms')}
          </button>
        )
      }
    >
      {floor.rooms.length === 0 && <p className="pl-empty">{t('planner.floor.noRooms')}</p>}
      {floor.rooms.map((r) => {
        const drawn = r.polygon.length >= 3;
        return (
          <div key={r.id} className="pl-roomrow">
            <button type="button" className="pl-roomrow__main" onClick={() => select({ kind: 'room', id: r.id })}>
              <span className={`pl-roomrow__icon pl-roomrow__icon--${floorStyleOf(r)}`}>
                <Icon name={roomIcon(r.type)} size={17} />
              </span>
              <span className="pl-roomrow__text">
                <span className="pl-roomrow__name truncate">{r.name}</span>
                <span className={`pl-roomrow__meta${drawn ? '' : ' is-missing'}`}>{drawn ? formatArea(polygonArea(r.polygon), locale) : t('planner.floor.notDrawn')}</span>
              </span>
            </button>
            {!drawn && (
              <Button size="sm" variant="secondary" onClick={() => drawPendingRoom(r.id)}>
                {t('planner.floor.draw')}
              </Button>
            )}
          </div>
        );
      })}
    </Group>
  );
}

function HomeNorth({ plan }: { plan: HomePlan }) {
  const t = useT();
  const base = useRef<HomePlan | null>(null);
  const change = (deg: number) => {
    if (!base.current) base.current = useEditor.getState().history.present;
    preview({ ...useEditor.getState().history.present, northBearing: deg });
  };
  const done = () => {
    if (base.current) finishGesture(base.current);
    base.current = null;
  };
  return (
    <Group title={t('planner.home.title')}>
      <div className="pl-north-row">
        <CompassDial bearing={plan.northBearing} onChange={change} onCommit={done} />
      </div>
      <NumberField label={t('planner.home.north')} value={plan.northBearing} unit="°" digits={0} min={0} max={359} onCommit={(v) => commit({ ...plan, northBearing: Math.round(v) % 360 })} help={t('planner.home.northHelp')} />
    </Group>
  );
}

function FloorPanel({ floor, plan }: { floor: PlanFloor; plan: HomePlan }) {
  const t = useT();
  const locale = currentLocale(useLang());
  const devices = useDeviceCount(floor.rooms.map((r) => r.id));
  const warnings = useMemo(() => floorWarnings(floor), [floor]);
  const names = new Map(floor.rooms.map((r) => [r.id, r.name]));
  const drawnArea = floor.rooms.filter((r) => r.kind === 'indoor' && r.polygon.length >= 3).reduce((sum, r) => sum + polygonArea(r.polygon), 0);
  const removeFloor = () => {
    if (plan.floors.length <= 1) {
      say({ tone: 'warn', key: 'planner.floors.lastFloor' });
      return;
    }
    askConfirm({
      title: t('planner.floors.deleteTitle', { name: floor.name }),
      body: (
        <>
          <p>{t('planner.floors.deleteBody')}</p>
          {devices > 0 && <p>{t('planner.floors.deleteDevices', { count: devices })}</p>}
        </>
      ),
      cancel: t('common.cancel'),
      actions: [{ label: t('planner.floor.delete'), variant: 'danger', onClick: () => deleteFloor(floor.id) }],
    });
  };
  return (
    <>
      <PanelHeader icon="layers" title={floor.name} subtitle={drawnArea > 0 ? t('planner.settings.area', { area: formatArea(drawnArea, locale) }) : t('planner.floor.title')} />
      <Group>
        <TextField label={t('planner.floor.name')} value={floor.name} onCommit={(name) => commit(edit.patchFloor(plan, floor.id, { name }))} />
        <NumberField label={t('planner.floor.elevation')} value={floor.elevation} min={-50} max={500} onCommit={(v) => commit(edit.patchFloor(plan, floor.id, { elevation: v }))} help={t('planner.floor.elevationHelp')} />
        <NumberField label={t('planner.floor.height')} value={floor.height} min={1} max={20} onCommit={(v) => commit(edit.patchFloor(plan, floor.id, { height: v }))} />
      </Group>
      {warnings.length > 0 && (
        <Group title={t('planner.warnings.count', { count: warnings.length })}>
          {warnings.map((w, i) => (
            <p key={i} className="pl-warning-line">
              <Icon name="warning" size={16} />
              {warningText(w, names, t)}
            </p>
          ))}
        </Group>
      )}
      <RoomList floor={floor} />
      <TracingImageSection floor={floor} />
      <HomeNorth plan={plan} />
      {plan.floors.length > 1 && (
        <Button variant="ghost" icon="trash" className="pl-danger-btn" onClick={removeFloor}>
          {t('planner.floor.delete')}
        </Button>
      )}
    </>
  );
}

export function Inspector() {
  const plan = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const selection = useEditor((s) => s.selection);
  const floor = useMemo(() => currentFloor(), [plan, floorId]);
  if (!floor) return null;
  let content: React.ReactNode;
  const wall = selection?.kind === 'wall' ? floor.walls.find((w) => w.id === selection.id) : undefined;
  const opening = selection?.kind === 'opening' ? floor.openings.find((o) => o.id === selection.id) : undefined;
  const openingWall = opening ? floor.walls.find((w) => w.id === opening.wallId) : undefined;
  const room = selection?.kind === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined;
  if (wall) content = <WallPanel wall={wall} floor={floor} />;
  else if (opening && openingWall) content = <OpeningPanel opening={opening} wall={openingWall} />;
  else if (room) content = <RoomPanel room={room} plan={plan} />;
  else content = <FloorPanel floor={floor} plan={plan} />;
  return (
    <div className="pl-panel" key={selection ? `${selection.kind}-${selection.id}` : `floor-${floor.id}`}>
      {content}
    </div>
  );
}

