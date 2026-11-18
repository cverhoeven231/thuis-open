// Namespace 'climate' (English, the source language). Owner: i18n-B.
export default {
  title: 'Climate',
  /** Panel subtitle. */
  heatingCount: { one: '{count} thermostat heating', other: '{count} thermostats heating' },
  noneHeating: 'No thermostat is heating right now',
  empty: {
    title: 'No climate data',
    body: 'Link thermostats and temperature sensors to rooms.',
    action: 'Go to Settings',
  },
  byRoom: 'By room',
  table: {
    measured: 'Measured',
    thermostat: 'Thermostat',
    humidity: 'humidity {value}',
    /** Tag on a reading that comes from the thermostat itself. */
    fromThermostat: 'thermostat',
    none: 'none',
  },
  thermostats: 'Thermostats',
  footnote:
    'A thermostat’s own reading can differ from the rest of the room; which sensor it follows is set in Home Assistant. Schedules and rules are made in Home Assistant; linked rules show here, where you can switch them on or off.',
  /** Home Assistant's HVAC modes. */
  modes: {
    off: 'Off',
    heat: 'Heat',
    cool: 'Cool',
    heat_cool: 'Heat/cool',
    auto: 'Auto',
  },
  status: {
    unavailable: 'Unavailable',
    heating: 'Heating',
    idle: 'Idle',
    atTemperature: 'At temperature',
  },
  thermostat: 'Thermostat',
  /** The tile's reading next to its status. */
  measured: '{temp} measured',
  targetOf: 'Target temperature {name}',
  /** Under the dial's value: the target, or (when off) the heating itself. */
  caption: 'Target',
  captionOff: 'Heating',
  colder: 'Colder',
  warmer: 'Warmer',
  colderOf: 'Colder, {name}',
  warmerOf: 'Warmer, {name}',
  modeOf: 'Mode {name}',
  heating: 'Heating',
  facts: {
    temperature: 'Thermostat temperature',
    activity: 'Activity',
    updated: 'Updated',
  },
  rules: {
    title: 'Rules',
    description: 'They run in Home Assistant, even when this screen is off.',
    unavailable: 'Unavailable',
    off: 'Off: won’t run',
    lastRun: 'Last ran {when}',
    neverRun: 'Hasn’t run yet',
    toggle: '{name} on',
  },
};
