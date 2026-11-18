import { attr, climateCaps, type MappedEntity } from '@thuis/shared';
import { useEffect, useRef, useState } from 'react';
import { runCommand } from '../../state/commands';
import { displayName, useBatteryFor, useCanControl, useEntity } from '../../state/hooks';

const COMMIT_DELAY_MS = 700;
/** Zigbee thermostats can take a while to report back. */
const CONFIRM_MS = 15_000;

/**
 * One thermostat: its state as reported, and the commands. −/+ taps
 * adjust a draft that is sent once the user pauses, so a few quick taps are
 * one command. Shared by the room tile and the full dial, so both behave alike.
 */
export function useThermostat(mapped: MappedEntity) {
  const { entity, pending, confirmedAt, actual } = useEntity(mapped.entityId);
  const battery = useBatteryFor(mapped);
  const canControl = useCanControl();
  const caps = climateCaps(entity);
  const name = displayName(mapped, entity, null);
  const unavailable = !entity || entity.state === 'unavailable';
  const off = entity?.state === 'off';
  const target = attr<number>(entity, 'temperature') ?? null;
  const own = attr<number>(entity, 'current_temperature') ?? null;
  const action = attr<string>(entity, 'hvac_action');
  const heating = action === 'heating' || action === 'preheating';
  const disabled = !canControl || unavailable || !caps.targetTemperature;

  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const commit = (value: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setDraft(null);
    if (value === attr<number>(actual, 'temperature')) return;
    void runCommand(
      { action: 'climate.set_temperature', entityIds: [mapped.entityId], data: { temperature: value } },
      { label: name, patches: { [mapped.entityId]: { attributes: { temperature: value } } }, confirmWindowMs: CONFIRM_MS },
    );
  };

  const nudge = (delta: number) => {
    const base = draft ?? target;
    if (base === null) return;
    const next = Math.min(caps.maxTemp, Math.max(caps.minTemp, Math.round((base + delta) / caps.step) * caps.step));
    setDraft(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit(next), COMMIT_DELAY_MS);
  };

  /** A drag on the dial replaces any pending −/+ taps. */
  const preview = (value: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setDraft(value);
  };

  const setMode = (mode: string) =>
    void runCommand(
      { action: 'climate.set_hvac_mode', entityIds: [mapped.entityId], data: { hvac_mode: mode } },
      { label: name, patches: { [mapped.entityId]: { state: mode } }, confirmWindowMs: CONFIRM_MS },
    );

  const shown = draft ?? target;
  return {
    entity,
    battery,
    caps,
    name,
    unavailable,
    off,
    target,
    own,
    action,
    heating,
    disabled,
    canControl,
    pending: pending || draft !== null,
    confirming: pending,
    confirmedAt,
    draft,
    shown,
    canLower: !disabled && !off && shown !== null && shown > caps.minTemp,
    canRaise: !disabled && !off && shown !== null && shown < caps.maxTemp,
    nudge,
    commit,
    preview,
    cancel: () => setDraft(null),
    setMode,
  };
}
