import type { BackendStatus, HassEntity } from '@thuis/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The store and commands use window timers; the node test environment only has globals.
(globalThis as unknown as { window: typeof globalThis }).window = globalThis;
// With a `window`, the persisted language preference wants localStorage too (Node has none without a file).
const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) },
});

const call = vi.fn();
vi.mock('../state/socket', () => ({
  socket: { call: (...args: unknown[]) => call(...args) },
  newId: () => `cmd-${Math.random().toString(36).slice(2)}`,
}));

const { commandErrorText, runCommand, startOverlayJanitor } = await import('../state/commands');
const { applyStates, getState, setState } = await import('../state/store');
const { useLangStore } = await import('../i18n');

const connected: BackendStatus = { mode: 'live', ha: 'connected', since: new Date().toISOString() };

function light(state: 'on' | 'off', brightness = 128): HassEntity {
  return {
    entity_id: 'light.plafond',
    state,
    attributes: { brightness, supported_color_modes: ['brightness'] },
    last_changed: new Date().toISOString(),
    last_updated: new Date().toISOString(),
  };
}

beforeEach(() => {
  useLangStore.setState({ pref: 'nl' });
  call.mockReset();
  setState({
    socket: 'open',
    hasSnapshot: true,
    status: connected,
    states: { 'light.plafond': light('off') },
    overlays: {},
    confirmed: {},
    toasts: [],
  });
});

describe('runCommand', () => {
  it('does not send or show optimistic state without a Home Assistant connection', async () => {
    setState({ status: { ...connected, ha: 'disconnected' } });
    const res = await runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on' } } });
    expect(res.ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(getState().overlays).toEqual({});
  });

  it('shows the pending value while the command is in flight', async () => {
    let resolve!: (v: unknown) => void;
    call.mockReturnValue(new Promise((r) => (resolve = r)));
    const pending = runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on' } } });
    expect(getState().overlays['light.plafond']?.phase).toBe('sent');
    resolve({ ok: true });
    await pending;
    expect(getState().overlays['light.plafond']?.phase).toBe('acknowledged');
  });

  it('reverts to the real state and reports the error when Home Assistant rejects the command', async () => {
    call.mockResolvedValue({ ok: false, error: { code: 'ha_error', message: 'Apparaat reageert niet' } });
    const res = await runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on' } } });
    expect(res.ok).toBe(false);
    expect(getState().overlays).toEqual({});
    expect(getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: 'Plafond: niet gelukt', detail: 'Apparaat reageert niet' });
  });

  it('explains an error by its code in the language of the app, keeping Home Assistant’s own message', async () => {
    useLangStore.setState({ pref: 'en' });
    call.mockResolvedValue({ ok: false, error: { code: 'unavailable', message: 'Het apparaat is niet bereikbaar' } });
    await runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Ceiling', patches: { 'light.plafond': { state: 'on' } } });
    expect(getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: "Ceiling: didn't work", detail: "The device can't be reached." });
    expect(commandErrorText({ code: 'ha_error', message: 'Entity not found' })).toBe('Entity not found');
    expect(commandErrorText({ code: 'ha_error', message: '' })).toBe("Home Assistant couldn't carry this out.");
    expect(commandErrorText({ code: 'something_new' as never, message: 'From the server' })).toBe('From the server');
  });

  it('confirms once Home Assistant reports the new state', async () => {
    call.mockResolvedValue({ ok: true });
    await runCommand(
      { action: 'light.turn_on', entityIds: ['light.plafond'], data: { brightness_pct: 50 } },
      { label: 'Plafond', patches: { 'light.plafond': { state: 'on', attributes: { brightness: 128 } } } },
    );
    expect(getState().overlays['light.plafond']).toBeDefined();
    applyStates({ 'light.plafond': light('on', 127) }, []); // within tolerance
    expect(getState().overlays['light.plafond']).toBeUndefined();
    expect(getState().confirmed['light.plafond']).toBeTypeOf('number');
  });

  it('keeps a newer pending command when an older one fails', async () => {
    let resolveFirst!: (v: unknown) => void;
    call.mockReturnValueOnce(new Promise((r) => (resolveFirst = r))).mockReturnValueOnce(new Promise(() => {}));
    const first = runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'], data: { brightness_pct: 20 } }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on', attributes: { brightness: 51 } } } });
    void runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'], data: { brightness_pct: 80 } }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on', attributes: { brightness: 204 } } } });
    resolveFirst({ ok: false, error: { code: 'ha_error', message: 'x' } });
    await first;
    expect(getState().overlays['light.plafond']?.patch.attributes?.brightness).toBe(204);
  });
});

describe('overlay janitor', () => {
  it('drops an accepted change that never shows up in Home Assistant and warns', async () => {
    vi.useFakeTimers();
    try {
      call.mockResolvedValue({ ok: true });
      await runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on' } }, confirmWindowMs: 3000 });
      const timer = startOverlayJanitor();
      vi.advanceTimersByTime(4500);
      clearInterval(timer);
      expect(getState().overlays).toEqual({});
      expect(getState().toasts.at(-1)?.title).toBe('Plafond: niet bevestigd');
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears pending changes when the socket drops instead of keeping them for later', async () => {
    vi.useFakeTimers();
    try {
      call.mockReturnValue(new Promise(() => {}));
      void runCommand({ action: 'light.turn_on', entityIds: ['light.plafond'] }, { label: 'Plafond', patches: { 'light.plafond': { state: 'on' } } });
      setState({ socket: 'closed' });
      const timer = startOverlayJanitor();
      vi.advanceTimersByTime(1100);
      clearInterval(timer);
      expect(getState().overlays).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });
});
