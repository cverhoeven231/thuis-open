# Setting up a home with an AI agent

This is a runbook for an AI agent (Claude Code, Codex, Cursor, or any agent
with a terminal) that helps a person install Thuis Open and set it up for their
home: install it, draw the floor plan, choose the devices, and hand it over. It
works just as well for a person who prefers a terminal.

Everything here goes through `npm run thuis`, a command line tool in this
repository that uses the same validation as the server and the same geometry as
the floor plan editor. Run it from a clone of the repository on a computer in
the same network as Home Assistant.

```bash
git clone https://github.com/ThomasGertenbach/thuis-open.git && cd thuis-open
npm install            # Node.js 22 or 24
npm run -s thuis -- --help
```

**Keep the household's files out of the repository.** A floor plan describes
someone's home. Work in a folder of its own and call the tool from there;
relative paths are taken from the folder you run npm in:

```bash
mkdir -p ~/thuis-setup && cd ~/thuis-setup
alias thuis='npm --prefix /path/to/thuis-open run -s thuis --'   # -s: no npm noise in the output
thuis plan example empty --out plan.json
```

The commands below are written as `npm run -s thuis -- …`; with the alias,
`thuis …` is the same.

## Ground rules for the agent

- **Ask before you change their home.** Installing an app in Home Assistant,
  replacing the floor plan and replacing the device mapping all change things
  the person owns. Say what you're about to do, and pull a backup first
  (`plan pull`, `devices pull`).
- **Secrets stay out of files and chat logs.** The passcode is read only from
  the environment variable `THUIS_PASSCODE`; ask the person to type it in
  (`read -rs THUIS_PASSCODE && export THUIS_PASSCODE`), don't echo it, don't
  write it into files or commits. Without an interactive shell, ask them to set
  it in the environment they start you from; if they give it to you in the
  chat, use it only in an `export` for this session. The Home Assistant app doesn't need a Home
  Assistant token at all; only a standalone install does (it goes into `.env`,
  which is git-ignored).
- **Don't loop on a wrong passcode.** After a few wrong tries the server makes
  everyone wait (HTTP 429). Stop and ask.
- **At home only.** Setting up is refused for devices connected remotely
  (through Tailscale). Run the tool on the home network.
- **Some steps are the person's.** Clicking in Home Assistant (unless you have
  a browser tool), choosing the passcode, pairing their tablet and phone, and
  confirming that the floor plan looks like their home.
- **Check, don't assume.** After each step, run `npm run -s thuis -- status` and
  read the output.

## 0. Find out the situation

Ask, or find out:

1. **How Home Assistant is installed.** *Home Assistant OS* or *Supervised*
   have **Apps** (called add-ons before Home Assistant 2026.2): install Thuis
   Open as an app (step 1A). *Container* or *Core* have no apps: run Thuis Open
   on its own (step 1B).
2. **Where it will be used.** A tablet on the wall, phones, a computer. (Phones
   get a list layout without 3D.)
3. **What the home looks like.** A description with sizes, a floor plan drawing
   or photo with dimensions, or nothing yet. Floors, which rooms, which room
   has which devices.
4. **Language.** English or Dutch (each device chooses; names of rooms and
   floors are written in the household's language).

Want to show them first? `npm run demo` runs a simulated two-storey house at
<http://localhost:5173> with nothing real controlled.

## 1. Install

### 1A. As a Home Assistant app (Home Assistant OS, Supervised)

The person (or you, with a browser tool) does this in Home Assistant:

1. **Settings → Apps → App store → ⋮ → Repositories**, add
   `https://github.com/ThomasGertenbach/thuis-open`, close.
   (Before 2026.2: *Settings → Add-ons → Add-on store*.)
2. Open **Thuis Open** in the store (refresh with ⋮ → *Check for updates* if it
   isn't there yet), **Install**.
3. **Configuration** tab: a **passcode** of at least 6 characters (the person
   picks it), `mode: live`. Save. **Info** tab: **Start**, and switch on
   *Start on boot* and *Watchdog*.
4. The **Log** tab should end with `Thuis server ready`.

With shell access to Home Assistant (the *Terminal & SSH* app), the `ha` command
can add repositories and install apps too; `ha --help` shows the commands of
that version.

If the install fails with an image that can't be found, the repository has no
published release yet: build it locally instead (see
[DEPLOYMENT.md](DEPLOYMENT.md#building-it-yourself)).

The app listens on port **8099** of the Home Assistant machine:
`THUIS_URL=http://homeassistant.local:8099` (or `https://…` once HTTPS is on;
use the IP address if `.local` names don't resolve).

### 1B. On its own (Home Assistant Container or Core, or another machine)

1. The person makes a **long-lived access token** in Home Assistant: their
   profile → *Security* → *Long-lived access tokens* → *Create token*. It stays
   on the Thuis server; the app in the browser never sees it.
2. In the repository: `cp .env.example .env`, then set `HA_URL` (the address
   they open Home Assistant at, e.g. `http://homeassistant.local:8123`),
   `HA_TOKEN` and `APP_PASSCODE`; `chmod 600 .env`.
3. `npm run build`, then run it: `set -a && . ./.env && set +a && node
   apps/server/dist/server.mjs`. For a lasting install, run that as a service
   (systemd, a container, pm2…) with `DATA_DIR` on storage that is backed up.

Details: [DEPLOYMENT.md](DEPLOYMENT.md#running-without-the-app).

### Check

```bash
export THUIS_URL=http://homeassistant.local:8099
read -rs THUIS_PASSCODE && export THUIS_PASSCODE     # the person types the passcode
npm run -s thuis -- status
```

```
Thuis Open 0.1.0 at http://homeassistant.local:8099
  mode:           live
  Home Assistant: connected
  floor plan:     0 floor(s), 0 rooms  → draw or push a plan
  devices:        0 chosen  → devices suggest / push
```

`Home Assistant: connected` is what you want. `unconfigured` or `auth_failed`
mean the connection details (1B) are missing or the token is wrong. `mode:
demo` means the app runs its simulated house (`mode: live` in the app's
configuration for the real one); the demo has its own plan and devices.

## 2. The floor plan

Two ways, and they combine well:

- **The person draws it** in the app: *Settings → Floor plan → Edit floor
  plan*. With a drawing to trace over, this takes 5–15 minutes; see
  [FLOOR_PLAN.md](FLOOR_PLAN.md).
- **You write it** as a JSON file from their description or drawing, check it,
  show them a picture of it, and upload it. They can fine-tune it in the editor
  afterwards (it reads the same plan).

### The model in two minutes

The full schema is [docs/schema/plan.schema.json](schema/plan.schema.json);
the source is `packages/shared/src/plan.ts`. The essentials:

- **Metres, x to the right, y up** (away from the viewer), as on a drawing.
  Convention: the **centre lines** of the outside walls start at (0, 0), with
  the front of the home along y = 0, so the outside face is half a wall
  thickness further out (at −0.15 for a 0.3 m wall). A home of W × D metres
  measured **outside**, with outside walls of thickness t, has its outside
  centre lines at x = 0 and x = W − t, y = 0 and y = D − t (5.4 × 9 m with
  0.3 m walls: x 0 … 5.1, y 0 … 8.7).
- **Walls are centre lines** `a → b` with a `thickness` (0.3 outside, 0.1
  inside is typical). Walls that meet share **exactly** the same end point. A
  wall may end on the middle of another wall (a T-junction); it doesn't need to
  be split. A 6 cm gap is not a corner: rooms can't be found and 3D shows a slit.
- **Openings live on a wall**: `wallId`, `type` (`door`, `window`, `opening`
  for a gap without a door, `slidingDoor`), `offset` = distance from the wall's
  `a` to the **centre** of the opening, `width`, `sill` (bottom above the
  floor) and `head` (top).
- **Door leaves:** stand at the wall's `a`, look towards `b`. `hinge: "start"`
  puts the hinge at the end of the gap nearest `a`, `"end"` at the far end.
  `swing: "left"` opens to your left, `"right"` to your right. So for an
  outside wall drawn counter-clockwise (front wall from left to right), `left`
  is inside. By direction of the wall:

  | Wall runs (a → b) | `left` opens towards | `right` opens towards |
  | --- | --- | --- |
  | to the right (+x) | up (+y) | down (−y) |
  | up (+y) | the left (−x) | the right (+x) |
  | to the left (−x) | down (−y) | up (+y) |
  | down (−y) | the right (+x) | the left (−x) |

  The preview draws the swing, so check it there.
- **Rooms** are what devices are mapped to: `id` (stable, unique in the whole
  home, e.g. `living`, `kids-room`), `name` (in the household's language),
  `type` (`living`, `kitchen`, `dining`, `bedroom`, `kids`, `office`,
  `bathroom`, `toilet`, `hall`, `stairs`, `laundry`, `storage`, `garage`,
  `outdoor`, `other`), `kind` (`indoor` or `outdoor`) and a `polygon` along the
  centre lines of the walls around it. Two rooms in one open space (an open
  kitchen) share an edge without a wall. Outdoor areas (garden, balcony) start
  on the centre line of the wall they're against, like a room. Landings and
  stair halls are `hall` (a separate stairwell can be `stairs`); there are no
  stair openings or voids: every floor is drawn as a full slab. A room may have
  `polygon: []` while it isn't drawn; it still works for devices.
- **Floors** have an `id`, a `name`, an `elevation` (floor surface above the
  ground) and a ceiling `height`. A floor above another starts at
  `below.elevation + below.height + 0.3` (the slab). A flat on the fourth floor
  can simply have `elevation: 9`; it is then drawn on top of a building.
- **`northBearing`**: the compass bearing of "up" on the plan, in degrees
  clockwise from north (0: up is north, 90: up is east, 180: up is south). It
  sets the sunlight in 3D; ask, or read it from a map. With the front at the
  bottom (y = 0): front faces **north → 180**, south → 0, east → 270, west → 90.
  The preview's arrow points north.

Typical sizes: door 0.8–0.9 wide (front door 1.0), `head` 2.1; window
`sill` 0.9 and `head` 2.2 (bathroom windows higher: `sill` 1.4); sliding door
2.0–3.0 wide, `head` 2.3; ceiling 2.4–2.8.

### A complete example

[examples/plans/studio.json](../examples/plans/studio.json): one floor of
7 × 4 m with a living room, a bathroom and a bedroom.

```json
{
  "version": 1,
  "northBearing": 0,
  "floors": [
    {
      "id": "ground",
      "name": "Ground floor",
      "elevation": 0,
      "height": 2.6,
      "walls": [
        { "id": "ext-front", "a": [0, 0], "b": [7, 0], "thickness": 0.3 },
        { "id": "ext-east", "a": [7, 0], "b": [7, 4], "thickness": 0.3 },
        { "id": "ext-back", "a": [7, 4], "b": [0, 4], "thickness": 0.3 },
        { "id": "ext-west", "a": [0, 4], "b": [0, 0], "thickness": 0.3 },
        { "id": "inner", "a": [4.5, 0], "b": [4.5, 4], "thickness": 0.1 },
        { "id": "bathroom-bedroom", "a": [4.5, 1.8], "b": [7, 1.8], "thickness": 0.1 }
      ],
      "openings": [
        { "id": "front-door", "wallId": "ext-front", "type": "door", "offset": 1.0, "width": 0.9, "sill": 0, "head": 2.1, "hinge": "start", "swing": "left" },
        { "id": "front-window", "wallId": "ext-front", "type": "window", "offset": 3.0, "width": 1.6, "sill": 0.9, "head": 2.2 },
        { "id": "bedroom-window", "wallId": "ext-back", "type": "window", "offset": 1.25, "width": 1.2, "sill": 0.9, "head": 2.2 },
        { "id": "living-window", "wallId": "ext-back", "type": "window", "offset": 4.75, "width": 2.0, "sill": 0.6, "head": 2.2 },
        { "id": "bathroom-door", "wallId": "inner", "type": "door", "offset": 0.9, "width": 0.75, "sill": 0, "head": 2.1, "hinge": "start", "swing": "right" },
        { "id": "bedroom-door", "wallId": "inner", "type": "door", "offset": 3.0, "width": 0.8, "sill": 0, "head": 2.1, "hinge": "end", "swing": "right" }
      ],
      "rooms": [
        { "id": "living", "name": "Living room", "type": "living", "kind": "indoor", "polygon": [[0, 0], [4.5, 0], [4.5, 4], [0, 4]] },
        { "id": "bathroom", "name": "Bathroom", "type": "bathroom", "kind": "indoor", "polygon": [[4.5, 0], [7, 0], [7, 1.8], [4.5, 1.8]] },
        { "id": "bedroom", "name": "Bedroom", "type": "bedroom", "kind": "indoor", "polygon": [[4.5, 1.8], [7, 1.8], [7, 4], [4.5, 4]] }
      ]
    }
  ]
}
```

Read it like this: the outside walls run counter-clockwise from the bottom-left
corner. `ext-back` runs from right to left, so its offsets count from the right:
`bedroom-window` at offset 1.25 sits at x = 5.75. The wall `inner` runs upwards
(+y), so its right side is the bathroom and bedroom side, and both doors swing
`right`, into those rooms. The bedroom door is hinged at its upper end (`end`).

More examples: [apartment.json](../examples/plans/apartment.json) (a flat on
the fourth floor with an L-shaped hall and a balcony) and
[demo-house.json](../examples/plans/demo-house.json) (two storeys, an open
kitchen, a garden). `npm run -s thuis -- plan example <studio|apartment|demo|empty>`
prints any of them.

### From a drawing or photo

1. **Find the scale.** Use a printed dimension (a room width, a wall length)
   or a scale bar: metres per pixel = real length ÷ length in pixels. Check it
   against a second dimension.
2. **Pick the origin**: the centre line of the outside walls at the
   bottom-left corner, half a wall thickness in from the outside corner.
3. **Convert**: `x = (px − px0) × scale`, `y = (py0 − py) × scale`, with
   (px0, py0) that origin in the image. Image y runs **down**, plan y runs
   **up**; forgetting this mirrors the home.
4. **Centre lines, not faces.** Printed room sizes are usually wall face to
   wall face. A wall's centre line is half its thickness further out on each
   side.
5. **Round** to 5 cm and line things up: walls that look straight are
   straight, corners that look square are square.
6. Mirror-image homes (the drawing shows the neighbours' flat) are common in
   apartment buildings: ask.

### The loop: write, check, look, show

```bash
npm run -s thuis -- plan example empty --out plan.json      # or start from an example
# … write the outside walls first, then the inside walls …
npm run -s thuis -- plan validate plan.json                 # errors the server would refuse, and hints
npm run -s thuis -- plan find-rooms plan.json               # outlines of closed spaces without a room
# … add rooms (use those outlines), then doors and windows …
npm run -s thuis -- plan preview plan.json --png            # plan.png next to plan.json: look at it
```

- `plan validate` exits with 1 on errors (what the server refuses) and lists
  **hints**: wall ends that almost meet (the corner doesn't close), openings
  that overlap or don't fit their wall, rooms that overlap, closed spaces
  without a room, floors that start inside the floor below.
- `plan find-rooms` gives the polygon of every space enclosed by walls that has
  no room yet, with its area. If a room you expect isn't found, a corner is
  open (see the hints), or the space is open to another one; then write its
  polygon yourself.
- `plan preview` draws every floor with a 1 m grid and coordinates, wall
  lengths, door swings, room names, ids and areas, and a north arrow (`--png`
  needs Chrome or Chromium; without it you get `plan.svg` to open in a
  browser). Look at it, compare it with the source, and **show it to the
  person** before uploading.

Then upload, after backing up what's there:

```bash
npm run -s thuis -- plan pull --out plan-backup.json
npm run -s thuis -- plan push plan.json
```

`plan push` replaces the whole plan. It refuses when devices are mapped to
room ids that the new plan doesn't have, and lists them: usually a room got a
new id instead of keeping its old one (keep `living`, change only the `name`).
If those devices really should lose their room, run it again with `--yes`.
Point the person to
*Settings → Floor plan* for fine-tuning (door swings, exact positions, a
tracing image).

## 3. The devices

Thuis Open shows only the Home Assistant entities in its **mapping**, each with
a **role** and usually a **room**. Do this after the plan: rooms must exist.
Home Assistant must be connected (`status`).

```bash
npm run -s thuis -- devices list                 # what Home Assistant has, what's suggested, what's chosen
npm run -s thuis -- devices suggest --out mapping.json   # also prints what it couldn't place
# … review and edit mapping.json …
npm run -s thuis -- devices check mapping.json            # what the server would refuse, what to look at
npm run -s thuis -- devices pull --out mapping-backup.json
npm run -s thuis -- devices push mapping.json
```

`devices suggest` and `devices check` point out lights, thermostats, sensors
and speakers without a room (with their Home Assistant area), Home Assistant
areas that no room matches, and entities that have no suggestion at all
(Home Assistant light groups, TVs: add them by hand if the person wants them).
In `devices list`, ✓ marks what's chosen.

**How suggestions find the room**: first the Home Assistant **area** of the
entity (or its device), then names. A room matches when its name appears in
the area/device/entity name ("Kitchen" in "Kitchen spots"), otherwise when
there is exactly one room of the type the name suggests (Dutch and English
words: "keuken" and "kitchen" both mean `kitchen`). So the quickest win is
rooms named like the Home Assistant areas; with two offices, use both full
names ("Office Sam", "Office Kim"). `devices list --json` shows the
areas next to every entity.

**Review** `mapping.json` with the person: remove what they don't want on the
panel (test lamps, duplicate sensors), fix rooms, and add a `label` where the
Home Assistant name is unclear. The schema is
[docs/schema/mapping.schema.json](schema/mapping.schema.json); the fields:

| Field | |
| --- | --- |
| `entityId` | The Home Assistant entity, e.g. `light.kitchen_spots` |
| `role` | What it is to Thuis; must fit the domain (table below) |
| `room` | A room id from the plan, or `null` for the whole home |
| `label` | Optional name in the app |
| `deviceId` | Home Assistant device id; keep it from the suggestion (links batteries and vacuum details) |
| `days`, `color`, `hideOnHome` | Trains (weekdays 1–7), calendars (colour, kept off the home screen) |
| `vacuumRooms` | `{ room, areaId \| segmentId }` per room the robot vacuum can clean on its own; keep the suggestion |

| Role | Domain | Room | |
| --- | --- | --- | --- |
| `thermostat` | `climate` | yes | A thermostat or radiator valve |
| `temperature`, `humidity` | `sensor` | yes | A room sensor (shown instead of the thermostat's own reading) |
| `battery` | `sensor` | as its device | Battery of a mapped device (same `deviceId`) |
| `light` | `light` | yes | |
| `scene` | `scene` | yes or null | |
| `media_player` | `media_player` | yes | Speakers; grouping and queue need Sonos |
| `vacuum`, `vacuum_detail`, `vacuum_setting`, `map` | `vacuum`, `sensor`/`binary_sensor`, `select`, `image` | null | The robot vacuum and its sensors, settings and map |
| `weather` | `weather` | null | |
| `calendar` | `calendar` | null | |
| `shopping_list` | `todo` | null | |
| `train` | `sensor` | null | Nederlandse Spoorwegen departures (the Netherlands) |
| `automation` | `automation` | null | Shown under Climate → Rules, can be switched on and off |

`devices push` replaces the whole mapping. The server refuses rooms that aren't
in the plan, roles that don't fit the domain and new entities that Home
Assistant doesn't know, and says which.

More about each kind of device: [HOME_ASSISTANT.md](HOME_ASSISTANT.md).

## 4. Hand it over

1. `npm run -s thuis -- status`: Home Assistant connected, floors and rooms,
   devices chosen.
2. On each tablet and phone: open `http://homeassistant.local:8099`, **add it
   to the home screen first** (Safari: *Share → Add to Home Screen*; Chrome:
   *⋮ → Install app*), open it from there and enter the passcode.
3. *Settings → Display*: language, theme, *Keep the screen on* for a wall
   tablet.
4. Optional: HTTPS (needed on iPad and iPhone for the offline app shell and
   *Keep the screen on*) and remote access through Tailscale: see
   [DEPLOYMENT.md](DEPLOYMENT.md). Automations belong in Home Assistant; Thuis
   shows and switches them.
5. Tell them where things are: *Settings → Floor plan* to change the drawing,
   *Settings → Devices* to change what's shown.

## When something goes wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| `Can't reach …` | Wrong address, port or protocol, or the app isn't running | Check the app's log, port 8099, `http` vs `https` |
| `self-signed certificate` / `unable to verify` | HTTPS with the local certificate authority | `export NODE_EXTRA_CA_CERTS=~/.thuis/ca/ca.crt` (made by `npm run cert`), or use the IP over `http` before HTTPS is on |
| `This server needs the passcode` / HTTP 401 | `THUIS_PASSCODE` missing or wrong | Ask the person; don't guess |
| HTTP 429 | Too many wrong passcodes | Wait the minutes it says; don't retry in a loop |
| HTTP 403, *only at home* | The request came through remote access | Run the tool on the home network |
| HTTP 400 *Invalid floor plan* | The plan breaks a rule | The details name the field; `plan validate` shows the same |
| HTTP 400 *room … is not in the floor plan* | The mapping uses a room id the plan doesn't have | Push the plan first, or fix the room id |
| HTTP 400 *unknown entities* | An entity isn't in Home Assistant (renamed, removed) | Remove it or use its current id (`devices list`) |
| HTTP 503 | Home Assistant isn't connected | `status`; check the token (1B) or the Supervisor connection (1A) |
| `status` says `auth_failed` | Home Assistant refused the token | A new long-lived token in `.env`, restart |

## Reference

### `npm run thuis`

| Command | Needs the server | |
| --- | --- | --- |
| `plan example <studio\|apartment\|demo\|empty>` | no | Print an example plan |
| `plan validate <file> [--json]` | no | The server's checks plus hints; exit code 1 on errors |
| `plan preview <file> [--png] [--out f] [--no-dimensions]` | no | Draw it (SVG, or PNG with Chrome) |
| `plan find-rooms <file> [--json]` | no | Closed spaces without a room |
| `schema <plan\|mapping>` | no | JSON Schema |
| `status [--json]` | yes | Mode, Home Assistant, plan, devices |
| `plan pull [--out f]` / `plan push <file> [--yes]` | yes | Download / replace the plan (refuses when devices would lose their room, unless `--yes`) |
| `devices list [--json]` | yes | Entities with suggestion and choice |
| `devices suggest [--out f]` | yes | The suggested mapping, and a review on stderr |
| `devices check <file>` | yes | What the server would refuse, and what to look at |
| `devices pull [--out f]` / `devices push <file>` | yes | Download / replace the mapping |

`THUIS_URL` (default `http://localhost:8099`; `--url` overrides it) and
`THUIS_PASSCODE`. Use `npm run -s` (or `npm --prefix <repo> run -s` from your
work folder) when you read the output, especially `--json`: without `-s`, npm
prints its own lines first. Exit code 1 means refused or invalid. Every server command signs in as *Thuis CLI* and signs out
again, so nothing is left in *Settings → Access*.

### The API underneath

For agents that can't run the tool. All JSON; the server's own port (8099),
not Home Assistant's.

| | |
| --- | --- |
| `GET /api/health` | `{ ok, mode, ha, version }`, no sign-in needed |
| `GET /api/session` | `{ authRequired, authenticated, mode, … }` |
| `POST /api/login` `{ passcode, deviceName }` | Sets the `thuis_session` cookie; send it with every other request |
| `POST /api/logout` | Ends the session (do this when done) |
| `GET /api/plan`, `PUT /api/plan` | The floor plan; PUT replaces it and answers with the stored plan or `400 { error, details[] }` |
| `GET /api/discovery` | Home Assistant's entities with suggestions; `suggestion` is a complete mapping |
| `GET /api/mapping`, `PUT /api/mapping` | The device mapping |

Mutating requests that carry an `Origin` header must come from the same origin;
leave the header out from scripts. Setting up is refused remotely (403).

### Files and schemas

- [docs/schema/plan.schema.json](schema/plan.schema.json),
  [docs/schema/mapping.schema.json](schema/mapping.schema.json): JSON Schema
  (draft 2020-12), generated from the server's validation.
- [examples/plans](../examples/plans): example plans, all valid.
- On the server: `<DATA_DIR>/live/plan.json` and `mapping.json` (in the app:
  `/data/live/`), included in Home Assistant's backups.
