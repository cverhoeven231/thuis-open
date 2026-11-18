import type { MappedEntity, RoomId } from '@thuis/shared';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { PillSlider } from '../../components/PillSlider';
import { Toggle } from '../../components/Toggle';
import { IconButton, SyncMark } from '../../components/ui';
import { useReducedMotionPref } from '../../lib/environment';
import { useT } from '../../i18n';
import { formatTemp } from '../../lib/format';
import { EXIT, SPRING } from '../../lib/motion';
import { ThermostatControl } from '../climate/ThermostatControl';
import { useThermostat } from '../climate/useThermostat';
import { LightRow } from '../lights/LightRow';
import { useRoomLightsControl } from '../lights/useRoomLightsControl';

/** compact: a tile beside the other; open: grown to the full control; slim: a bar while another is open. */
type Variant = 'compact' | 'open' | 'slim';

/** Large rounded surfaces need their radius in style, so Motion keeps it round while the size animates. */
const RADIUS = 18;

/**
 * The room's heating and lights side by side as compact tiles with the main
 * controls right there. Tapping a tile's title grows that tile into the full
 * control (the dial with mode and readings, or every lamp), while the other
 * shrinks into a slim bar below it that keeps its quick control. All one
 * layout animation: the tiles morph in place, nothing jumps.
 */
export function RoomControls({ room, thermostats, lights }: { room: RoomId; thermostats: MappedEntity[]; lights: MappedEntity[] }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const reduced = useReducedMotionPref();
  const transition: Transition = reduced ? { duration: 0 } : SPRING;
  if (!thermostats.length && !lights.length) return null;

  const variant = (key: string): Variant => (open === null ? 'compact' : open === key ? 'open' : 'slim');
  const toggle = (key: string) => setOpen((cur) => (cur === key ? null : key));

  return (
    <motion.section layout transition={transition} className={`room-controls${open ? ' is-open' : ''}`} aria-label={t('room.controls')}>
      {thermostats.map((m) => (
        <ClimateTile key={m.entityId} mapped={m} variant={variant(m.entityId)} transition={transition} onToggle={() => toggle(m.entityId)} />
      ))}
      {lights.length > 0 && (
        <LightsTile room={room} lights={lights} variant={variant('lights')} transition={transition} onToggle={() => toggle('lights')} />
      )}
    </motion.section>
  );
}

/** The card that morphs: one element per tile across all three variants. */
function Tile({
  id,
  variant,
  transition,
  className,
  style,
  title,
  onToggle,
  children,
}: {
  id: string;
  variant: Variant;
  transition: Transition;
  className: string;
  style?: CSSProperties;
  title: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  const open = variant === 'open';
  return (
    <motion.div
      layout
      layoutId={id}
      transition={transition}
      className={`room-tile room-tile--${variant} ${className}`}
      style={{ ...style, borderRadius: RADIUS }}
    >
      <motion.button
        layout="position"
        transition={transition}
        type="button"
        className={`room-tile__expand${open ? ' is-open' : ''}`}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>{title}</span>
        <Icon name="chevronDown" size={16} />
      </motion.button>
      {/* The content swaps per variant: the new one fades in once the card has room for it. */}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={variant}
          layout="position"
          transition={transition}
          className={`room-tile__body room-tile__body--${variant}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2, delay: 0.1 } }}
          exit={{ opacity: 0, transition: EXIT }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}

function ClimateTile({
  mapped,
  variant,
  transition,
  onToggle,
}: {
  mapped: MappedEntity;
  variant: Variant;
  transition: Transition;
  onToggle: () => void;
}) {
  const t = useT();
  const th = useThermostat(mapped);
  // "Off" is already the big value when off; the line below then only adds the reading.
  const status = th.unavailable
    ? t('climate.status.unavailable')
    : th.off
      ? null
      : th.heating
        ? t('climate.status.heating')
        : th.action === 'idle'
          ? t('climate.status.atTemperature')
          : null;
  const value = (
    <div className="room-tile__value tabular" aria-live="polite">
      {th.off ? t('common.off') : th.shown !== null ? formatTemp(th.shown) : '–'}
      <SyncMark pending={th.pending} confirmedAt={th.confirmedAt} />
    </div>
  );
  const statusLine = (
    <span className="room-tile__status">
      {th.heating && <Icon name="flame" size={13} />}
      {[status, typeof th.own === 'number' ? t('climate.measured', { temp: formatTemp(th.own) }) : null].filter(Boolean).join(' · ') || ' '}
    </span>
  );
  const steppers = (
    <div className="room-tile__steppers">
      <IconButton
        icon="minus"
        label={t('climate.colderOf', { name: th.name })}
        variant="filled"
        size="sm"
        disabled={!th.canLower}
        onClick={() => th.nudge(-th.caps.step)}
      />
      <IconButton
        icon="plus"
        label={t('climate.warmerOf', { name: th.name })}
        variant="filled"
        size="sm"
        disabled={!th.canRaise}
        onClick={() => th.nudge(th.caps.step)}
      />
    </div>
  );

  return (
    <Tile
      id={`tile-${mapped.entityId}`}
      variant={variant}
      transition={transition}
      className={`room-tile--climate${th.heating ? ' is-heating' : ''}${th.off || th.unavailable ? ' is-off' : ''}`}
      title={t('climate.heating')}
      onToggle={onToggle}
    >
      {variant === 'open' ? (
        <ThermostatControl mapped={mapped} embedded />
      ) : variant === 'slim' ? (
        <div className="room-tile__slim">
          {value}
          {statusLine}
          {steppers}
        </div>
      ) : (
        <>
          {value}
          {statusLine}
          {steppers}
        </>
      )}
    </Tile>
  );
}

function LightsTile({
  room,
  lights,
  variant,
  transition,
  onToggle,
}: {
  room: RoomId;
  lights: MappedEntity[];
  variant: Variant;
  transition: Transition;
  onToggle: () => void;
}) {
  const t = useT();
  const c = useRoomLightsControl(room, lights);
  const count = c.available.length;
  const toggle = (
    <Toggle
      checked={c.on.length > 0}
      tone="light"
      label={t(c.on.length ? 'lights.turnOff' : 'lights.turnOn', { name: c.label })}
      disabled={!c.canControl || !count}
      pending={c.pending}
      onChange={c.toggle}
    />
  );
  const value = <div className="room-tile__value tabular">{c.on.length ? (c.dimmable.length ? `${c.avg}%` : t('common.on')) : t('common.off')}</div>;
  const statusLine = (
    <span className="room-tile__status">
      {count === 0
        ? t('lights.unavailable')
        : lights.length === 1
          ? c.on.length
            ? t('common.on')
            : t('common.off')
          : c.on.length
            ? t('lights.onOf', { on: c.on.length, total: count })
            : t('lights.allOff')}
    </span>
  );
  const slider = c.dimmable.length > 0 && (
    <PillSlider
      label={t('lights.brightness')}
      value={c.avg}
      valueText={c.on.length ? `${c.avg}%` : t('common.off')}
      fill={c.glow}
      icon={<Icon name="sun" size={16} />}
      disabled={!c.canControl}
      onChange={c.dim}
      onCommit={c.commitBrightness}
    />
  );

  return (
    <Tile
      id={`tile-lights-${room}`}
      variant={variant}
      transition={transition}
      className={`room-tile--lights${c.on.length ? ' is-on' : ''}`}
      style={{ '--lamp': c.glow } as CSSProperties}
      title={lights.length === 1 ? t('lights.tileOne') : t('lights.tileMany')}
      onToggle={onToggle}
    >
      {variant === 'slim' ? (
        <div className="room-tile__slim">
          {value}
          {statusLine}
          {toggle}
        </div>
      ) : (
        <>
          <div className="room-tile__row">
            {value}
            {toggle}
          </div>
          {statusLine}
          {slider}
          {variant === 'open' && (
            <div className="light-list light-list--embedded">
              {lights.map((l) => (
                <LightRow key={l.entityId} mapped={l} room={room} />
              ))}
            </div>
          )}
        </>
      )}
    </Tile>
  );
}
