# Data and backups

Thuis Open keeps a long-term history of the devices you chose, so you can follow
trends over months and years. It relies on Home Assistant's own backups to keep
that history, your floor plan and your settings safe when the machine running
Home Assistant, or its storage, fails.

## What Thuis stores

Everything lives in the data directory: `/data` in the Home Assistant app, or
`DATA_DIR` (default `./data`) when Thuis runs on its own. Demo and live keep
separate files.

| File | What |
| --- | --- |
| `sessions.json` | Paired devices (only a hash of each session token) |
| `<mode>/plan.json` | The floor plan |
| `<mode>/plan-images/` | Tracing images used by the plan |
| `<mode>/mapping.json` | The devices you chose, their roles and rooms |
| `<mode>/history.sqlite` | The history (below) |
| `<mode>/vacuum-map.json` | Where the robot's map lies on the plan |
| `cache/map/` | Map tiles for the rain radar (kept for a month) |
| `tailscale/` | Tailscale's state, when remote access is on (the app only) |

Display preferences (theme, language, 3D quality, the home screen arrangement)
are kept per device in the browser and never reach the server.

## What is recorded

From the state stream the server already receives (one Home Assistant
subscription; nothing extra is asked of Home Assistant), for chosen devices
only:

| Role | Kept |
| --- | --- |
| Room temperature and humidity, batteries | the reading |
| Thermostats | own reading, target temperature, mode, activity (heating/idle) |
| Lights | on/off, brightness |
| Speakers | playing/paused/idle; title and artist while playing |
| Robot vacuum (and its detail sensors) | status, battery, fan speed, error, cleaning area and time, … |
| Weather | condition, temperature, humidity, wind, cloud cover |
| Trains (NS routes) | per trip the planned and actual departure, and the status |
| Scenes | every activation |
| Rules | on/off, and when they last ran |

“Unavailable” is kept too: when a device was offline is history as well.
Calendars and the shopping list aren't recorded.

## How (and why it doesn't overload anything)

- **Numbers** (temperatures, brightness, …) are kept at most once a minute per
  series, and only when they change. **States** (on/off, heating, playing,
  cleaning) on every change.
- A number that stays the same is written again **every three hours** while the
  device still reports it, so a quiet sensor isn't mistaken for one that's gone.
  A device that becomes unreachable stops being carried forward after six hours.
- Shortly after start and every quarter of an hour, the **current state** of
  every chosen device is taken in too, so a lamp that's on (or a sensor that
  doesn't change) is recorded without waiting for a change. Nothing is written
  twice.
- Everything is written in **one transaction a minute** (SQLite, WAL,
  `synchronous=NORMAL`): little wear on an SD card, and a crash loses at most
  the last minute.
- Every quarter of an hour, finished hours are summarised into an `hourly` table
  (time-weighted mean, minimum and maximum per series), so charts over months
  and years stay fast. Raw data is kept as well; nothing is deleted.
- Expect roughly **15–30 MB a year** for a home with a few dozen devices.
- Besides the chosen devices, the server reads only Home Assistant's backup
  sensors (`sensor.backup_*`), for the backup warnings below.

## Insights

**Insights** (the chart button above the gear, or in the tab bar on a phone)
shows the history as charts per day, week, month, year or everything.

![Insights: heating this week, in the demo's simulated history](screenshots/ipad-insights.png)

| Topic | What it shows |
| --- | --- |
| Overview | Key numbers with the change against the previous period and a sparkline, observations in plain words, indoor and outdoor temperature, a table per room |
| Climate | Temperature and humidity per room, the daily rhythm, rooms compared |
| Heating | Hours heated per room, when thermostats heat (weekday × hour), heating against the outdoor temperature with a trend line, measured against target |
| Lights | Light hours per room, when lights are on, every light ranked, how often each scene was chosen |
| Music | Hours per speaker, when music plays, top artists and tracks |
| Vacuum | Runs, time and area, when it cleans, battery, every run and error |
| Weather | Outdoor temperature, extremes, hours per kind of weather, humidity and wind |
| Devices | Batteries over time, and how long devices were unreachable |

Periods follow the calendar in your time zone (weeks start on Monday; days are
23 or 25 hours around the clock change). *Compare* draws the previous period
dotted; while a period is running it is compared with the same stretch of the
previous one, and only once that one was recorded completely. Every chart has a
table view and a CSV download (with a decimal comma and semicolons in Dutch).

What it doesn't do: estimate energy, gas or costs, or guess anything that wasn't
recorded. “Heating” is the time a thermostat reported *heating*. In demo mode the
history is simulated (about 400 days) and the screen says so.

**Settings → Data and backups** shows since when data is collected, how much,
when it was last saved, a summary of the last seven days, and *Download
everything*: the whole history as gzipped NDJSON (a header, the series, then
every sample, event and hourly row).

API (paired devices only): `GET /api/history/status`,
`GET /api/history/summary?days=N`,
`GET /api/history/insights?from&to&bucket&resolution&tz`,
`GET /api/history/export` (at home only).

## Backups: never lose anything

The history lives on the machine running Home Assistant, like Home Assistant
itself. What keeps both safe is **Home Assistant's automatic backups to a place
outside that machine**. Thuis checks them: the home screen warns when there are
none, when the last one failed, or when the last good one is older than three
days.

### Set up (once)

1. Home Assistant → **Settings → System → Backups → Set up automatic backups**.
2. **Daily**, keep for example **14**. Include Home Assistant, the apps
   (including Thuis Open) and the database.
3. Besides *This system*, choose at least one location **elsewhere**: Google
   Drive, OneDrive, a NAS (Settings → System → Storage → network storage) or Home
   Assistant Cloud.
4. Keep the **encryption key** (the emergency kit) in a password manager. Without
   it a backup can't be restored.
5. Once: try restoring a backup (on a spare disk or in a virtual machine) to know
   it works.

The app is configured with `backup: cold`: during a backup Home Assistant stops
Thuis for the few seconds its data is copied, so the SQLite file in the backup is
always consistent.

### Make failure less likely

- On a Raspberry Pi, run Home Assistant from an **SSD** rather than an SD card:
  worn-out SD cards are a common cause of a dead Home Assistant.
- Leave Home Assistant's own recorder at its defaults: the long-term history of
  your chosen devices is in Thuis, so Home Assistant's database doesn't need to
  grow.

### Restore

Install Home Assistant on the new machine or disk → during onboarding choose
**Restore from backup** → pick the backup (upload it, or from the off-site
location) → enter the encryption key. Home Assistant, Thuis Open, its floor plan
and its history come back together.

### Running Thuis on its own

Outside the Home Assistant app, the data directory isn't part of Home Assistant's
backups. Back up `DATA_DIR` yourself, or use *Download everything* to keep a copy
of the history. Running `npm run dev` records into `data/live/history.sqlite` on
your computer, separate from the app's data.
