/**
 * The editor's top bar: close, the floors (lowest first) with adding a floor
 * on top, warnings, undo/redo and Save.
 */
import { sortedFloors } from '@thuis/shared';
import { useMemo, useState } from 'react';
import { Toggle } from '../../../components/Toggle';
import { Button, IconButton } from '../../../components/ui';
import { currentLocale, useLang, useT } from '../../../i18n';
import { formatLength } from '../model/format';
import { canRedo, canUndo } from '../model/history';
import { floorWarnings, type PlanWarning } from '../model/warnings';
import { nextFloorLevel } from '../model/edit';
import { addFloor, currentFloor, isDirty, redoEdit, saveDraft, select, setFloor, undoEdit, useEditor } from '../store';
import { Popover } from './Popover';
import { Icon } from '../../../components/Icon';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD_KEY = isMac ? '⌘' : 'Ctrl+';

function AddFloor() {
  const t = useT();
  const locale = currentLocale(useLang());
  const plan = useEditor((s) => s.history.present);
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState(true);
  const top = sortedFloors(plan).at(-1);
  const level = nextFloorLevel(plan);
  const full = plan.floors.length >= 12;
  return (
    <span className="pl-floors__add">
      <IconButton icon="plus" label={t('planner.floors.add')} size="sm" onClick={() => setOpen((o) => !o)} disabled={full} aria-expanded={open} />
      <Popover open={open} onClose={() => setOpen(false)} align="center">
        <strong className="pl-popover__title">{t('planner.floors.addAbove')}</strong>
        {top && <p className="pl-popover__text">{t('planner.floors.addAboveHelp', { height: formatLength(level.elevation - top.elevation, locale), name: top.name })}</p>}
        {top && top.walls.length > 0 && (
          <label className="pl-popover__toggle">
            <span>
              {t('planner.floors.copyOutline')}
              <small>{t('planner.floors.copyOutlineHelp', { name: top.name })}</small>
            </span>
            <Toggle checked={copy} onChange={setCopy} label={t('planner.floors.copyOutline')} />
          </label>
        )}
        <div className="pl-popover__actions">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              addFloor(copy && !!top?.walls.length);
              setOpen(false);
            }}
          >
            {t('common.add')}
          </Button>
        </div>
      </Popover>
    </span>
  );
}

function FloorPills() {
  const t = useT();
  const plan = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const floors = sortedFloors(plan);
  return (
    <div className="pl-floors" role="tablist" aria-label={t('planner.floors.label')}>
      <Icon name="layers" size={18} className="pl-floors__icon" />
      {floors.map((f) => (
        <button key={f.id} type="button" role="tab" aria-selected={f.id === floorId} className={`pl-floors__pill${f.id === floorId ? ' is-selected' : ''}`} onClick={() => setFloor(f.id)}>
          {f.name}
        </button>
      ))}
    </div>
  );
}

export function warningText(w: PlanWarning, names: Map<string, string>, t: ReturnType<typeof useT>): string {
  if (w.kind === 'roomsOverlap') return t('planner.warnings.roomsOverlap', { a: names.get(w.ids[0]) ?? w.ids[0], b: names.get(w.ids[1]) ?? w.ids[1] });
  return t(w.kind === 'openingsOverlap' ? 'planner.warnings.openingsOverlap' : 'planner.warnings.openingTooWide');
}

function Warnings() {
  const t = useT();
  const plan = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const [open, setOpen] = useState(false);
  const floor = useMemo(() => currentFloor(), [plan, floorId]);
  const warnings = useMemo(() => (floor ? floorWarnings(floor) : []), [floor]);
  if (!floor || !warnings.length) return null;
  const names = new Map(floor.rooms.map((r) => [r.id, r.name]));
  return (
    <span className="pl-warnings">
      <button type="button" className="pl-warnings__chip" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="warning" size={17} />
        <span>{t('planner.warnings.count', { count: warnings.length })}</span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} align="end">
        <ul className="pl-warnings__list">
          {warnings.map((w, i) => (
            <li key={i}>
              <span>{warningText(w, names, t)}</span>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  select(w.kind === 'roomsOverlap' ? { kind: 'room', id: w.ids[0] } : { kind: 'opening', id: w.kind === 'openingTooWide' ? w.id : w.ids[1] });
                  setOpen(false);
                }}
              >
                {t('planner.warnings.show')}
              </button>
            </li>
          ))}
        </ul>
      </Popover>
    </span>
  );
}

export function TopBar({ onClose, compact }: { onClose: () => void; compact: boolean }) {
  const t = useT();
  const history = useEditor((s) => s.history);
  const dirty = useEditor(isDirty);
  const saving = useEditor((s) => s.saving);
  return (
    <header className="pl-topbar">
      <div className="pl-topbar__start pl-capsule">
        <IconButton icon="close" label={t('planner.close')} onClick={onClose} />
        {!compact && (
          <div className="pl-topbar__title">
            <strong>{t('planner.title')}</strong>
            <span className={`pl-topbar__status${dirty ? ' is-dirty' : ''}`}>{dirty ? t('planner.unsaved') : t('planner.allSaved')}</span>
          </div>
        )}
      </div>
      <div className="pl-topbar__middle pl-capsule">
        <FloorPills />
        <AddFloor />
      </div>
      <div className="pl-topbar__end pl-capsule">
        <Warnings />
        <IconButton icon="undo" label={t('planner.tools.withKey', { name: t('planner.tools.undo'), key: `${MOD_KEY}Z` })} onClick={undoEdit} disabled={!canUndo(history)} />
        <IconButton icon="redo" label={t('planner.tools.withKey', { name: t('planner.tools.redo'), key: `${MOD_KEY}⇧Z` })} onClick={redoEdit} disabled={!canRedo(history)} />
        <Button variant="primary" size="sm" onClick={() => void saveDraft()} disabled={!dirty || saving} pending={saving} title={`${t('common.save')} (${MOD_KEY}S)`}>
          {saving ? t('planner.save.saving') : t('common.save')}
        </Button>
      </div>
    </header>
  );
}
