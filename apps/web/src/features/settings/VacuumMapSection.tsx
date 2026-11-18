import { mapToPlan, type PlanFloor, type VacuumMapCalibration, type VacuumMapStatus } from '@thuis/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, Notice, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { formatPercent, formatSince } from '../../lib/format';
import { useMode, usePlan } from '../../state/hooks';
import { toast, useApp } from '../../state/store';
import { robotFloor } from '../scene/model/floors';
import { flatWallPieces, paddedBounds, projector } from '../scene/planGeometry';
import { api } from './api';

type Draft = Pick<VacuumMapCalibration, 'image' | 'pxPerMetre' | 'rotation' | 'scale' | 'offset'>;

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Where the robot's own map lies on the plan. Thuis finds it by itself; here
 * you can check it (the robot's map over the plan) and nudge it: drag or use
 * the arrows to move, turn by quarter turns or degrees, and resize a little.
 */
export function VacuumMapSection() {
  const t = useT();
  const mode = useMode();
  const plan = usePlan();
  const vacuumRooms = useApp((s) => s.mapping.vacuumRooms);
  const hasMap = useApp((s) => s.mapping.entities.some((e) => e.role === 'map'));
  const [status, setStatus] = useState<VacuumMapStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api
      .vacuumMap()
      .then((s) => {
        setStatus(s);
        const c = s.calibration ?? s.suggestion;
        setDraft(c ? { image: c.image, pxPerMetre: c.pxPerMetre, rotation: c.rotation, scale: c.scale, offset: c.offset } : null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (mode === 'live' && hasMap) load();
  }, [load, mode, hasMap]);

  if (mode === 'demo') {
    return (
      <Section anchor="stofzuiger-kaart">
        <p className="section__description">{t('scene.vacuumMap.demo')}</p>
      </Section>
    );
  }
  if (!hasMap) {
    return (
      <Section anchor="stofzuiger-kaart">
        <p className="section__description">{t('scene.vacuumMap.noMap')}</p>
      </Section>
    );
  }

  const calibration = status?.calibration ?? null;
  // The floor the robot cleans: as calibrated, else the floor of the rooms it cleans, else the main floor.
  const floor = robotFloor(plan, { calibrationFloorId: calibration?.floorId ?? status?.suggestion?.floorId, vacuumRooms });
  const changed =
    !!draft &&
    (!calibration ||
      draft.rotation !== calibration.rotation ||
      draft.scale !== calibration.scale ||
      draft.offset[0] !== calibration.offset[0] ||
      draft.offset[1] !== calibration.offset[1]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await api.saveVacuumMap({ ...draft, auto: false, updatedAt: '' });
      setStatus(next);
      toast('success', t('scene.vacuumMap.saved'));
    } catch (e) {
      toast('error', t('scene.vacuumMap.saveFailed'), (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const automatic = async () => {
    setSaving(true);
    try {
      const next = await api.resetVacuumMap();
      setStatus(next);
      const c = next.calibration ?? next.suggestion;
      if (c) setDraft({ image: c.image, pxPerMetre: c.pxPerMetre, rotation: c.rotation, scale: c.scale, offset: c.offset });
      toast('success', t('scene.vacuumMap.automaticDone'));
    } catch (e) {
      toast('error', t('scene.vacuumMap.failed'), (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section anchor="stofzuiger-kaart">
      {error && (
        <Notice tone="warn" title={t('scene.vacuumMap.loadFailed')}>
          {error}
        </Notice>
      )}
      {status?.problem && <Notice tone="warn" title={status.problem} />}
      {status && (
        <p className="section__description">
          {calibration
            ? calibration.auto
              ? status.suggestion
                ? t('scene.vacuumMap.autoFit', { percent: formatPercent(status.suggestion.fit * 100) })
                : t('scene.vacuumMap.auto')
              : t('scene.vacuumMap.manual', { since: formatSince(calibration.updatedAt) })
            : t('scene.vacuumMap.notYet')}{' '}
          {t('scene.vacuumMap.help')}
          {plan.floors.length > 1 && floor && <> {t('scene.vacuumMap.floor', { floor: floor.name })}</>}
        </p>
      )}
      {status?.image && draft ? (
        <>
          {floor && <MapOverlay status={status} draft={draft} floor={floor} onChange={setDraft} />}
          <MapControls draft={draft} onChange={setDraft} />
          <div className="vac-align__actions">
            <Button variant="primary" onClick={() => void save()} disabled={!changed} pending={saving}>
              {t('common.save')}
            </Button>
            {calibration && !calibration.auto && (
              <Button variant="ghost" onClick={() => void automatic()} disabled={saving}>
                {t('scene.vacuumMap.automatic')}
              </Button>
            )}
            {changed && calibration && (
              <Button variant="ghost" onClick={() => setDraft({ ...calibration })}>
                {t('scene.vacuumMap.restore')}
              </Button>
            )}
          </div>
        </>
      ) : (
        !error && <p className="section__description">{t('scene.vacuumMap.loading')}</p>
      )}
    </Section>
  );
}

/** The robot's map (an image from Home Assistant) laid over the floor it cleans, with its walls on top. */
function MapOverlay({ status, draft, floor, onChange }: { status: VacuumMapStatus; draft: Draft; floor: PlanFloor; onChange: (d: Draft) => void }) {
  const t = useT();
  const bounds = useMemo(() => paddedBounds(floor), [floor]);
  const p = useMemo(() => projector(bounds, 'upright'), [bounds]);
  const pieces = useMemo(() => flatWallPieces(floor), [floor]);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; offset: [number, number] } | null>(null);
  const [minX, , , maxY] = bounds;
  const image = status.image!;
  const k = draft.scale / draft.pxPerMetre;
  const a = (draft.rotation * Math.PI) / 180;
  // Map pixels → plan metres → the plan drawing (x right, y down).
  const matrix = [k * Math.cos(a), -k * Math.sin(a), k * Math.sin(a), k * Math.cos(a), draft.offset[0] - minX, maxY - draft.offset[1]];
  const robot = status.robot ? mapToPlan({ ...draft, auto: false, updatedAt: '' }, [status.robot.x, status.robot.y]) : null;
  const pad = 0.5;

  const toMetres = (dx: number, dy: number) => {
    const ctm = svg.current?.getScreenCTM();
    return ctm ? [dx / ctm.a, dy / ctm.d] : [0, 0];
  };
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, offset: draft.offset };
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const [mx, my] = toMetres(e.clientX - d.x, e.clientY - d.y);
    onChange({ ...draft, offset: [round(d.offset[0] + mx!), round(d.offset[1] - my!)] });
  };
  const onUp = () => {
    drag.current = null;
  };

  return (
    <div className="vac-align">
      <svg
        ref={svg}
        className="vac-align__svg"
        viewBox={`${-pad} ${-pad} ${p.width + pad * 2} ${p.height + pad * 2}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label={t('scene.vacuumMap.overlay')}
      >
        {floor.rooms
          .filter((room) => room.polygon.length >= 3)
          .map((room) => (
            <polygon key={room.id} points={p.points(room.polygon)} className="vac-align__room" />
          ))}
        <image href={image.url.replace(/^\//, '')} width={image.width} height={image.height} transform={`matrix(${matrix.join(' ')})`} className="vac-align__map" preserveAspectRatio="none" />
        {pieces.map((piece, i) => (
          <polygon key={i} points={p.points(piece.points)} className="vac-align__wall" />
        ))}
        {robot && (
          <circle cx={robot[0] - minX} cy={maxY - robot[1]} r={0.22} className="vac-align__robot" />
        )}
      </svg>
      <p className="footnote">
        <Icon name="info" size={15} />
        <span>{t('scene.vacuumMap.legend')}</span>
      </p>
    </div>
  );
}

function MapControls({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const t = useT();
  const move = (dx: number, dy: number) => onChange({ ...draft, offset: [round(draft.offset[0] + dx), round(draft.offset[1] + dy)] });
  const turn = (deg: number) => onChange({ ...draft, rotation: round((((draft.rotation + deg) % 360) + 360) % 360, 2) });
  const grow = (f: number) => onChange({ ...draft, scale: round(Math.min(1.3, Math.max(0.7, draft.scale * f)), 4) });
  const step = 0.05;
  return (
    <div className="vac-align__controls">
      <div className="vac-align__group" role="group" aria-label={t('scene.vacuumMap.move')}>
        <span className="vac-align__label">{t('scene.vacuumMap.move')}</span>
        <div className="vac-align__pad">
          <IconButton icon="chevronLeft" label={t('scene.vacuumMap.left')} variant="filled" size="sm" onClick={() => move(-step, 0)} />
          <div className="vac-align__pad-col">
            <IconButton icon="chevronDown" label={t('scene.vacuumMap.up')} variant="filled" size="sm" className="is-up" onClick={() => move(0, step)} />
            <IconButton icon="chevronDown" label={t('scene.vacuumMap.down')} variant="filled" size="sm" onClick={() => move(0, -step)} />
          </div>
          <IconButton icon="chevronRight" label={t('scene.vacuumMap.right')} variant="filled" size="sm" onClick={() => move(step, 0)} />
        </div>
      </div>
      <div className="vac-align__group" role="group" aria-label={t('scene.vacuumMap.turn')}>
        <span className="vac-align__label">{t('scene.vacuumMap.turnValue', { degrees: Math.round(draft.rotation * 10) / 10 })}</span>
        <div className="vac-align__row">
          <Button size="sm" onClick={() => turn(90)}>
            {t('scene.vacuumMap.quarter')}
          </Button>
          <IconButton icon="minus" label={t('scene.vacuumMap.degreeBack')} variant="filled" size="sm" onClick={() => turn(-1)} />
          <IconButton icon="plus" label={t('scene.vacuumMap.degreeOn')} variant="filled" size="sm" onClick={() => turn(1)} />
        </div>
      </div>
      <div className="vac-align__group" role="group" aria-label={t('scene.vacuumMap.size')}>
        <span className="vac-align__label">{t('scene.vacuumMap.sizeValue', { percent: Math.round(draft.scale * 100) })}</span>
        <div className="vac-align__row">
          <IconButton icon="minus" label={t('scene.vacuumMap.smaller')} variant="filled" size="sm" onClick={() => grow(1 / 1.01)} />
          <IconButton icon="plus" label={t('scene.vacuumMap.larger')} variant="filled" size="sm" onClick={() => grow(1.01)} />
        </div>
      </div>
    </div>
  );
}
