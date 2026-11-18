// Namespace 'errors' (English, the source language). Owner: i18n-A.
export default {
  /** By CommandErrorCode (packages/shared/src/protocol.ts). */
  command: {
    not_connected: 'No connection to Home Assistant. Nothing was changed.',
    unknown_entity: 'This device no longer exists in Home Assistant.',
    not_allowed: "This device isn't enabled for this app.",
    unsupported: "This device doesn't support that.",
    invalid_params: "That isn't a valid value for this device.",
    unavailable: "The device can't be reached.",
    ha_error: "Home Assistant couldn't carry this out.",
    timeout: 'No confirmation received. Check the device.',
    rate_limited: 'Too many commands at once. Try again in a moment.',
    bad_request: "The server didn't understand this request.",
  },
  socket: {
    closed: 'The connection to the server was lost',
    notConnected: 'No connection to the server',
    noAnswer: 'No answer from the server',
  },
  http: {
    offline: 'This device is offline.',
    unreachable: "Can't reach the Thuis server.",
    unauthorized: 'Not signed in. Pair this device again.',
    homeOnly: 'This only works at home, not remotely.',
    unknown: 'Unknown error',
  },
};
