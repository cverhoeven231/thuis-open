import type { Command, CommandError, CommandErrorCode } from '@thuis/shared';
import { t, type TKey } from '../i18n';
import { newId, socket } from './socket';
import { getState, reconcileOverlays, selectCanControl, setState, toast, type EntityPatch, type Overlay } from './store';

export interface CommandOptions {
  /** Optimistic changes per entity, shown as pending until Home Assistant reports them. */
  patches?: Record<string, EntityPatch>;
  /** Human label for messages, e.g. "Bedroom thermostat". */
  label: string;
  /** How long to wait for the state to reflect the change after HA accepted it. */
  confirmWindowMs?: number;
  /** Don't toast on failure (caller handles it). */
  quiet?: boolean;
}

export type CommandOutcome = { ok: true } | { ok: false; error: CommandError };

const ERROR_KEYS: Record<CommandErrorCode, TKey> = {
  not_connected: 'errors.command.not_connected',
  unknown_entity: 'errors.command.unknown_entity',
  not_allowed: 'errors.command.not_allowed',
  unsupported: 'errors.command.unsupported',
  invalid_params: 'errors.command.invalid_params',
  unavailable: 'errors.command.unavailable',
  ha_error: 'errors.command.ha_error',
  timeout: 'errors.command.timeout',
  rate_limited: 'errors.command.rate_limited',
  bad_request: 'errors.command.bad_request',
};

/**
 * A command error in the current language, by its code. Home Assistant's own
 * errors (`ha_error`) keep the message it gave, which says what went wrong;
 * codes this app doesn't know fall back to the server's message.
 */
export function commandErrorText(error: Pick<CommandError, 'code' | 'message'>): string {
  if (error.code === 'ha_error' && error.message) return error.message;
  const key = ERROR_KEYS[error.code] as TKey | undefined;
  return key ? t(key) : error.message || t('errors.command.ha_error');
}

export async function runCommand(command: Command, options: CommandOptions): Promise<CommandOutcome> {
  if (!selectCanControl(getState())) {
    const error: CommandError = { code: 'not_connected', message: t('errors.command.not_connected') };
    if (!options.quiet) toast('warning', t('app.command.notChanged', { label: options.label }), error.message);
    return { ok: false, error };
  }

  const id = newId();
  const patches = options.patches ?? {};
  const now = Date.now();
  if (Object.keys(patches).length) {
    setState((s) => {
      const overlays = { ...s.overlays };
      for (const [entityId, patch] of Object.entries(patches)) {
        overlays[entityId] = {
          commandId: id,
          patch,
          phase: 'sent',
          createdAt: now,
          confirmWindowMs: options.confirmWindowMs ?? 8000,
          label: options.label,
        } satisfies Overlay;
      }
      return { overlays };
    });
  }

  const result = await socket.call({ type: 'command', id, command });

  if (!result.ok) {
    dropOverlays(id);
    if (!options.quiet) {
      toast('error', t('app.command.failed', { label: options.label }), commandErrorText(result.error));
    }
    return { ok: false, error: result.error };
  }

  setState((s) => {
    const overlays = { ...s.overlays };
    for (const [entityId, o] of Object.entries(overlays)) {
      if (o.commandId === id) overlays[entityId] = { ...o, phase: 'acknowledged', ackAt: Date.now() };
    }
    return { overlays };
  });
  reconcileOverlays(Object.keys(patches));
  return { ok: true };
}

function dropOverlays(commandId: string) {
  setState((s) => {
    const overlays = { ...s.overlays };
    for (const [entityId, o] of Object.entries(overlays)) if (o.commandId === commandId) delete overlays[entityId];
    return { overlays };
  });
}

/**
 * Overlays that HA accepted but never reflected expire, so the UI falls back
 * to the real state instead of showing a value that isn't true.
 */
export function startOverlayJanitor() {
  return window.setInterval(() => {
    const { overlays, socket: sock } = getState();
    const now = Date.now();
    const expired: Overlay[] = [];
    const next = { ...overlays };
    for (const [entityId, o] of Object.entries(overlays)) {
      const limit = o.phase === 'acknowledged' ? (o.ackAt ?? now) + o.confirmWindowMs : o.createdAt + 20_000;
      if (now > limit || sock !== 'open') {
        delete next[entityId];
        expired.push(o);
      }
    }
    if (!expired.length) return;
    setState({ overlays: next });
    const labels = [...new Set(expired.filter((o) => o.phase === 'acknowledged').map((o) => o.label))];
    if (labels.length && sock === 'open') {
      toast('warning', t('app.command.notConfirmed', { labels: labels.join(', ') }), t('app.command.notConfirmedDetail'));
    }
  }, 1000);
}
