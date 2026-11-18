import { runCommand } from '../../state/commands';
import type { EntityPatch } from '../../state/store';

const CONFIRM_MS = 6000;

function patchAll(ids: string[], patch: EntityPatch) {
  return Object.fromEntries(ids.map((id) => [id, patch]));
}

export function setLightsOn(ids: string[], on: boolean, label: string) {
  if (!ids.length) return;
  return runCommand(
    on ? { action: 'light.turn_on', entityIds: ids } : { action: 'light.turn_off', entityIds: ids },
    { label, patches: patchAll(ids, { state: on ? 'on' : 'off' }), confirmWindowMs: CONFIRM_MS },
  );
}

export function setBrightness(ids: string[], pct: number, label: string) {
  if (!ids.length) return;
  const value = Math.round(Math.min(100, Math.max(0, pct)));
  if (value === 0) return setLightsOn(ids, false, label);
  return runCommand(
    { action: 'light.turn_on', entityIds: ids, data: { brightness_pct: value } },
    {
      label,
      patches: patchAll(ids, { state: 'on', attributes: { brightness: Math.round((value / 100) * 255) } }),
      confirmWindowMs: CONFIRM_MS,
    },
  );
}

export function setColorTemp(id: string, kelvin: number, label: string) {
  return runCommand(
    { action: 'light.turn_on', entityIds: [id], data: { color_temp_kelvin: Math.round(kelvin) } },
    {
      label,
      patches: { [id]: { state: 'on', attributes: { color_mode: 'color_temp', color_temp_kelvin: Math.round(kelvin) } } },
      confirmWindowMs: CONFIRM_MS,
    },
  );
}

export function setHs(id: string, hs: [number, number], label: string) {
  return runCommand(
    { action: 'light.turn_on', entityIds: [id], data: { hs_color: hs } },
    { label, patches: { [id]: { state: 'on', attributes: { color_mode: 'hs', hs_color: hs } } }, confirmWindowMs: CONFIRM_MS },
  );
}

/** Leading + trailing throttle for slider drags, so the lamp follows the finger without flooding HA. */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0;
  let timer: number | null = null;
  let pending: A | null = null;
  const run = () => {
    last = Date.now();
    timer = null;
    if (pending) {
      const args = pending;
      pending = null;
      fn(...args);
    }
  };
  const throttled = (...args: A) => {
    pending = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) run();
    else if (!timer) timer = window.setTimeout(run, wait);
  };
  throttled.cancel = () => {
    if (timer) window.clearTimeout(timer);
    timer = null;
    pending = null;
  };
  return throttled;
}
