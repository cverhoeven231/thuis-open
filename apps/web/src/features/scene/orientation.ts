/*
 * How the home is turned on the compass. The plan stores the bearing of its
 * +y direction (degrees clockwise from true north, HomePlan.northBearing);
 * the sun, the moon, the sky glow and the wind follow it.
 */

const DEG = Math.PI / 180;

/**
 * Unit vector from the home towards a body in the sky (sun, moon) at a
 * compass azimuth and altitude, in scene space: x along the plan's +x, y up,
 * −z along the plan's +y. `planUpBearing` is the plan's northBearing.
 */
export function sceneDirection(compassAzimuth: number, altitude: number, planUpBearing: number): [number, number, number] {
  const az = (compassAzimuth - planUpBearing) * DEG;
  const alt = altitude * DEG;
  return [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)];
}
