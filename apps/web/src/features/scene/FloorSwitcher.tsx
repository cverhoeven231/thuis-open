import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { useActiveFloor, useFloors } from '../../state/hooks';
import { useUi } from '../../state/ui';

/**
 * Which floor the 3D view shows: a compact pill next to 3D/2D, only for homes
 * with more than one floor. A native select, so the picker is the system's
 * own (a popover on iPad, a wheel on phones) and works with every input.
 * Floors are listed top floor first, like the buttons in a lift.
 */
export function FloorSwitcher() {
  const t = useT();
  const floors = useFloors();
  const active = useActiveFloor();
  const setFloor = useUi((s) => s.setFloor);
  if (floors.length < 2 || !active) return null;
  return (
    <label className="floor-switch">
      <span className="sr-only">{t('scene.floor.label')}</span>
      <Icon name="plan" size={16} className="floor-switch__icon" aria-hidden="true" />
      <select className="floor-switch__select" value={active.id} onChange={(e) => setFloor(e.target.value)}>
        {[...floors].reverse().map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} className="floor-switch__chevron" aria-hidden="true" />
    </label>
  );
}
