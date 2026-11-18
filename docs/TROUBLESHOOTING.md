# Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| “No connection to Thuis” on start | The app stopped, a wrong address, or the device is offline | Check the app's log in Home Assistant; open `http://<home assistant>:8099/api/health` (`https://` with HTTPS on). It should answer `{"ok":true,…}`. |
| Banner “Last known values … Controls are off until the connection is back” | The app lost its WebSocket, or Thuis lost Home Assistant | It reconnects by itself (also when a tablet wakes). Nothing is sent or queued meanwhile. See *Settings → Home Assistant*. |
| *Access denied* / “Token refused” | Home Assistant rejected the token (a revoked long-lived token, or a typo in `ha_token`) | Fix the token in the app's configuration and restart, or tap *Reconnect*. Thuis doesn't retry by itself, so Home Assistant won't ban it. |
| *Not set up* | Live mode on its own without Home Assistant details | Set `HA_URL` and `HA_TOKEN`, or run it as a Home Assistant app (Supervisor connection). |
| The app won't start; the log asks for a passcode | `passcode` empty or shorter than 6 characters | Set it in the app's configuration. |
| “Too many attempts” when pairing | 5 wrong codes within 15 minutes from this address | Wait, or restart the app. |
| “No floor plan yet” instead of the 3D view | Nothing drawn yet (a live home starts empty) | *Draw floor plan*, or *Settings → Floor plan*. See [FLOOR_PLAN.md](FLOOR_PLAN.md). |
| “The floor plan can only be changed at home” | You're using Thuis remotely (Tailscale) | Edit and save the plan on a device at home. |
| Saving the plan says it wasn't accepted | The server's checks refused it (the details are listed) | Usually something drawn far out or a broken opening; undo the last steps, or fix what the details name. |
| A room isn't in 3D | It has no outline yet | In the editor's room list, *Draw* next to it. |
| *Tap a space* says the space isn't closed | A gap between walls | Zoom in and drag the wall end onto the other wall (it joins), or draw the room corner by corner. |
| “No devices linked yet” | Nothing chosen yet (live mode starts empty on purpose) | *Settings → Devices → Apply suggestions → Save*. |
| Suggestions put devices in the wrong room, or none | Home Assistant areas and room names don't match | Give devices areas in Home Assistant and name your rooms like them, or pick the room by hand. See [HOME_ASSISTANT.md](HOME_ASSISTANT.md#how-suggestions-work). |
| Devices lost their room after editing the plan | A room was deleted (and drawn again as a new room) | Choose their room again in *Settings → Devices*. Redrawing a room (*Draw again*) keeps its devices. |
| A device shows *Unavailable* | Home Assistant reports it `unavailable`: a sleepy Zigbee device, out of range, or its hub offline | Check the device in Home Assistant. Battery devices can take a while to report after a battery change. |
| “… not confirmed” | Home Assistant accepted the action but the device never reported the new value | Often a sleepy Zigbee device. The app shows the real state again; try once more. |
| “… didn't work” | Home Assistant or the server rejected the command (the message says why) | Unsupported features are hidden, so this is usually a device error. |
| A room's temperature says *measured by the thermostat* | No room sensor in that room | Expected. Choose a temperature sensor for the room if there is one. |
| No room cleaning in *Vacuum* | The vacuum supports neither `vacuum.clean_area` nor the Roborock segment route, or no rooms are set | In Home Assistant, link the robot's segments to areas (vacuum entity settings). Then in Thuis: *Settings → Devices → Rooms for the vacuum*. |
| No robot map | No `image.*` map entity chosen as *Vacuum map* | Roborock maps need the integration's cloud connection. |
| The robot isn't in 3D, or in the wrong place | No map chosen, or the map didn't fit the plan by itself | *Settings → Vacuum in 3D* says why. Drag and turn the map there until the walls match, or *Align automatically* after the robot re-mapped the home. |
| The robot lags behind in 3D | Expected: Home Assistant redraws the robot's map about every 30 seconds while it cleans | — |
| A flat plan with a note instead of the 3D view | WebGL isn't available, or the 3D view failed | Everything still works from the room list and the plan. Try *Settings → Display → 3D quality → Efficient*, or reload. |
| 3D feels slow | A high pixel ratio or an old device | *Settings → Display → 3D quality → Efficient* (no shadows, lower resolution), or switch off *Weather and time in 3D*. |
| No rain radar | The home is outside Buienradar's area (roughly the Netherlands and Belgium), or Home Assistant's home location is wrong | Expected outside that area. Otherwise check *Settings → System → General* in Home Assistant. |
| The interface is in the wrong language | *Auto* follows the device's languages | *Settings → Display → Language*: English or Nederlands. Room and device names are your own and aren't translated. |
| No *Add to Home Screen* or no offline start | Not opened in Safari (iPhone, iPad), or no HTTPS | Use Safari on iOS. The service worker (offline start, update prompt) needs HTTPS; see [DEPLOYMENT.md](DEPLOYMENT.md#https). |
| Safari: “This connection is not private” on `https://…:8099` | The local certificate authority isn't trusted on this device, or the server certificate expired | Install `Thuis-CA.cer` and switch it on under *Certificate Trust Settings* ([DEPLOYMENT.md](DEPLOYMENT.md#a-a-local-certificate-no-accounts-no-internet)). Expired: run `npm run cert` again, copy both files to `/ssl`, restart the app. |
| *Keep screen on* is greyed out | The Screen Wake Lock API needs HTTPS (and iPadOS 16.4 or newer) | Use HTTPS, or set auto-lock to *Never*. |
| Changes don't appear after an update | The service worker is waiting | Tap *Update* in the prompt, or close every Thuis window and open it again. |

## Logs and checks

- The app's log: *Settings → Apps → Thuis Open → Log* (*Add-ons* before Home
  Assistant 2026.2). Set `log_level: debug` for details of the Home Assistant
  connection. Tokens and passcodes are never logged.
- `GET /api/health` answers `{ ok, mode, ha, version }` without signing in.
- Demo mode has a fault switch (*Settings → Home Assistant → Simulate a fault*) to
  try a lost connection and failing commands without touching real devices.
