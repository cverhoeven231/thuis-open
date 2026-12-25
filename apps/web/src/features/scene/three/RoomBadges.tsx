import { Html } from '@react-three/drei';
import { labelAnchor, polygonArea, type RoomId } from '@thuis/shared';
import { useMemo } from 'react';
import { Icon } from '../../../components/Icon';
import { useT, type TFunction } from '../../../i18n';
import { formatPercent, formatTemp } from '../../../lib/format';
import { useRoomSummaries, type RoomSummary } from '../../../state/hooks';
import { useUi, type Section } from '../../../state/ui';
import { roomAriaLabel } from '../../overview/rooms';
import { useCleanableRooms } from '../../vacuum/model';
import { pickVacuumRoom } from './pickVacuumRoom';
import { useSceneInfo } from './sceneInfo';

/** What a badge shows depends on the section, so the model explains the panel next to it. */
function badgeContent(room: RoomSummary, section: Section, t: TFunction) {
  switch (section) {
    case 'lights':
      return room.lights.length
        ? {
            value: room.lightsOn ? `${Math.round(room.brightness * 100)}%` : t('common.off'),
            icon: 'bulb' as const,
            tone: room.lightsOn ? 'light' : 'muted',
          }
        : null;
    case 'music':
      return room.players.length
        ? { value: room.playing ? t('scene.badge.playing') : t('scene.badge.quiet'), icon: 'music' as const, tone: room.playing ? 'music' : 'muted' }
        : null;
    case 'climate':
      return room.temperature || room.thermostat
        ? {
            value: room.temperature ? formatTemp(room.temperature.value) : '–',
            sub: room.heating ? t('scene.badge.heating') : room.humidity ? formatPercent(room.humidity.value) : undefined,
            icon: room.heating ? ('flame' as const) : undefined,
            tone: room.heating ? 'heat' : 'plain',
          }
        : null;
    case 'vacuum':
    case 'energy':
    case 'insights':
    case 'settings':
    case 'agenda':
      return null;
    default:
      return room.temperature
        ? { value: formatTemp(room.temperature.value), icon: room.heating ? ('flame' as const) : undefined, tone: room.heating ? 'heat' : 'plain' }
        : null;
  }
}

/** In Stofzuiger: which rooms are picked for cleaning. */
function vacuumBadge(room: RoomId, cleanable: RoomId[], picked: RoomId[] | null, t: TFunction) {
  if (!cleanable.includes(room) || !picked) return null;
  return picked.includes(room) ? { value: t('scene.badge.picked'), icon: 'check' as const, tone: 'sage' } : null;
}

/** Rooms smaller than this (m²) only show a name badge when they have something to say or are selected. */
const SMALL_ROOM = 5;

/**
 * A name badge per room of the shown floor, with what matters in the current
 * section. Badges of the other floors stay mounted but hidden, so switching
 * floors never unmounts drei Html roots mid-render (that races in React 19).
 */
export function RoomBadges() {
  const t = useT();
  const { plan, active } = useSceneInfo();
  const rooms = useRoomSummaries();
  const section = useUi((s) => s.section);
  const selected = useUi((s) => s.selectedRoom);
  const selectRoom = useUi((s) => s.selectRoom);
  const picked = useUi((s) => (s.vacuumTarget === 'rooms' ? s.vacuumRooms : null));
  const cleanable = useCleanableRooms();
  const placed = useMemo(
    () =>
      plan.floors.flatMap((floor) =>
        floor.rooms
          .filter((r) => r.polygon.length >= 3)
          .map((r) => ({ room: r, floor, anchor: labelAnchor(r.polygon), area: polygonArea(r.polygon) })),
      ),
    [plan],
  );

  return (
    <>
      {placed.map(({ room: planRoom, floor, anchor, area }) => {
        const room = rooms.find((r) => r.id === planRoom.id);
        if (!room) return null;
        const content = section === 'vacuum' ? vacuumBadge(planRoom.id, cleanable, picked, t) : badgeContent(room, section, t);
        const isSelected = selected === planRoom.id;
        const quiet = !content && !isSelected;
        // Small rooms without data only get a name when selected, to keep the model calm.
        const hidden =
          floor.id !== active.id || (quiet && (area < SMALL_ROOM || planRoom.kind === 'outdoor') && room.entityCount === 0);
        const [x, y] = anchor;
        // Html badges stay mounted (hidden via CSS): unmounting drei Html roots mid-render races in React 19.
        return (
          <Html key={planRoom.id} position={[x, floor.elevation + 0.08, -y]} center zIndexRange={[30, 10]} className="badge-anchor">
            <button
              type="button"
              hidden={hidden}
              tabIndex={hidden ? -1 : undefined}
              className={`room-badge${isSelected ? ' is-selected' : ''}${selected && !isSelected ? ' is-dimmed' : ''}${quiet ? ' is-quiet' : ''} tone-${content?.tone ?? 'plain'}`}
              onClick={(e) => {
                e.stopPropagation();
                if (pickVacuumRoom(planRoom.id)) return;
                selectRoom(isSelected ? null : planRoom.id);
              }}
              aria-label={roomAriaLabel(room)}
              aria-pressed={isSelected}
            >
              <span className="room-badge__name">{planRoom.name}</span>
              {content && (
                <span className="room-badge__value tabular">
                  {content.icon && <Icon name={content.icon} size={13} />}
                  {content.value}
                  {'sub' in content && content.sub && <small>{content.sub}</small>}
                </span>
              )}
            </button>
          </Html>
        );
      })}
    </>
  );
}
