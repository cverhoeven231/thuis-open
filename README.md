<img src="apps/web/public/pwa-192x192.png" width="72" height="72" alt="">

# Thuis Open

A calm control panel for your home, on top of [Home Assistant](https://www.home-assistant.io/).
You draw your floor plan once, and Thuis Open turns it into a 3D model of your
home that shows what is going on: which lights are on, how warm each room is,
what is playing and where the robot vacuum is. Controls float over it as
frosted glass. It is made for a tablet on the wall, works just as well on a
phone or in any browser, and speaks English and Dutch. It installs as a Home
Assistant app (add-on) and has a demo mode you can try without any devices.

![Thuis Open on a tablet in landscape: the 3D home on the left, the home screen widgets on the right](docs/screenshots/ipad-overview.png)

Thuis Open grew out of Thuis (Dutch for “home”), a personal project, and is
its shareable edition.

## Features

- **Your home, drawn by you.** A floor plan editor with snapping walls, doors,
  windows, sliding doors, rooms, several floors and an optional tracing image.
  The 3D view is built from it in the browser: a cutaway with the back walls
  standing, a floor switcher, a 2D top view, and sunlight from the real sun
  position and weather. See [the floor plan guide](docs/FLOOR_PLAN.md).
- **Control.** Lights (brightness, colour, scenes), thermostats with a dial and
  the rules (automations) you made in Home Assistant, Sonos speakers with
  grouping, a queue and your Spotify library, and a Roborock vacuum with room
  cleaning and its live position in 3D.
- **At a glance.** Weather and forecast, your calendars, the Home Assistant
  shopping list, battery levels and backup warnings. In the Netherlands and
  Belgium also the rain radar, and in the Netherlands train departures (NS).
- **Solar panels.** What they produce now, today and in total, and the last
  seven days.
- **History.** Temperatures, heating, lights, music and the vacuum are kept for
  years in a small database, with charts per day, week, month or year.
- **Everywhere.** Installable as an app (PWA) on iPad, iPhone and Android, light
  and dark themes, English or Dutch per device, and remote access through
  Tailscale without opening your router.
- **Safe by design.** The Home Assistant token stays on the server. Devices pair
  with a passcode, only the devices you choose are visible, and every command
  is checked against what the device can do.

## Screenshots

| Dark theme | A room |
| --- | --- |
| ![Home screen in the dark theme](docs/screenshots/ipad-overview-dark.png) | ![The living room open: temperature, heating, lights, scenes and music](docs/screenshots/ipad-room.png) |
| **The floor plan editor** | **Upstairs** |
| ![The floor plan editor with the demo house's ground floor](docs/screenshots/ipad-editor.png) | ![The first floor in 3D, standing on the ground floor, with the lights panel](docs/screenshots/ipad-first-floor.png) |

| Phone | Room on the phone | In Dutch |
| --- | --- | --- |
| ![Home screen on a phone](docs/screenshots/phone-overview.png) | ![A room as a sheet on the phone](docs/screenshots/phone-room.png) | ![The lights screen with the interface in Dutch](docs/screenshots/ipad-lights-nl.png) |

More in the docs: [climate](docs/screenshots/ipad-climate-dark.png),
[insights](docs/screenshots/ipad-insights.png),
[choosing devices](docs/screenshots/ipad-devices.png),
[editing a room](docs/screenshots/ipad-editor-room.png).

## Quick start

### Try the demo on your computer

You need [Node.js](https://nodejs.org/) 22 or 24.

```bash
git clone https://github.com/ThomasGertenbach/thuis-open.git
cd thuis-open
npm install
npm run demo        # → http://localhost:5173
```

The demo is a two-storey house with simulated lights, heating, speakers, a
robot vacuum, weather, calendars and a year of made-up history. Nothing real
is controlled.

### Install in Home Assistant

1. In Home Assistant open **Settings → Apps → App store**, then **⋮ →
   Repositories**, and add `https://github.com/ThomasGertenbach/thuis-open`.
   (Before Home Assistant 2026.2 apps were called add-ons: *Settings → Add-ons →
   Add-on store*.)
2. Install **Thuis Open**, set a **passcode** on its Configuration tab and start it.

Details, HTTPS and updates: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Set up in four steps

1. **Install** the app in Home Assistant and set a passcode of at least six
   characters. Try `mode: demo` first if you like; demo and live keep separate
   settings.
2. **Pair** each tablet, phone or browser: open `http://homeassistant.local:8099`
   (or *Thuis* in the Home Assistant sidebar) and enter the passcode. On a
   tablet or phone, add it to the home screen first and pair in the installed app.
3. **Draw your floor plan**: the setup card on the home screen opens the editor
   (or *Settings → Floor plan*). Draw the walls, put in doors and windows, and
   tap inside each space to make it a room. You can also start from the example
   house or trace a photo of a floor plan.
4. **Choose your devices** in *Settings → Devices*: *Apply suggestions* puts each
   device in the room that matches its Home Assistant area. Check the roles and
   rooms, and save. Only the devices you choose are shown and can be controlled.

More about devices and integrations: [docs/HOME_ASSISTANT.md](docs/HOME_ASSISTANT.md).

### With an AI agent

An agent with a terminal (Claude Code, Codex, Cursor, …) can do most of the
setup for you: install it, turn a description or a drawing of your home into a
floor plan, and choose your devices. Point it at
[docs/AI_SETUP.md](docs/AI_SETUP.md); it uses `npm run thuis`, a command line
tool that checks, previews and uploads plans and device mappings with the same
rules as the app. Agents changing the code start at [AGENTS.md](AGENTS.md).

## Documentation

| | |
| --- | --- |
| [docs/AI_SETUP.md](docs/AI_SETUP.md) | Setting up a home with an AI agent (or from a terminal): `npm run thuis`, the plan and mapping formats, examples |
| [docs/FLOOR_PLAN.md](docs/FLOOR_PLAN.md) | Drawing your home: tools, snapping, rooms, floors, tracing, shortcuts, and the data model |
| [docs/HOME_ASSISTANT.md](docs/HOME_ASSISTANT.md) | Choosing devices, what each kind of device needs and shows, integrations |
| [docs/EIGEN_VERSIE.md](docs/EIGEN_VERSIE.md) | (Dutch) Keeping your own version: changing things and updating without losing settings |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Installing, configuration, HTTPS, the app on a tablet or phone, updates, remote access |
| [docs/SETUP.md](docs/SETUP.md) | Development: running, testing, screenshots, project layout |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works: data flow, commands, the plan, translations, security, PWA, 3D |
| [docs/DATA.md](docs/DATA.md) | The long-term history, Insights, and backups |
| [docs/DESIGN.md](docs/DESIGN.md) | Design principles, visual language, motion, accessibility |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common problems and what to do |

## Stack

React 19 + TypeScript + Vite · three.js through React Three Fiber and drei ·
Motion · zustand · vite-plugin-pwa · Node.js + Fastify 5 + ws · zod ·
SQLite (`node:sqlite`) · vitest · esbuild. One npm workspace with the web app
(`apps/web`), the server (`apps/server`) and shared types (`packages/shared`).

## Status and limitations

- **Early days (0.1.0).** Expect rough edges, especially with devices and
  integrations that haven't been tried yet.
- **Devices.** Thuis Open shows what Home Assistant reports and hides what a
  device can't do. It was built around Hue lights, Zigbee radiator thermostats,
  Sonos speakers and a Roborock vacuum. Other lights and thermostats work through
  Home Assistant's standard entities; speaker grouping and the queue are Sonos
  features, and the vacuum's live position needs the Roborock integration's map.
- **Floor plan.** Straight walls and flat floors: no curved walls, stairs, roofs
  or furniture.
- **Phones** get a clear list layout without 3D, on purpose.
- **Regional extras.** The rain radar covers roughly the Netherlands and
  Belgium; trains are the Dutch railways (NS) only.
- **Languages.** English and Dutch.
- **Not yet.** Energy (a smart meter) and one-tap modes such as Away or Bedtime.
  Schedules and automations belong in Home Assistant, which keeps running when
  the tablet sleeps.

## License

[MIT](LICENSE): use it, change it and share it, also commercially, as long as
the license text comes along.
