# Design

Thuis Open is built around one idea: *the home is the canvas, the panel is the
controls.* The 3D model always shows the home as it is now (rooms lit by their
lamps, temperatures, what's playing, where the vacuum is), and the glass panel
next to it holds the controls. The 3D view explains; the panel acts. Everything
in the panel also works without touching the 3D view.

## References and what was taken from them

| Reference | Taken | Left out |
| --- | --- | --- |
| Odradek (Sigma) | Light neutral canvas, big numerals for time and temperature, the **tick-ring dial** | Charts with made-up kWh numbers |
| AI Smart Home App (Awsmd) | Ink-black for active states, pill controls, ultra-light composition | Warm stone palette (replaced by neutrals), decorative photography |
| EnergyAI | **Isometric cutaway home** in white | Warm accents, energy charts and AI savings |
| AI Home Renovation Planner | Rooms as tappable places in the 3D model, pins on rooms | Glassy green tint, budget widgets |
| OfficeSpace IoT | **Left rail** of round icons, floor plan with room pins, a column of controls | Blue translucency, many separate cards |
| Smarto | Calm room list, soft panels | Stock photos, network-speed tiles |
| AR/VR Exploration – Smart Home (Mayowa) | **visionOS-style frosted glass**: translucent panels over the environment, a floating icon capsule, lighter tiles inside a glass window, bright rim highlights | Video calls, app tiles |
| A home-screen mock-up | **Widgets** instead of one panel: clock with weather, indoor climate, shortcut tiles, month and rooms side by side; the building continuing down into the sky | Air-quality score (no sensor), clouds as a photo |

## Principles

1. **Real devices only.** Only what Home Assistant reports. No invented boiler
   status, valve positions, energy figures or “smart” scores.
2. **Your home, not a stock model.** The 3D view is built from the plan you
   draw; nothing about the home is assumed.
3. **Purposeful 3D.** The model changes with the section: lamp light in
   *Lights*, a temperature tint and heat in *Climate*, speaker state in *Music*,
   the robot and room picking in *Vacuum*. Rooms are picked by tapping the floor
   or the badge.
4. **One sheet, few cards.** Inset grouped lists (iOS style) instead of a tile per
   device. Cards only for things that are one physical object (a thermostat, a
   speaker group, the robot).
5. **Truthful state.** Every command shows *pending* → *confirmed*, or falls back
   to the real state with a message. Without a connection the app shows the
   last-known values as stale and disables controls. Nothing is queued.
6. **Wall first, works everywhere.** Designed for a tablet in landscape on the
   wall (1180 × 820 pt), then rearranged, not just shrunk, for portrait, phone
   and desktop. **The phone has no 3D**: a calm page with the connection status on
   top, the section, and the tab bar; rooms open as a sheet. It loads no three.js,
   which also matters on mobile data.
7. **Remote is always visible.** Used from outside the home (Tailscale), a blue
   *Remote* pill sits next to the connection status on every screen, distinct
   from the violet *Demo*. Setting the home up is for at home.

## Visual language

- **Colour.** Neutrals with no tint: a light grey canvas (`--bg #EEEEF1`) with
  translucent white surfaces, and ink (`#1D1D1F`) for active controls.
  Functional accents only: amber for light, terracotta for heating, mist blue for
  humidity, plum for music, sage for the vacuum, violet only to mark *Demo*. The
  dark theme is true black (`--bg #000000`) with dark translucent surfaces. The 3D
  model uses the same neutrals: white walls, light floors that differ a little per
  surface (wood or tiles, wet rooms, utility, outdoor), soft contact shadows.
- **Theme by time of day.** *Auto* (the default) is light from sunrise and dark
  from sunset, computed on the device from Home Assistant's home location
  (rounded to about 1 km). The switch cross-fades over about a second (instant
  with reduced motion). *Light* and *Dark* in *Settings → Display* fix it per
  device.
- **Type.** System fonts: SF Pro Text and Display, and **SF Rounded**
  (`ui-rounded`) for numbers (clock, temperatures), with tabular figures so values
  don't jump. Section labels are small uppercase.
- **Glass and depth.** The 3D home is the environment: it fills the screen and
  every control floats over it as frosted glass (`backdrop-filter: blur(36px)
  saturate(180%)`, a bright inner rim, a soft long shadow). The camera centres the
  home in the part of the screen the glass leaves free, seen fairly low from the
  lower left of the drawing and set a little below the middle, so the base runs
  off the bottom edge. Inside a glass panel, groups are lighter tiles with a rim
  highlight instead of borders (never a second blur on top of glass). *Reduce
  transparency* makes all glass solid; *Increase contrast* makes it near-solid
  with a defined edge.
- **Shape.** 30 px panel radius, 22 px groups, smaller radii for controls, pills
  for chips and toggles.
- **Touch.** Hit areas of at least 44 pt (most controls larger). Sliders set the
  value where you touch and don't steal vertical scrolling.

## Home screen

The overview is a grid of separate glass widgets in two columns (no panel behind
them, so the model shows between them), each half or full width. Only the main
things, everything else one tap away. **Holding a widget** arranges them, as on
an iPhone: they jiggle, the one held follows the finger, the others make way; a
corner handle switches between half and full width; − hides a widget, and a bar
at the bottom brings hidden ones back or resets to the default. The arrangement
is kept on the device, per layout (tablet landscape, portrait, phone).

- **Clock and weather**: date, time and Home Assistant's weather. Tapping the
  temperature opens the forecast.
- **Trains** (when NS routes are mapped): the next departures.
- **Agenda** (when calendars are mapped): what's still to come today and
  tomorrow, each in its calendar's colour. It opens a week agenda that grows out
  of the widget.
- **Shopping list** (when a list is mapped): type to add, tap when bought.
- **Indoors**: the average of the room sensors (thermostats' own readings only
  when there are no room sensors), humidity and what the heating is doing.
- **Quick actions**: all lights, heating, music and scenes, only for mapped
  devices.
- **Month and rooms**: this month with a dot per calendar, and every room with
  its icon, temperature and small hints (amber with a lamp on, a flame while
  heating).
- The vacuum appears only while it cleans or has a problem.
- **Set up your home**, in live mode at home until it's done: connect Home
  Assistant, draw the floor plan, choose the devices. It and any warnings (no
  backups, Home Assistant not connected) sit on top, outside the arrangement.

## Floor plan editor

The editor follows the same glass language over a drawing surface: the canvas
fills the screen, with a tool capsule on the left (a row at the bottom on a
phone), floors as pills at the top, and details on the right (a sheet on a
phone). One line at the bottom always says what to do next, so the tools need no
manual. Snapping does the precise work (corners, walls, 45° angles, a grid that
follows the zoom), typed lengths do the rest. Walls are drawn black and thick
like an architect's plan, rooms as soft tints by their surface, and the floor
below as a faint ghost. Nothing reaches the app until *Save*, and closing never
loses work without asking. See [FLOOR_PLAN.md](FLOOR_PLAN.md).

## Vacuum

Taken from Roborock's own app and turned into glass and sage:

- **Status first.** The robot drawn from above, with a ring for how far the run
  is (or the battery at rest), a headline in plain words and one line under it.
  While it cleans: area, minutes, battery. Unknown codes are shown readable
  rather than hidden.
- **One control bar**: the mode on the left, a big round start/pause in the
  middle with the run's progress around it, the dock on the right (with a red
  dot when a tank or the dock needs you).
- **Rooms on the map.** In *Vacuum*, tapping a room in 3D picks it for cleaning:
  its floor turns sage and its badge says *Picked*; the chips follow.
- **Settings as tiles and levels**, and dock, water and wear as quiet lists with
  maintenance bars against Roborock's intervals.
- **In 3D** a simple Roborock and its dock, true to size close up and a little
  larger zoomed out, driving its real route on the floor it cleans, with a thin
  sage line of this run and a soft pool under it so it's easy to find.

## Weather and time of day in 3D

The surroundings hint at the real sky; they never decorate. All of it comes from
the sun's position at home, the plan's north and Home Assistant's weather
(`lib/sky.ts`), and can be switched off (*Weather and time in 3D*).

- **Heating.** While a room's thermostat reports heating, its floor glows warm
  and thin wavy heat lines rise from it. Lines, not smoke. It comes and goes over
  a second and a half, and without a connection it isn't shown. Still with
  reduced motion or *Efficient*.
- **Ground.** A house at ground level stands on a small plot of land; a flat
  higher up stands on a building that continues down with faint storey lines and
  fades into the sky.
- **Time of day, in four stages.** Day: a pale blue sky. Golden hour: warmer,
  lower light, a peach horizon. Blue hour: an indigo sky with the model still
  clearly lit. Night: deep navy with faint stars. The interface theme switches at
  sunset; the surroundings carry the in-between.
- **Clouds** are procedural, their amount following the reported cloud cover, in
  two layers: 3D clouds at fixed places around the home that pass each other as
  the camera turns and thin out softly where they meet the building, and a far
  sky behind everything.
- **Weather.** Sunny, partly cloudy, cloudy, rain, snow, mist and thunder each
  set the sky, the light and the shadows; colours cross-fade over a few seconds.
- **Light.** The sun shines from its real direction for the way the home faces
  (the plan's north), at its real altitude but not lower than 15° so evening
  shadows don't cross the whole home; a cool, high moonlight at night.
- **In front of the model**, only in the free area: rain streaks tilted by the
  wind, snowflakes, the mist veil, drifting cloud shadows. Moving effects are off
  with reduced motion and in *Efficient*.
- **Preview surroundings** (developer options: tap the version under *Settings →
  About Thuis Open* seven times, then *Settings → Developer*): scrub through the
  day and try every kind of weather, on this screen only.

## Weather details

Tapping the outside temperature opens *Weather* like a room (in the panel on a
tablet, a sheet on a phone): now, the coming hours and days from Home
Assistant's forecast and, for homes in the Netherlands and Belgium,
**precipitation in the next two hours** and the **rain radar** from Buienradar
over a grey map with the house marked. Sources are named under it; in the demo
everything is simulated and labelled.

## Signature controls

- **Thermostat dial** (`TickDial`). A 270° ring of ticks. Ticks up to the target
  warm from amber to terracotta; a dot marks the current reading. Drag along the
  ring or tap −/+ (sent after a short pause, so repeated taps send one command).
- **Pill sliders.** Brightness fills in the lamp's own colour; colour temperature
  as a gradient track.
- **Room badges.** Glass pills anchored in 3D: temperature by default, brightness
  in *Lights*, play state in *Music*. They turn ink-black when selected.
- **Room tiles.** A room opens with heating and lights side by side as two compact
  tiles; tapping a tile's title grows it in place into the full control while the
  other shrinks into a slim bar that keeps its quick control. One layout
  animation, so nothing jumps.
- **Sync mark.** Small dots while pending, a green tick briefly when Home
  Assistant confirms.

## Settings

Settings opens fullscreen as a glass layer over the home, which is pushed back
slightly because it's a modal task. Groups (*Home*, *Connection*, *This device*,
*About*) sit in a sidebar like iPadOS Settings; on a phone the list comes first
and a group pushes in from the right. Search filters every setting instantly and
jumps to it. *Done* (or Escape) returns to where you were.

## Insights

Insights opens fullscreen like Settings, from its own button next to the gear.
The period sits in one row at the top (Day, Week, Month, Year, All, with ‹ › and
*Compare*), the topics on the left (chips on a phone). While another period
loads, the previous charts stay, dimmed.

- **Colour by job.** Rooms keep one categorical colour on every chart (eight
  slots in the plan's room order, `--viz-1…8`, with a separately chosen dark
  step; further rooms share the gray context colour). Every chart has a legend
  and a table view. Outdoors is the gray context colour; weekday × hour patterns
  use one blue ramp. Status colours are not used for data.
- **Marks.** 2 px lines, bars at most 24 px with a rounded top, a hairline grid,
  and one y-axis per chart (two measures are two charts).
- **Reading.** A crosshair with a tooltip on lines, a tooltip per bar, cell and
  dot, arrow keys on a focused chart. Legend entries switch series on and off.
- **Numbers.** Key numbers as tiles: value, change against the previous period
  and a sparkline. Observations are written from what was recorded only.
- **Tables.** Every chart flips to a table, with a CSV download.

## Motion

Shared values live in `apps/web/src/lib/motion.ts` and `tokens.css`:

- **Curves:** `cubic-bezier(0.23, 1, 0.32, 1)` for entering and leaving,
  `cubic-bezier(0.77, 0, 0.175, 1)` for movement on screen,
  `cubic-bezier(0.32, 0.72, 0, 1)` for sheets; never `ease-in`.
- **Springs:** critically damped (no bounce) for UI.
- **Durations:** UI ≤ 300 ms, press feedback faster, exits faster than entrances.
- **Only `transform` and `opacity`** are animated.
- **Press feedback on touch-down** (`scale(0.97)` for buttons and chips). Hover
  effects only on devices that really hover, so a tablet never shows sticky
  hovers.
- **Spatial consistency:** a room panel slides in from the right and leaves to the
  right; toasts enter and leave at the bottom; a settings group leaves the way it
  came.
- **Reduced motion:** cross-fades instead of movement; camera moves jump.

Motion explains a change; it never decorates. The 3D view renders only when
something changes, and not at all while the page is hidden.

## Accessibility

- Labels in English and Dutch; every icon button has an accessible name.
- The room list gives full access to every room without the 3D view, and the flat
  plan used without WebGL has focusable room buttons.
- Sliders and the dial are ARIA sliders with arrow keys; toggles are
  `role="switch"`. The editor's tools have keyboard shortcuts and the compass
  works with arrow keys.
- Contrast: ink on the background well above 12:1, secondary text at least
  4.5:1, also over glass; text inputs use 16 px so iOS doesn't zoom.
