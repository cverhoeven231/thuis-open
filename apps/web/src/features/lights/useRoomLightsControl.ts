import { brightnessPct, lightCaps, type MappedEntity, type RoomId } from '@thuis/shared';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import { mix, rgbCss } from '../../lib/color';
import { useCanControl, useEntityStates, useRoomSummary } from '../../state/hooks';
import { useApp } from '../../state/store';
import { setBrightness, setLightsOn, throttle } from './actions';

/**
 * All lamps of a room at once: on/off for all, and one brightness for those
 * that are on (or, with none on, for all dimmable ones). Shared by the room
 * tile and the lights list.
 */
export function useRoomLightsControl(room: RoomId, lights: MappedEntity[]) {
  const ids = useMemo(() => lights.map((l) => l.entityId), [lights]);
  const states = useEntityStates(ids);
  const summary = useRoomSummary(room);
  const canControl = useCanControl();
  const t = useT();
  // "Kitchen lights": the toggle's label and the change's label in notifications.
  const label = t('lights.roomLights', { room: summary?.name ?? room });
  const available = ids.filter((id) => states[id] && states[id]!.state !== 'unavailable');
  const on = available.filter((id) => states[id]!.state === 'on');
  const dimmable = available.filter((id) => lightCaps(states[id]).brightness);
  const pending = useApp((s) => ids.some((id) => !!s.overlays[id]));
  const avg = on.length ? Math.round(on.reduce((s, id) => s + brightnessPct(states[id]), 0) / on.length) : 0;
  const glow = summary?.glow ? rgbCss(mix(summary.glow, [255, 247, 236], 0.3)) : undefined;
  const drag = useMemo(
    () =>
      throttle((v: number) => {
        // Dim the lights that are on; if none are on, the slider turns all dimmable lights on.
        const targets = on.filter((id) => dimmable.includes(id));
        void setBrightness(targets.length ? targets : dimmable, v, label);
      }, 450),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on.join(), dimmable.join(), label],
  );

  return {
    label,
    available,
    on,
    dimmable,
    pending,
    avg,
    glow,
    canControl,
    toggle: (next: boolean) => void setLightsOn(next ? available : on, next, label),
    dim: (v: number) => drag(v),
    commitBrightness: (v: number) => {
      drag.cancel();
      const targets = on.filter((id) => dimmable.includes(id));
      void setBrightness(targets.length ? targets : dimmable, v, label);
    },
  };
}
