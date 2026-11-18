import { brightnessPct, lightCaps, type MappedEntity, type RoomId } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState, type CSSProperties } from 'react';
import { Icon } from '../../components/Icon';
import { PillSlider } from '../../components/PillSlider';
import { Toggle } from '../../components/Toggle';
import { SyncMark } from '../../components/ui';
import { useT, type TKey } from '../../i18n';
import { COLOR_PRESETS, hsToRgb, kelvinToRgb, lightRgb, mix, rgbCss } from '../../lib/color';
import { displayName, useCanControl, useEntity } from '../../state/hooks';
import { setBrightness, setColorTemp, setHs, setLightsOn, throttle } from './actions';
import { SPRING } from '../../lib/motion';

/** The colour presets' names (lib/color names them in Dutch or English) → their text. */
const PRESET_NAME: Record<string, TKey> = {
  amber: 'lights.colors.amber',
  koraal: 'lights.colors.coral',
  coral: 'lights.colors.coral',
  roze: 'lights.colors.pink',
  pink: 'lights.colors.pink',
  lavendel: 'lights.colors.lavender',
  lavender: 'lights.colors.lavender',
  blauw: 'lights.colors.blue',
  blue: 'lights.colors.blue',
  turquoise: 'lights.colors.turquoise',
  groen: 'lights.colors.green',
  green: 'lights.colors.green',
  citroen: 'lights.colors.lemon',
  lemon: 'lights.colors.lemon',
};

export function LightRow({ mapped, room }: { mapped: MappedEntity; room?: RoomId | null }) {
  const t = useT();
  const { entity, pending, confirmedAt } = useEntity(mapped.entityId);
  const canControl = useCanControl();
  const [open, setOpen] = useState(false);
  const caps = lightCaps(entity);
  const name = displayName(mapped, entity, room);
  const unavailable = !entity || entity.state === 'unavailable';
  const on = entity?.state === 'on';
  const pct = brightnessPct(entity);
  const color = rgbCss(lightRgb(entity));
  // The slider fill is a softened lamp colour so labels stay readable and the panel stays calm.
  const fill = rgbCss(mix(lightRgb(entity), [255, 247, 236], 0.42));
  const disabled = !canControl || unavailable;
  const hasColorControls = caps.colorTemp || caps.color;

  const dragBrightness = useMemo(
    () => throttle((v: number) => void setBrightness([mapped.entityId], v, name), 400),
    [mapped.entityId, name],
  );

  return (
    <div className={`light-row${on ? ' is-on' : ''}${unavailable ? ' is-unavailable' : ''}`} style={{ '--lamp': color } as CSSProperties}>
      <div className="light-row__main">
        <span className="light-row__swatch" aria-hidden="true">
          <Icon name="bulb" size={20} />
        </span>
        <div className="light-row__text">
          <span className="light-row__name">
            {name}
            <SyncMark pending={pending} confirmedAt={confirmedAt} />
          </span>
          <span className="light-row__state">
            {unavailable ? t('lights.unavailable') : on ? (caps.brightness ? `${pct}%` : t('common.on')) : t('common.off')}
          </span>
        </div>
        {hasColorControls && !unavailable && (
          <button
            type="button"
            className={`light-row__more${open ? ' is-open' : ''}`}
            aria-expanded={open}
            aria-label={t('lights.colorOf', { name })}
            onClick={() => setOpen((o) => !o)}
          >
            <span className="light-row__dot" style={{ background: color }} />
            <Icon name="chevronDown" size={16} />
          </button>
        )}
        <Toggle
          checked={on}
          tone="light"
          label={t(on ? 'lights.turnOff' : 'lights.turnOn', { name })}
          pending={pending}
          disabled={disabled}
          onChange={(next) => void setLightsOn([mapped.entityId], next, name)}
        />
      </div>
      {caps.brightness && !unavailable && (
        <PillSlider
          label={t('lights.brightness')}
          value={on ? pct : 0}
          min={0}
          max={100}
          valueText={on ? `${pct}%` : t('common.off')}
          fill={fill}
          icon={<Icon name="sun" size={18} />}
          disabled={disabled}
          pending={pending}
          onChange={(v) => dragBrightness(v)}
          onCommit={(v) => {
            dragBrightness.cancel();
            void setBrightness([mapped.entityId], v, name);
          }}
        />
      )}
      <AnimatePresence initial={false}>
        {open && hasColorControls && (
          <motion.div
            className="light-row__colors"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING}
          >
            <LightColorControls entityId={mapped.entityId} name={name} disabled={disabled} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LightColorControls({ entityId, name, disabled }: { entityId: string; name: string; disabled: boolean }) {
  const t = useT();
  const { entity, pending } = useEntity(entityId);
  const caps = lightCaps(entity);
  const kelvin = Number(entity?.attributes.color_temp_kelvin ?? 2700);
  const mode = String(entity?.attributes.color_mode ?? '');
  const hs = entity?.attributes.hs_color as [number, number] | undefined;
  const minK = caps.minKelvin;
  const maxK = caps.maxKelvin;
  const gradient = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1]
    .map((f) => rgbCss(kelvinToRgb(minK + (maxK - minK) * f)))
    .join(', ')})`;
  const dragTemp = useMemo(() => throttle((v: number) => void setColorTemp(entityId, v, name), 450), [entityId, name]);

  return (
    <div className="light-colors">
      {caps.colorTemp && (
        <PillSlider
          label={t('lights.colorTemperature')}
          variant="thumb"
          value={mode === 'color_temp' ? kelvin : (minK + maxK) / 2}
          min={minK}
          max={maxK}
          step={50}
          valueText={mode === 'color_temp' ? `${Math.round(kelvin / 50) * 50} K` : t('lights.color')}
          track={gradient}
          disabled={disabled}
          pending={pending}
          onChange={(v) => dragTemp(v)}
          onCommit={(v) => {
            dragTemp.cancel();
            void setColorTemp(entityId, v, name);
          }}
        />
      )}
      {caps.color && (
        <div className="swatches" role="group" aria-label={t('lights.color')}>
          {COLOR_PRESETS.map((p) => {
            const selected = mode !== 'color_temp' && hs !== undefined && Math.abs(hs[0] - p.hs[0]) < 8 && Math.abs(hs[1] - p.hs[1]) < 12;
            return (
              <button
                key={p.name}
                type="button"
                className={`swatch${selected ? ' is-selected' : ''}`}
                style={{ background: rgbCss(hsToRgb(p.hs[0], p.hs[1])) }}
                aria-label={PRESET_NAME[p.name.toLowerCase()] ? t(PRESET_NAME[p.name.toLowerCase()]!) : p.name}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => void setHs(entityId, p.hs, name)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
