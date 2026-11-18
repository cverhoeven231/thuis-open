import type { CommandError, CommandErrorCode } from '@thuis/shared';

/**
 * Error with a protocol error code. Messages may reach the UI (as a fallback
 * for the code), so they are short plain English unless they are passed
 * through from Home Assistant.
 */
export class ServiceError extends Error {
  override name = 'ServiceError';

  constructor(
    readonly code: CommandErrorCode,
    message: string,
    /** Home Assistant's own error code, e.g. 'unknown_command'. */
    readonly haCode?: string,
  ) {
    super(message);
  }
}

export const MESSAGES = {
  notConnected: 'Home Assistant is not connected',
  timeout: 'Home Assistant did not respond in time',
  unexpected: 'Something went wrong while running the command',
} as const;

/** Converts anything thrown by a provider into a protocol error. */
export function toCommandError(error: unknown): CommandError {
  if (error instanceof ServiceError) return { code: error.code, message: error.message };
  return { code: 'ha_error', message: error instanceof Error && error.message ? error.message : MESSAGES.unexpected };
}
