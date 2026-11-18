import type { SVGProps } from 'react';

/**
 * Hand-drawn 24px icon set (1.75 stroke, round caps) so the UI doesn't depend
 * on an icon font or a large icon package.
 */
const paths = {
  heart: <path d="M20.4 5.6a5 5 0 0 0-7.1 0L12 6.9l-1.3-1.3a5 5 0 0 0-7.1 7.1L12 21l8.4-8.3a5 5 0 0 0 0-7.1Z" />,
  home: <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />,
  bulb: (
    <>
      <path d="M9 17.5h6M10 20.5h4" />
      <path d="M12 3.5a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2V17h5v-.7c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3.5Z" />
    </>
  ),
  thermo: (
    <>
      <path d="M10 14.2V5.5a2 2 0 1 1 4 0v8.7a4 4 0 1 1-4 0Z" />
      <path d="M12 9.5v6" />
    </>
  ),
  flame: <path d="M12 21c3.6 0 6-2.4 6-5.8 0-3.6-2.7-5.6-3.6-8.7-.3-.9-1.3-1.1-1.8-.3C11.4 8 10.6 9.6 9 10c-.6-1-1-1.6-1.6-2.1C6.6 9.3 6 11 6 15.2 6 18.6 8.4 21 12 21Z" />,
  drop: <path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11Z" />,
  music: (
    <>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  /** A list with a play mark: the speaker's queue. */
  queue: (
    <>
      <path d="M4 6.5h14M4 11h14M4 15.5h6.5" />
      <path d="M14.5 14.4v5.2a.6.6 0 0 0 .9.5l4.2-2.6a.6.6 0 0 0 0-1l-4.2-2.6a.6.6 0 0 0-.9.5Z" />
    </>
  ),
  speaker: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="3" />
      <circle cx="12" cy="14" r="3" />
      <path d="M12 7.2h.01" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
    </>
  ),
  vacuum: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M8 6.5h8" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 13.5a7.7 7.7 0 0 0 0-3l2-1.5-2-3.4-2.3 1a7.6 7.6 0 0 0-2.6-1.5L14 2.6h-4l-.5 2.5A7.6 7.6 0 0 0 6.9 6.6l-2.3-1-2 3.4 2 1.5a7.7 7.7 0 0 0 0 3l-2 1.5 2 3.4 2.3-1a7.6 7.6 0 0 0 2.6 1.5l.5 2.5h4l.5-2.5a7.6 7.6 0 0 0 2.6-1.5l2.3 1 2-3.4z" />
    </>
  ),
  chevronLeft: <path d="m15 5-7 7 7 7" />,
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronDown: <path d="m5 9 7 7 7-7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  device: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2.5" />
      <path d="M10.5 17.5h3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  play: <path d="M8 5.5v13a.8.8 0 0 0 1.2.7l10.3-6.5a.8.8 0 0 0 0-1.4L9.2 4.8A.8.8 0 0 0 8 5.5Z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
  next: (
    <>
      <path d="M5 6.2v11.6a.7.7 0 0 0 1.1.6l8.6-5.8a.7.7 0 0 0 0-1.2L6.1 5.6a.7.7 0 0 0-1.1.6Z" fill="currentColor" stroke="none" />
      <path d="M18.5 5.5v13" strokeWidth="2.2" />
    </>
  ),
  prev: (
    <>
      <path d="M19 6.2v11.6a.7.7 0 0 1-1.1.6l-8.6-5.8a.7.7 0 0 1 0-1.2l8.6-5.8a.7.7 0 0 1 1.1.6Z" fill="currentColor" stroke="none" />
      <path d="M5.5 5.5v13" strokeWidth="2.2" />
    </>
  ),
  volume: (
    <>
      <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  volumeLow: (
    <>
      <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" />
      <path d="M15.5 9a4 4 0 0 1 0 6" />
    </>
  ),
  mute: (
    <>
      <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" />
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3.5c2 0 3 1 4.5 3.5S14.5 17 16.5 17H20" />
      <path d="M4 17h3.5c1.3 0 2.2-.5 3-1.4M13.5 8.4c.8-.9 1.7-1.4 3-1.4H20" />
      <path d="m17.5 4.5 2.5 2.5-2.5 2.5M17.5 14.5l2.5 2.5-2.5 2.5" />
    </>
  ),
  repeat: (
    <>
      <path d="M5 11V9.5A2.5 2.5 0 0 1 7.5 7H19" />
      <path d="m16 4 3 3-3 3" />
      <path d="M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5" />
      <path d="m8 20-3-3 3-3" />
    </>
  ),
  power: (
    <>
      <path d="M12 3.5v8" />
      <path d="M7 6.5a7 7 0 1 0 10 0" />
    </>
  ),
  battery: (
    <>
      <rect x="3" y="7.5" width="16" height="9" rx="2.2" />
      <path d="M21 10.5v3" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3.5v4M15 3.5v4" />
      <path d="M7 7.5h10v3a5 5 0 0 1-10 0z" />
      <path d="M12 15.5v5" />
    </>
  ),
  mop: (
    <>
      <path d="M12 3.5v8.5" />
      <rect x="5" y="12" width="14" height="4.5" rx="1.6" />
      <path d="M7.5 20.5 8 19M12 21v-1.8M16.5 20.5 16 19" />
    </>
  ),
  vacMop: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <circle cx="10" cy="10" r="2" />
      <path d="M17.5 13.2s-2.6 2.9-2.6 4.8a2.6 2.6 0 0 0 5.2 0c0-1.9-2.6-4.8-2.6-4.8Z" />
    </>
  ),
  dock: (
    <>
      <path d="M4 20h16" />
      <path d="M6 20v-9.5a6 6 0 0 1 12 0V20" />
      <path d="M10.5 11.5 12 10l1.5 1.5M12 10v5" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5" />
    </>
  ),
  spot: (
    <>
      <path d="M12 12m-1.5 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0" />
      <path d="M12 7.5a4.5 4.5 0 1 1-4.5 4.5M12 3.5a8.5 8.5 0 1 1-8.5 8.5" />
    </>
  ),
  warning: (
    <>
      <path d="M12 4.5 2.8 19.5h18.4z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8h.01" />
    </>
  ),
  offline: (
    <>
      <path d="M3 3l18 18" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0M5 12.6a10 10 0 0 1 5-2.5M14.5 10.2a10 10 0 0 1 4.5 2.4M2 9a15 15 0 0 1 4-2.6M11 5.6A15 15 0 0 1 22 9" />
      <path d="M12 20h.01" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  star: <path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4 7.2 18.9l.9-5.4-3.9-3.8 5.4-.8z" />,
  sparkle: <path d="M12 3.5c.6 4.2 2.3 5.9 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5 4.2-.6 5.9-2.3 6.5-6.5ZM18.5 15.5c.3 1.8 1 2.5 2.8 2.8-1.8.3-2.5 1-2.8 2.8-.3-1.8-1-2.5-2.8-2.8 1.8-.3 2.5-1 2.8-2.8Z" />,
  /** Cleaning: a broom, tilted. */
  broom: (
    <>
      <path d="m20 4-7 7" />
      <path d="m10.7 9.7 3.6 3.6-3.1 5.6a1 1 0 0 1-1.6.2l-4.7-4.7a1 1 0 0 1 .2-1.6z" />
      <path d="m7.4 14.4 2.2 2.2" />
    </>
  ),
  /** Paper and cardboard: an open box. */
  box: (
    <>
      <path d="M4.5 10h15v8.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M4.5 10 2.6 6.5h7.1L12 10l2.3-3.5h7.1L19.5 10" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" />
      <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
    </>
  ),
  plan: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M3.5 11h7V3.5M10.5 15.5V20.5M14 11h6.5M10.5 11v1.5" />
    </>
  ),
  recenter: (
    <>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />,
  code: <path d="m8.5 7.5-5 4.5 5 4.5M15.5 7.5l5 4.5-5 4.5M13.5 5l-3 14" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  chart: <path d="M3.5 20.5h17M6.5 20.5v-6M11 20.5V9.5M15.5 20.5v-8M20 20.5V5" />,
  trendUp: <path d="m4 16.5 5.5-5.5 3.5 3.5 7-7M14.5 7.5H20V13" />,
  trendDown: <path d="m4 7.5 5.5 5.5 3.5-3.5 7 7M14.5 16.5H20V11" />,
  trendFlat: <path d="M4 12h15.5M15.5 8l4 4-4 4" />,
  table: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10" />
    </>
  ),
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" />,
  // Weather
  cloud: <path d="M7.5 18.5h9.75a3.75 3.75 0 0 0 .55-7.46A5.75 5.75 0 0 0 6.6 9.9 4.3 4.3 0 0 0 7.5 18.5Z" />,
  cloudSun: (
    <>
      <path d="M8 2.5V4M2.5 8H4M4.1 4.1l1.05 1.05M11.9 4.1l-1.05 1.05" />
      <path d="M5.3 10.9a3.3 3.3 0 0 1 5.75-3.05" />
      <path d="M9.5 20h8a3.25 3.25 0 0 0 .45-6.47 4.75 4.75 0 0 0-9.1-.93A3.7 3.7 0 0 0 9.5 20Z" />
    </>
  ),
  cloudMoon: (
    <>
      <path d="M10.8 4.2a4.2 4.2 0 0 0-5.9 5.6 4.2 4.2 0 0 0 3.4 1" />
      <path d="M9.5 20h8a3.25 3.25 0 0 0 .45-6.47 4.75 4.75 0 0 0-9.1-.93A3.7 3.7 0 0 0 9.5 20Z" />
    </>
  ),
  cloudRain: (
    <>
      <path d="M7.5 15h9.75a3.75 3.75 0 0 0 .55-7.46A5.75 5.75 0 0 0 6.6 6.4 4.3 4.3 0 0 0 7.5 15Z" />
      <path d="M8.5 18 7.5 20.5M12.5 18l-1 2.5M16.5 18l-1 2.5" />
    </>
  ),
  cloudSnow: (
    <>
      <path d="M7.5 15h9.75a3.75 3.75 0 0 0 .55-7.46A5.75 5.75 0 0 0 6.6 6.4 4.3 4.3 0 0 0 7.5 15Z" />
      <path d="M8 18.5h.01M12 18.5h.01M16 18.5h.01M10 21h.01M14 21h.01" />
    </>
  ),
  cloudLightning: (
    <>
      <path d="M7.5 15h9.75a3.75 3.75 0 0 0 .55-7.46A5.75 5.75 0 0 0 6.6 6.4 4.3 4.3 0 0 0 7.5 15Z" />
      <path d="m12.5 16.5-2 3h3l-2 3" />
    </>
  ),
  fog: (
    <>
      <path d="M6.5 11a5.5 5.5 0 0 1 10.8-1.5A3.5 3.5 0 0 1 19 11" />
      <path d="M4 14.5h16M6 18h12M9 21.5h6" />
    </>
  ),
  wind: <path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5M3 13h15a2.5 2.5 0 1 1-2.5 2.5M3 17h8" />,
  // Rooms
  sofa: (
    <>
      <path d="M5 11V8.5A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5V11" />
      <path d="M3.5 12.5a1.75 1.75 0 0 1 3.5 0V14h10v-1.5a1.75 1.75 0 0 1 3.5 0V17a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1Z" />
      <path d="M6 18v1.5M18 18v1.5" />
    </>
  ),
  pot: (
    <>
      <path d="M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z" />
      <path d="M3 11.5h2M19 11.5h2M9 7h6M12 5v2" />
    </>
  ),
  bed: (
    <>
      <path d="M3.5 18.5V6M3.5 14h17v4.5M20.5 14v-2.5A2.5 2.5 0 0 0 18 9h-7.5v5" />
      <circle cx="7" cy="11.25" r="1.75" />
    </>
  ),
  desk: (
    <>
      <rect x="3.5" y="4.5" width="17" height="11" rx="1.5" />
      <path d="M9 19.5h6M12 15.5v4" />
    </>
  ),
  bath: (
    <>
      <path d="M4 12h16v2.5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z" />
      <path d="M6 12V6.5a2 2 0 0 1 3.6-1.2M7.5 18.5 6.5 20M16.5 18.5l1 1.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </>
  ),
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />,
  map: (
    <>
      <path d="M9 4.5 3.5 6.5v13l5.5-2 6 2 5.5-2v-13l-5.5 2z" />
      <path d="M9 4.5v13M15 6.5v13" />
    </>
  ),
  door: (
    <>
      <path d="M5 20.5h14" />
      <path d="M7 20.5V4.5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16" />
      <path d="M13.5 12h.01" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17" />
      <path d="M12 3.5c2.3 2.3 3.5 5.2 3.5 8.5s-1.2 6.2-3.5 8.5c-2.3-2.3-3.5-5.2-3.5-8.5s1.2-6.2 3.5-8.5Z" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4.5H7a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 7 19.5h7" />
      <path d="M11 12h9.5M17 8.5l3.5 3.5-3.5 3.5" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  // --- floor plan editor ---
  /** Select tool: a pointer arrow. */
  cursor: <path d="M6.5 3.8v14.6l3.9-3.6 2.6 5.6 2.4-1.1-2.6-5.5h5.3z" />,
  /** Wall tool: a wall turning a corner, seen from above. */
  wall: <path d="M4 20V4h16v5.5H9.5V20z" />,
  /** Rectangle tool: a room with walls all around. */
  rectangle: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
      <rect x="7.5" y="7.5" width="9" height="9" rx="0.5" />
    </>
  ),
  /** Room tool: a floor outline with a tap inside. */
  roomTap: (
    <>
      <path d="M4 4.5h9.5v5H20v10H4z" />
      <circle cx="11" cy="14" r="2" />
    </>
  ),
  /** A door in plan: the leaf and its swing. */
  doorPlan: (
    <>
      <path d="M2.5 20.5h3.5M19.5 20.5h2" />
      <path d="M6 20.5V6.5" />
      <path d="M6 6.5a13.5 13.5 0 0 1 13.5 14" />
    </>
  ),
  /** A window in plan: wall ends and the glass as a double line. */
  windowPlan: <path d="M3 8.5v7M21 8.5v7M3 10.5h18M3 13.5h18" />,
  /** An opening in plan: a gap between two wall ends. */
  openingPlan: <path d="M2.5 9h5v6h-5M21.5 9h-5v6h5" />,
  /** A sliding door in plan: two panes side by side. */
  slidingPlan: (
    <>
      <path d="M2.5 9h3v6h-3M21.5 9h-3v6h3" />
      <path d="M5.5 10.6h8M10.5 13.4h8" />
    </>
  ),
  trash: <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-12.5" />,
  undo: (
    <>
      <path d="M8.5 14 4 9.5 8.5 5" />
      <path d="M4 9.5h10.5a5 5 0 0 1 0 10H12" />
    </>
  ),
  redo: (
    <>
      <path d="m15.5 14 4.5-4.5L15.5 5" />
      <path d="M20 9.5H9.5a5 5 0 0 0 0 10H12" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m12 6.5 2.6 5.5L12 17.5 9.4 12z" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.75" />
      <path d="m3.5 17 5-4.5 4 3.5 3-2.5 5 4" />
    </>
  ),
  /** Floors of a building. */
  layers: (
    <>
      <path d="m12 4 8.5 4.5L12 13 3.5 8.5z" />
      <path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" />
    </>
  ),
  /** Mirror: flip a door. */
  flip: (
    <>
      <path d="M12 3.5v17" strokeDasharray="2 2.5" />
      <path d="M8.5 7 4 12l4.5 5zM15.5 7 20 12l-4.5 5z" />
    </>
  ),
  ruler: (
    <>
      <path d="m3.5 15.5 12-12 5 5-12 12z" />
      <path d="m7.5 11.5 2 2M10.5 8.5l2 2M13.5 5.5l2 2" />
    </>
  ),
  move: (
    <>
      <path d="M12 3.5v17M3.5 12h17" />
      <path d="m9.5 6 2.5-2.5L14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5 3.5 12 6 14.5M18 9.5l2.5 2.5-2.5 2.5" />
    </>
  ),
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}
