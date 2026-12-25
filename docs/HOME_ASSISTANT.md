# Home Assistant

Thuis Open doesn't come with entity ids for your home. It **discovers** what
Home Assistant has (states, the entity, device and area registries, and the
available actions), suggests which devices to show and in which room, and lets
you decide in **Settings → Devices**. Until you save a choice there, nothing is
shown or controllable in live mode.

![Settings → Devices in the demo: thermostats with their role, room and name](screenshots/ipad-devices.png)

## How Thuis talks to Home Assistant

- As a Home Assistant app it connects through the Supervisor
  (`homeassistant_api`): no token to create. Running on its own, it uses
  `HA_URL` and a long-lived access token (`HA_TOKEN`, from your Home Assistant
  profile → Security). Either way the token stays on the server; the browser
  never sees it.
- It keeps **one WebSocket** to Home Assistant and subscribes to state changes:
  no polling.
- Only the entities you chose are passed on to the app, and only those, with a
  matching role, can be controlled. Every command is checked against what the
  entity says it supports (colour modes, temperature range and step, modes,
  feature flags) before Thuis calls one Home Assistant action. There is no
  general passthrough to Home Assistant.
- If Home Assistant refuses the token, Thuis stops retrying (so Home Assistant
  won't ban it) and says *Access denied*. Fix the token, then use *Reconnect* in
  *Settings → Home Assistant*.

## Choosing devices

1. Draw your floor plan first ([FLOOR_PLAN.md](FLOOR_PLAN.md)): devices go in its
   rooms.
2. Open **Settings → Devices** and tap **Apply suggestions**.
3. Check each ticked device: its **Role** (what kind of device it is for Thuis),
   its **Room** (or *Whole home*) and optionally a shorter **Name in app**. Tick
   anything else you want to see, untick what you don't.
4. **Save.** Everything you didn't choose stays invisible and can't be controlled.

The list shows *Relevant* devices by default; *All* shows everything Home
Assistant has. Notes such as *Hue group*, *diagnostic*, *disabled* or
*unavailable* explain why a device wasn't suggested. Devices that disappeared
from Home Assistant (renamed, removed) are listed at the top to remove.

After adding devices to Home Assistant, or after an update of an integration,
open *Settings → Devices*, tap *Apply suggestions* again and save. Existing
choices stay; new suggestions are added for you to check.

### How suggestions work

- **Roles** come from the domain, the device class and the integration: a
  `climate` entity becomes a thermostat, a `sensor` with device class
  `temperature` a room temperature, a Sonos `media_player` a speaker, and so on
  (see the table below).
- **Rooms** come first from the **Home Assistant area** of the device or entity,
  then from device and entity names. A name matches a room when it contains the
  room's name (*Kitchen* → your room called Kitchen), or else a word that points
  to a room type (*keuken*, *bedroom*, *bathroom*, *gang*, *garden*, …) when only
  one room has that type. English and Dutch words both work. The area wins over
  names, so a “living room lamp” that sits in the bedroom area goes to the
  bedroom.
- **Two rooms of the same kind** (*Office Sam* and *Office Kim*): give both their
  full name in the floor plan. When the areas have a **floor** in Home Assistant,
  that helps too: a looser match, such as two rooms that are both called
  *Office*, must be on the same floor. If it stays unclear there is no
  suggestion. Devices already linked to the wrong one of the two are listed in
  *Settings → Devices*, with a button to move them.
- **Batteries** are linked to their device and go to the same room.
- A thermostat's own temperature is part of its `climate` entity, so only
  separate sensors become room temperatures.

So: give your devices areas in Home Assistant, and name the rooms in your floor
plan the way those areas are named. Then most suggestions are right.

### Roles

| Role | Home Assistant | In Thuis |
| --- | --- | --- |
| Thermostat | `climate.*` | Dial, modes, heating activity, under Climate and in the room |
| Room temperature, Humidity | `sensor.*` (device class temperature or humidity) | The room's temperature and humidity |
| Battery | `sensor.*` (device class battery) | In the room's device list and *Settings → Batteries* |
| Light | `light.*` | On/off, brightness, colour; room control |
| Scene | `scene.*` | Scene chips in the room and in the quick actions |
| Speaker | `media_player.*` | Music: playback, volume, grouping, queue, library |
| Robot vacuum, Vacuum detail, Vacuum setting, Vacuum map | `vacuum.*`, `sensor.*`/`binary_sensor.*`, `select.*`, `image.*` | The Vacuum section and the robot in 3D |
| Weather forecast | `weather.*` | Home screen, forecast, the sky in 3D |
| Calendar | `calendar.*` | Agenda and month on the home screen |
| Shopping list | `todo.*` | The shopping list widget |
| Train (NS route) | `sensor.*` from the Nederlandse Spoorwegen integration | The trains widget |
| Solar panels: power now | `sensor.*` (device class power) | The solar panels widget and the Energy section |
| Solar panels: total production | `sensor.*` (device class energy, a counter that only goes up) | The solar panels widget: today, in total and the last seven days; the same in the Energy section |
| Solar panels: one panel | `sensor.*` (device class power), e.g. an Envoy's inverters | *Energy → Per panel* |
| Rule | `automation.*` | *Climate → Rules*, with an on/off switch |

## Per kind of device

### Thermostats

Any `climate` entity, for example radiator thermostats through Zigbee2MQTT or
ZHA, or a smart thermostat.

![Climate in the dark theme: every room's temperature and its thermostat, then the thermostats themselves](screenshots/ipad-climate-dark.png)

| Home Assistant | In Thuis |
| --- | --- |
| `temperature` (target) | The dial, kept within `min_temp`/`max_temp` and rounded to `target_temp_step` |
| `current_temperature` | The thermostat's own reading, labelled as such |
| `hvac_modes` | Only the modes the entity lists (off, heat, sometimes auto) |
| `hvac_action` | *Heating* or *Idle* (hidden if not reported), and the warm glow in 3D |
| A battery sensor on the same device | Battery level |

Thuis shows no boiler, valve position or energy figures it doesn't have. Settings
such as a TRV's valve opening limits are configuration, not the live valve
position, and are not shown.

**Room sensors.** A separate temperature sensor in a room becomes that room's
temperature, labelled with its source; without one, the room shows the
thermostat's reading (*measured by the thermostat*). Radiator thermostats measure
close to the radiator and read warm, so a room sensor gives a truer picture.
Thuis only shows it: if your thermostats can regulate on an external sensor
(many Zigbee TRVs can), set that up in Home Assistant, for instance with an
automation that feeds the room sensor's reading to the thermostat and falls back
to its own sensor when the reading gets old.

### Lights

Each lamp is a `light`. Thuis reads `supported_color_modes` and shows only what
the lamp can do: on/off, brightness, colour temperature (within its kelvin
range) and colour. *All lights* and *Room brightness* send one action to every
lamp in the room.

Light groups and Hue room or zone groups are listed but not suggested, so lamps
aren't controlled twice. Scenes (`scene.*`) are suggested for the room their name
or Hue group points to, and appear as chips.

In 3D each room with lamps gets one soft light in the average colour and
brightness of the lamps that are on.

### Solar panels

Choose the sensor with the current power and the one with the **total**
(lifetime) production. For an Enphase Envoy both are suggested; for other
inverters pick them under *All*. With several inverters, choose one total
sensor for each and Thuis adds them up; don't also choose a sensor that already
includes them.

Production per day is worked out from the total, not from the inverter's own
"today" sensor, which some Envoy firmware leaves at zero. It is counted from the
moment you choose the sensor, so the first day is incomplete (*Today, since
14:05*; a striped bar) and earlier days aren't there.

### Energy dashboard

*Energy → Overview* shows what Home Assistant's own **Energy dashboard** knows, per
day, week, month or year: usage, solar production, power from and to the grid,
battery, gas, water, costs and individual devices. Set the dashboard up in Home
Assistant; there is nothing to choose in Thuis, and a meter you add there shows up
here by itself. The numbers come from Home Assistant's long-term statistics, so
they also cover the time before you installed Thuis, and are updated hourly.

Home Assistant's page itself can't be embedded: it refuses to be shown inside
another site, and away from home only Thuis is reachable.

### Speakers and music

Every `media_player` can be chosen as a speaker; Sonos players are suggested.

- **Groups.** One card per group, with a volume slider per speaker and a chip per
  speaker under *Playing in*: a tap adds a speaker to the group
  (`media_player.join`) or takes it out (`media_player.unjoin`); *Everywhere* adds
  every reachable speaker. This works whatever the group plays, including Spotify
  started from the Spotify app. Needs players that support grouping (Sonos does).
- **Playback.** Play/pause, next, previous, shuffle, repeat, mute: only where the
  player's supported features allow.
- **Queue.** For Sonos, Thuis shows and edits the queue (Home Assistant's
  `sonos.get_queue` and friends): play next, add to the end, remove.
- **Favourites.** Sonos favourites from Home Assistant's media browser are listed
  with the library; the server only plays ids it got from that list.
- **Artwork** is fetched by the server (Home Assistant's picture URLs carry
  tokens) and passed on without them.
- A **stereo pair** shows up as one player in Home Assistant, and so in Thuis.

### Spotify

*Spotify* in a player card browses Spotify the way Home Assistant offers it
inside a Sonos player's media browser, and plays a playlist, album or track on
that group (Sonos plays it as a Spotify share link). It needs two links, each
once:

1. **Spotify in the Sonos app**, among its music services.
2. **Spotify in Home Assistant**: create an app at
   [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)
   (any name, *Web API*, redirect URI `https://my.home-assistant.io/redirect/oauth`),
   then in Home Assistant *Settings → Devices & services → Add integration →
   Spotify* with the app's Client ID and secret, and sign in. At the time of
   writing Spotify requires Premium for the account that owns the developer app.

Until then the drawer says Spotify isn't linked yet; grouping works without it.
Thuis shows playlists, recently played, liked songs, albums, artists, podcasts and
top tracks. The server only opens folders and plays items it listed itself. A
failed play usually means Spotify isn't added in the Sonos app.

Lists you never play can be hidden per device (*Edit* below a folder). Spotify's
own generated playlists aren't available to new developer apps; add such a
playlist to *My Sonos* in the Sonos app and it shows under *Sonos favourites*.

Known limit: some Home Assistant versions can't open a playlist's tracks or an
artist's albums (Spotify changed its answers). Thuis then says so; playing the
whole list still works.

**Search.** Home Assistant's Spotify integration can't search, so Thuis asks
Spotify's Web API itself with a Spotify app's key (client credentials: no
account, public music only). Set `spotify_client_id` and `spotify_client_secret`
in the app's configuration (`SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET` on its
own); without them there's no search field. What you find plays through the
Sonos like anything else.

### Robot vacuum (Roborock)

Thuis is modelled on Roborock's own app and uses what the Home Assistant
Roborock integration offers:

| Capability | Home Assistant | Thuis |
| --- | --- | --- |
| Start, pause, stop, dock, locate, fan speed | `vacuum.*` (feature flags) | Shown when the flags are set; suction as named levels |
| Status, errors, progress, area, time, current room | `sensor.*` on the robot and its dock | Status in words, error notices, progress ring. Role *Vacuum detail* |
| Brushes, filter, sensors, dock strainer | `sensor.*_time_left` | *Maintenance*: what's left against Roborock's intervals |
| Water tanks, mop, dust bin | `binary_sensor.*` | *Dock and water*, with a red dot when something needs you |
| Cleaning mode, mop water, mop route | `select.*` | Mode tiles and level pickers, only options the entity lists. Role *Vacuum setting* |
| Totals | `sensor.total_cleaning_*` | *Totals* |
| Room cleaning | `vacuum.clean_area` (Home Assistant 2026.3+), or the older `roborock.get_maps` + `app_segment_clean` | Room chips, or tap rooms in 3D |
| Map | `image.*` (needs the integration's cloud connection) | The robot's own map, and its position in 3D |

Discovery recognises the robot's sensors by the integration's translation key,
not by entity id, so it works whatever language Home Assistant speaks.

**Rooms for the vacuum.** In *Settings → Devices*, under the vacuum, pick for
each room of your plan the Home Assistant area (for `clean_area`; first link the
robot's segments to areas in the vacuum entity's settings in Home Assistant) or
the robot's segment (older route). Names are matched for you where they agree.

**The robot in 3D.** Home Assistant redraws the Roborock map about every 30
seconds while it cleans. The server finds the robot on each new map, and the
route it drove since the last one, and places both on your floor plan: it fits
the map onto your rooms by itself. *Settings → Vacuum in 3D* shows how well it
fits; drag, turn or scale the map there if it doesn't line up, or *Align
automatically* again after the robot has re-mapped the home. The 3D robot drives
each route as it comes in, about half a minute behind.

Roborock's newer models aren't all fully supported by the integration; some
people add them through Matter instead. Thuis uses whatever feature flags Home
Assistant reports and hides the rest.

### Weather

Home Assistant sets up a Met.no forecast for your home during onboarding.
Discovery suggests one weather entity (Met.no first) as *Weather forecast*, for
the whole home. It's read-only.

- The home screen shows the condition and temperature; tap it for the coming
  hours and days (`weather.get_forecasts`).
- The 3D surroundings follow the condition, cloud cover and wind, and the sun's
  position at Home Assistant's home location (Settings → System → General; keep
  it right).
- **In the Netherlands and Belgium** the weather panel also shows rain for the
  next two hours and the rain radar from Buienradar, over the Dutch Kadaster's
  open map (PDOK). The server fetches both, sending only your home location
  rounded to about 1 km. Elsewhere these parts are left out.
- Without a weather entity the sky still follows the sun; nothing about the
  weather is made up.

### Calendars

Thuis shows the calendars Home Assistant has: an *Agenda* widget (what's still to
come today and tomorrow), dots per calendar in the month, and a week agenda when
you tap them. Read-only, through `calendar.get_events`.

- **Apple (iCloud):** create an app-specific password at
  [appleid.apple.com](https://appleid.apple.com), then add Home Assistant's
  **CalDAV** integration with `https://caldav.icloud.com`, your Apple ID and that
  password.
- **Google:** the simplest is the calendar's *secret address in iCal format*
  (Google Calendar → Settings → the calendar → *Integrate calendar*) in Home
  Assistant's **Remote calendar** integration. Home Assistant refreshes those
  daily; Thuis asks for a fresh copy at most every 15 minutes while someone looks.
  If your organisation turned that address off, use the **Google Calendar**
  integration (a Google Cloud project with the Calendar API and an OAuth client;
  read-only access is enough).
- **In Thuis:** under *Calendars* in *Settings → Devices*, tick the calendars to
  show, give each a name and optionally a colour. *In the list on the home
  screen: No* keeps a calendar (work, say) out of the home screen's list; it
  still shows in the week agenda and the month.

### Shopping list

The shopping list widget is Home Assistant's own **Shopping list**
(`todo.shopping_list`; add the integration if you don't have it), or any other
to-do list you choose as *Shopping list* (the first one is shown). Type to add,
tap once bought, and put back what you bought before with one tap. Changes from
Home Assistant's app or voice assistant show up right away.

### Trains (Netherlands)

Home Assistant's **Nederlandse Spoorwegen** integration follows Dutch train
routes; Thuis shows them in a *Trains* widget under the clock.

1. Get a free key at [apiportal.ns.nl](https://apiportal.ns.nl) (subscribe to the
   *Ns-App* product).
2. Add the integration in Home Assistant with that key, and add a route per train
   you take: from, to, optionally via and a fixed time.
3. In *Settings → Devices*, each route's departure sensor is suggested as *Train
   (NS route)*. For a train you take on fixed days, tick those **Days**: the widget
   then shows it only on those days.

Thuis shows the departure (with the planned time struck through when it
differs), minutes late, cancellations, a changed platform, the arrival and the
next train.

### Rules

Schedules, presence, “all off when leaving” and so on belong in Home Assistant
as automations: they keep running when the tablet sleeps. Choose an automation
as **Rule** (discovery suggests every automation) and it shows under *Climate →
Rules* with its name, the description you wrote in Home Assistant, when it last
ran, and a switch (`automation.turn_on`/`turn_off`; it can't be run or edited
from Thuis). Write the description for people: it's what Thuis shows.

If your thermostats also have a schedule of their own, keep them out of their
own *auto* mode while a Home Assistant rule changes the temperature, so the two
don't fight.

## Security model

- Credentials: the Supervisor token in the app, or `HA_TOKEN` on its own. Neither
  leaves the server or appears in logs.
- Only chosen entities are passed on, and only chosen entities with the right role
  can be commanded, after checking their capabilities.
- Pictures are fetched only for chosen speakers (their artwork, and thumbnails
  of library items the server listed) and the chosen vacuum map. Registry and
  discovery data only go to paired devices at home.
- See [ARCHITECTURE.md](ARCHITECTURE.md#security) for pairing, remote access and
  the rest.
