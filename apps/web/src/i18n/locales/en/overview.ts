// Namespace 'overview' (English, the source language). Owner: i18n-B.
export default {
  /** Names of the home screen's widgets (also shown while arranging them). */
  widgets: {
    clock: 'Time and weather',
    solar: 'Solar panels',
    trains: 'Trains',
    agenda: 'Agenda',
    shopping: 'Shopping list',
    indoor: 'Indoors',
    quick: 'Quick actions',
    vacuum: 'Vacuum',
    month: 'Month',
    rooms: 'Rooms',
  },
  notices: {
    unconfiguredTitle: 'Home Assistant isn’t connected yet',
    unconfiguredBody: 'Fill in the Home Assistant details in the add-on configuration. See the installation guide.',
    authFailedTitle: 'Home Assistant refuses the connection',
    authFailedBody: 'The token is invalid or was revoked. Create a new token and restart the add-on.',
  },
  empty: {
    title: 'No devices linked yet',
    action: 'Link devices',
    local: 'Choose in Settings which Home Assistant devices Thuis may show and control, and which room each one is in.',
    remote: 'First link your devices at home (Settings → Devices). After that you can control them from here too.',
  },
  demo: '<b>Demo mode.</b> All devices and values are simulated; nothing in your home is controlled.',
  /** The outside temperature, a button that opens the weather. */
  outside: 'Outside {temp}. Open the forecast',
  indoor: {
    label: 'Indoor average',
    source: { one: 'average of {count} room', other: 'average of {count} rooms' },
    heating: { one: '{count} heating', other: '{count} heating' },
    atTemperature: 'At temperature',
    heatingOff: 'Heating off',
    aria: 'Indoor temperature {temp}, {source}. {heating}. Go to Climate',
  },
  quick: {
    title: 'Quick actions',
    allLights: 'All lights',
    lightsOn: '{count} on',
    heating: 'Heating',
    music: 'Music',
    playing: 'Playing',
    paused: 'Paused',
    scenes: 'Scenes',
    sceneCount: { one: '{count} scene', other: '{count} scenes' },
  },
  month: {
    label: 'Calendar {month}',
    events: { one: '{count} event', other: '{count} events' },
  },
  /** What a screen reader hears for a room, in parts joined with commas. */
  roomAria: {
    tempFromThermostat: '{temp} measured by the thermostat',
    humidity: 'humidity {value}',
    lightsOn: { one: '{count} light on', other: '{count} lights on' },
    heating: 'heating',
    playing: 'music playing',
  },
  backupView: 'View',
  arrange: {
    dragHint: 'Drag to move',
    reset: 'Default',
    nothingNow: 'Nothing to show right now',
    hide: 'Hide {name}',
    wider: 'Make {name} wider',
    narrower: 'Make {name} narrower',
  },
};
