# Architecture

```
 Tablet / phone / browser                    The machine running Home Assistant
 ┌────────────────────────────┐ HTTPS/WSS   ┌──────────────────────────────────────┐
 │ Thuis Open PWA             │◀──────────▶│ Thuis Open app (Node + Fastify)       │
 │ React, React Three Fiber   │  /api/ws    │ · passcode pairing (cookie sessions)  │
 │ · builds the 3D from the   │  /api/*     │ · floor plan store                    │
 │   floor plan               │             │ · relay of chosen entities only       │
 │ · English / Dutch          │             │ · command validation                  │
 │ · no Home Assistant token  │             │ · history (SQLite)                    │
 │ · service worker: shell    │             │ · serves the built web app            │
 └────────────────────────────┘             │        │ one WebSocket (Supervisor     │
                                            │        ▼ token or long-lived token)    │
                                            │ Home Assistant Core                    │
                                            │  └─ your integrations: lights,         │
                                            │     climate, Sonos, Roborock, …        │
                                            └──────────────────────────────────────┘
```

The browser only ever talks to the Thuis server. It never connects to Home
Assistant or to devices directly.

## Repository

```
apps/web          React 19 + TypeScript + Vite PWA
  src/state       zustand store, WebSocket client, command lifecycle, selectors
  src/features    shell, overview, room, lights, climate, music, vacuum, weather,
                  calendar, shopping, trains, insights, settings, setup,
                  planner (the floor plan editor), scene (the 3D view)
  src/i18n        translations: locales/{en,nl}/<namespace>.ts
  src/components  controls: TickDial, PillSlider, Toggle, Segmented, …
  planner-dev.html  development harness for the editor
apps/server       Node + Fastify 5 backend, bundled to one file with esbuild
packages/shared   protocol types, the floor plan model, room types, the demo house
deploy/ha-addon   the Home Assistant app (config.yaml, Dockerfile, run.sh, translations)
repository.yaml   makes the repository a Home Assistant app repository
scripts           dev runner, app build, local certificate, screenshots
docs              this documentation
```

## Data flow

1. On start the server opens one WebSocket to Home Assistant and authenticates
   (the Supervisor token in the app, otherwise `HA_TOKEN`).
2. It subscribes with `subscribe_entities`: one initial state dump, then
   compressed diffs. No polling.
3. The **floor plan** (`<DATA_DIR>/<mode>/plan.json`) gives the rooms; the
   **mapping** (`<DATA_DIR>/<mode>/mapping.json`) is the allowlist. Only mapped
   entities are relayed to the app, each with a role (thermostat, light,
   weather, …) and a room id from the plan (none for whole-home roles such as
   weather). When a saved plan drops a room, devices in it are kept without a
   room.
4. Before relaying, each state is sanitised: `access_token` attributes are
   removed and picture URLs (which carry Home Assistant tokens) are rewritten to
   `/api/media/artwork/<id>` or `/api/image/<id>`, which the server fetches.
5. Apps connect to `/api/ws` with their session cookie and get a `snapshot`: the
   status, the mapping, the plan, the states of mapped entities, their
   translation keys (what kind of sensor each is, whatever language Home
   Assistant speaks), shopping list items, and `site`, Home Assistant's home
   location rounded to two decimals (about 1 km), used for the sun and the
   theme. Nothing else from Home Assistant's configuration is passed on.
6. After that: batched `states` updates (50 ms window), `status` changes,
   `plan` when the floor plan is saved anywhere, `robot_pose` (live from the
   robot's map, see `apps/server/src/vacuum`; simulated in the demo) and
   `todo_items` for a mapped shopping list, which the server follows with
   `todo/item/subscribe` (renewed after every reconnect).
7. The app asks for things that aren't state over the same socket as
   `request`s (the music library and search, a speaker's queue, Sonos
   favourites, vacuum rooms, a rule's description), and over REST for the
   plan, the weather details, calendars and history.

## The floor plan

The plan model lives in `packages/shared/src/plan.ts`: floors with walls
(centre lines with a thickness), openings (doors, windows, openings, sliding
doors, placed by an offset along their wall) and rooms (polygons with a type),
plus a north bearing. See [FLOOR_PLAN.md](FLOOR_PLAN.md#how-it-works) for the
details.

- **Editing** happens in the browser (`apps/web/src/features/planner`): a draft
  copy with an undo history (`store.ts`), pure editing functions
  (`model/edit.ts`: joining and splitting walls, moving corners, rooms),
  snapping (`model/snap.ts`), room detection from the walls as a planar graph
  (`model/graph.ts`), and an SVG canvas with its own gesture handling. Nothing
  leaves the editor until Save.
- **Saving** is `PUT /api/plan`. The server validates it with zod
  (`apps/server/src/plan/schema.ts`), rounds to the millimetre, writes it
  atomically, cleans the mapping of rooms that are gone, and broadcasts the new
  plan to every app. Tracing images go up separately (`POST /api/plan/images`),
  are checked by their first bytes, named by their hash and removed once no
  floor uses them.
- **3D** is built from the plan in the browser (`features/scene/model`), see
  [3D view](#3d-view).
- **The server** uses the plan for room suggestions, the vacuum's rooms, and a
  grid of each floor (`plan/raster.ts`) to move the demo robot and to fit a real
  robot's map onto the rooms.

Demo and live keep separate plans; the demo starts from `DEMO_PLAN`
(`packages/shared/src/demoPlan.ts`), a live home from an empty plan.

## Commands

The app sends intents (`light.turn_on`, `climate.set_temperature`,
`media_player.join`, `vacuum.clean_rooms`, …; see
`packages/shared/src/protocol.ts`). The server:

1. parses them with zod (strict shapes and ranges),
2. requires a connected Home Assistant (otherwise `not_connected`; **never
   queued**),
3. checks every target is mapped with a matching role (`not_allowed`) and
   available (`unavailable`),
4. checks the entity's actual capabilities: colour modes, kelvin range,
   `min_temp`/`max_temp`/step, HVAC and preset modes, media, vacuum and to-do
   feature bits, Sonos favourites and Spotify items the server listed itself,
   room-cleaning targets, shopping list items by uid (`unsupported` /
   `invalid_params`),
5. translates the intent into one Home Assistant action and returns
   `command_result`.

In the app, each command shows an optimistic **overlay** (pending), which is:

- confirmed and removed when Home Assistant reports a matching state (with
  tolerances for rounding);
- removed with an error message when the server rejects the command;
- removed with a “not confirmed” warning if Home Assistant accepted the call but
  the state never matched within a few seconds (longer for slow devices such as
  thermostats);
- dropped as soon as the connection is lost.

So the app never keeps showing a value that isn't true.

## Translations

The interface is in English and Dutch (`apps/web/src/i18n`). English is the
source: every text has a key in `locales/en/<namespace>.ts`, and
`locales/nl/<namespace>.ts` must have exactly the same keys. TypeScript checks
the shape and a test checks keys and placeholders match. Texts support `{name}`
placeholders and plural forms; numbers, dates and CSV exports follow the
language (`lib/format`).

The language is a preference **per device** (*Settings → Display → Language*:
auto, English or Nederlands), kept in the browser's `localStorage` and never
sent to the server; *auto* follows the device's languages. The server's own
errors are codes that the app translates. Names that come from you (rooms and
floors in the plan, devices in Home Assistant) are shown as they are; the example
house is named in the editor's language when you start from it.

## History

`HistoryRecorder` listens to the same state stream as the relay and keeps the
mapped devices' readings and states in `history.sqlite` (`node:sqlite`, loaded
lazily: without it only the history is off). Numbers at most once a minute and
only on change, states on every change, one transaction a minute, hourly
summaries every 15 minutes. Details, sizes and backups are in [DATA.md](DATA.md).

`GET /api/history/insights?from&to&bucket&resolution&tz` computes the Insights
screen's numbers on request, with buckets in the local calendar of the given
time zone (`history/zone.ts`, DST-safe without a date library), bounded in size.
In demo mode `history/demoSeed.ts` fills the demo's own history file with about
400 simulated days, labelled as simulated in the app. The web side
(`features/insights`) keeps periods (`period.ts`) and analysis (`analysis.ts`)
apart from the hand-made SVG charts (`charts.tsx`).

## Weather details

`GET /api/weather/forecast` calls `weather.get_forecasts` (daily and hourly, as
the entity supports) for the mapped weather entity and caches it for 15 minutes.
Rain and radar are fetched **by the server** (`weather/`); the browser only talks
to the Thuis server. The app asks for them only when the home lies in
Buienradar's area (roughly the Netherlands and Belgium):

- `GET /api/weather/rain`: Buienradar's rain for the next two hours, cached for
  5 minutes. The only thing sent to Buienradar is the home location rounded to
  two decimals.
- `GET /api/weather/radar/frames`: Buienradar's radar frames (the past hour and
  their forecast); `/frames/:id` serves one image, only by an id from the current
  list.
- `GET /api/weather/map/:z/:x/:y`: map tiles of the Kadaster's grey base map from
  PDOK (open data, no key), only over the radar's area and zoom levels, cached on
  disk (`DATA_DIR/cache/map`).

None of these is a general proxy. The demo simulates forecast and rain and has
no radar map.

## Security

- **Passcode pairing.** `POST /api/login` with the passcode (constant-time
  comparison; 5 failures per 15 minutes per IP → 429). Each device gets a random
  256-bit session token in an `HttpOnly; SameSite=Strict` cookie (`Secure` over
  HTTPS). Only a SHA-256 hash of it is stored. Sessions can be revoked in
  *Settings → Access*.
- **Home Assistant ingress.** The app also listens on an ingress-only port;
  requests there from the Supervisor's proxy are already authenticated by Home
  Assistant.
- **At home only.** Setting Thuis up is for at home. Remotely these routes answer
  403 (`HOME_ONLY` in `security.ts`): discovery and the mapping, saving the plan
  and uploading tracing images, aligning the vacuum map, listing and revoking
  sessions, reconnecting Home Assistant, the demo fault switch, the history
  export and the remote-access status. Device commands work as at home.
- **Remote access.** With `remote_access`, `tailscaled` runs in userspace mode
  inside the Thuis container, so only Thuis joins the tailnet as its own machine
  (`thuis`). `remote/tailscale.ts` drives the `tailscale` CLI: sign-in, waiting
  for HTTPS certificates, then `tailscale serve` to a third listener bound to the
  loopback, so only Tailscale reaches it and everything arriving there counts as
  remote. Pairings made remotely are tagged and only valid there; login
  rate-limiting uses the device's tailnet address; at home, *Settings → Remote
  access* signs remote devices out, and their WebSockets close immediately.
- **CSRF and WebSocket hijacking.** Changes and WebSocket upgrades must be
  same-origin (`Origin` host equals `Host`, or `X-Forwarded-Host` behind a trusted
  proxy).
- **No proxy.** There is no generic passthrough to Home Assistant. The Energy
  section gets totals per hour, day or month of the meters in Home Assistant's own
  Energy dashboard (`GET /api/energy`); the app names a period, never a sensor.
  Pictures are
  fetched only for mapped speakers and map images, tracing images only from the
  plan's own store, and weather data only from the fixed sources above.
- **Headers.** A strict Content Security Policy (`default-src 'self'`),
  `nosniff`, `no-referrer`, frame restrictions outside ingress, and
  `Cache-Control: no-store` on the API.
- **Tokens.** The Home Assistant token stays in the server and is never logged or
  sent to the browser.

## PWA

- `vite-plugin-pwa` (Workbox) precaches the app shell: HTML, JS, CSS and icons.
  The API and WebSocket are never cached, so device state always comes live from
  the server.
- Offline, the app opens from the cache, shows the last values it saw *in this
  session* as stale, and disables every control.
- Updates use `registerType: 'prompt'`: the new service worker waits and the app
  offers *Update*. A tablet updates itself after three minutes without
  interaction, and only when no room is open and nothing is pending, so it never
  reloads mid-interaction.
- Home-screen web apps can't run in the background, wake a sleeping tablet or
  keep timers going. Schedules and automations belong in Home Assistant.
  *Keep screen on* uses the Screen Wake Lock API only while Thuis is visible.
- Phones get a layout without 3D and never load three.js.

## 3D view

The 3D home is generated from the plan in the browser, in a lazily loaded chunk
with three.js, React Three Fiber and drei.

- **Model** (`features/scene/model`): each floor becomes plain data first. Walls
  are split into stretches (solid, or an opening with wall below and above), each
  an upright box with frames and glass for windows and sliding doors; wall ends
  are cut to meet cleanly (`joints.ts`); outside walls are found by probing which
  sides have indoor rooms (`exterior.ts`); the outline of rooms and walls gives
  the slab and the base below (`footprint.ts`). Balconies on upper floors get
  railings.
- **Meshes** (`three/floorMeshes.ts`): per floor one merged opaque mesh for all
  wall pieces (colours per vertex), one glass mesh, the slab, soft contact
  shadows along the walls, and one mesh per room floor (selection, lamp colour,
  temperature tint, and what a tap hits). A slightly darker band at the foot of
  each wall gives soft occlusion without baked textures.
- **Cutaway**: outside walls on the far side of the camera stand at full height;
  everything else is cut at 1.10 m. When the camera turns, walls sink and rise by
  rewriting their pieces in place, without new geometry.
- **Floors** (`model/floors.ts`): the active floor is cut open with its badges
  and lights; floors below stand underneath as scenery; floors above are hidden.
  A lowest floor at ground level stands on a plot, a higher one on a building
  that fades into the sky.
- **Rendering on demand** (`frameloop="demand"`; `never` while the page is
  hidden): frames only on camera moves or state changes, and eases call
  `invalidate()` until they settle. The animation clock is capped per frame so
  camera moves always play from the start.
- **Quality**: device pixel ratio capped at 1.5 by default (*Efficient* 1, no
  shadows; *Sharp* 2). One shadow-casting sun whose shadow map is re-rendered
  only when the geometry or the light changes.
- **Lights**: the sun's direction comes from the sun's position at Home
  Assistant's home location, turned by the plan's north bearing
  (`orientation.ts`, `lib/sky.ts`). Lamps light each room with one point light in
  the average colour and brightness of its lamps that are on; the set of lights
  is fixed per mapping, so switching lamps never recompiles shaders.
- **Heating**: a warm glow and rising heat lines in rooms whose thermostat
  reports heating, rendered only while one does.
- **Sky and weather**: the sky behind the canvas is CSS, far clouds a shader on a
  separate small canvas redrawn when the sky changes, 3D clouds instanced cards;
  rain, snow and mist are compositor-only CSS effects clipped to the free area.
  Moving effects are off with reduced motion and in *Efficient*.
- **2D** is the same scene from straight above. Without WebGL, or if the 3D view
  fails, a flat SVG plan (`FloorPlan2D.tsx`) takes its place with focusable room
  buttons.

## Ready for later

| Later | Where it plugs in |
| --- | --- |
| Energy (smart meter) | `BackendCapabilities.energy`, a new role in `ROLE_DOMAINS`, and a section in the panel; *Settings → Coming later* already shows whether it's available. |
| More kinds of devices | A role, a `ROLE_DOMAINS` entry and a discovery heuristic; mapping, relay and validation work by role (see [SETUP.md](SETUP.md#adding-a-device-type)). |
| Modes (Home, Away, Bedtime, Movie) | Best made in Home Assistant as scenes or scripts; scenes can already be mapped and appear as chips. |
| Another robot position source | Anything that emits the same `RobotPose` (plan coordinates on a floor). |
| More languages | A `locales/<lang>` folder with the same keys, registered in `i18n/index.ts` (`Lang`, `LANGUAGES`, `DICTS`). |
