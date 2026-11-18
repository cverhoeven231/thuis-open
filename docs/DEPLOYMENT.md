# Installing and running

The easiest way to run Thuis Open is as a **Home Assistant app** (called an
add-on before Home Assistant 2026.2). It then runs next to Home Assistant, gets
its own connection to it through the Supervisor (no token needed), keeps its
data in the app's `/data` folder (part of Home Assistant's backups) and is
updated like any other app.

Apps need Home Assistant OS (or a Supervised install) on a 64-bit ARM
(`aarch64`, such as a Raspberry Pi 4 or 5) or `amd64` machine. On Home
Assistant Container or Core, run Thuis Open on its own instead (see
[Running without the app](#running-without-the-app)).

## Install the app

1. Home Assistant → **Settings → Apps → App store** → **⋮** (top right) →
   **Repositories**, and add:

   ```
   https://github.com/ThomasGertenbach/thuis-open
   ```

   Before 2026.2 this is *Settings → Add-ons → Add-on store*.
2. Find **Thuis Open** in the store (*⋮ → Check for updates* if it doesn't show
   yet) and install it. Home Assistant downloads a ready-made image.
3. On the **Configuration** tab set a **passcode** (at least six characters) and
   save.
4. **Start** it. Turn on *Start on boot* and *Watchdog*; *Show in sidebar* puts
   Thuis in Home Assistant's sidebar too (through ingress, handy for settings).
5. Open `http://homeassistant.local:8099` (or Home Assistant's IP address with
   `:8099`) and pair with the passcode. Then follow the setup card: draw the
   floor plan ([FLOOR_PLAN.md](FLOOR_PLAN.md)) and choose the devices
   ([HOME_ASSISTANT.md](HOME_ASSISTANT.md)).

### Configuration

| Option | Meaning |
| --- | --- |
| `passcode` | Required, at least 6 characters. Pairs each tablet, phone or browser once. |
| `mode` | `live` (your devices) or `demo` (a simulated house; controls nothing). Demo and live keep separate floor plans, device choices and history. |
| `ssl`, `certfile`, `keyfile` | Serve HTTPS on port 8099 with a certificate and key from `/ssl` (defaults `fullchain.pem` and `privkey.pem`). See [HTTPS](#https). |
| `remote_access` | Use Thuis away from home through Tailscale. See [Remote access](#remote-access). |
| `ha_url`, `ha_token` | Optional, together: connect with a long-lived token instead of the Supervisor. |
| `spotify_client_id`, `spotify_client_secret` | Optional, together: a Spotify app's key, so the music drawer can search Spotify ([HOME_ASSISTANT.md](HOME_ASSISTANT.md#spotify)). |
| `log_level` | `info` by default; `debug` for details of the Home Assistant connection. Tokens and passcodes are never logged. |

### Ports

| Port | |
| --- | --- |
| 8099 | The app for your tablets, phones and browsers. Keep it on your home network: **don't forward it on your router.** |
| 8098 | Internal: only for Home Assistant's ingress (the sidebar panel). |
| 8097 | Internal, on the loopback: only for Tailscale, when remote access is on. |

## On a tablet or phone

Thuis Open is a web app you add to the home screen; it then opens full screen
like an app.

- **iPad and iPhone:** open the address in **Safari**, tap **Share → Add to Home
  Screen**, open Thuis from the home screen and pair there. Home screen apps keep
  their own sign-in, so pair in the installed app, not in Safari.
- **Android:** open the address in **Chrome**, then **⋮ → Add to home screen** or
  **Install app**, and pair in the installed app.
- **On the wall:** keep the tablet on its charger and set auto-lock to *Never*
  (or use *Guided Access* on an iPad). *Settings → Display → Keep screen on*
  keeps the screen awake while Thuis is open (it needs HTTPS).

A web app can't run in the background or wake a sleeping tablet. Anything that
must happen on time (heating schedules, lights at sunset) belongs in Home
Assistant automations, which you can then switch on and off from Thuis
([HOME_ASSISTANT.md](HOME_ASSISTANT.md#rules)).

## HTTPS

Thuis works over plain HTTP on your home network. HTTPS adds:

- the **service worker**: the app starts instantly and offline, and offers
  updates;
- **Keep screen on** (the Screen Wake Lock API);
- `Secure` cookies.

Pick one of these.

### A. A local certificate (no accounts, no internet)

`npm run cert` makes a small certificate authority of your own and a server
certificate for Home Assistant, on your computer (Node.js and OpenSSL):

```bash
npm run cert -- --ip <IPv4 address of Home Assistant>
```

- The authority lives in `~/.thuis` (`THUIS_CA_DIR` changes it), never in the
  repository. It carries **name constraints**: it can only vouch for
  `homeassistant.local` (`--host` picks another name) and the /24 network of the
  address you gave, so even a leaked key couldn't impersonate other websites on
  your devices.
- The server certificate is valid for 820 days (Apple accepts at most 825).
  Running the command again reuses the authority and only renews the server
  certificate, so devices keep trusting it.

Then:

1. Copy `~/.thuis/out/thuis.crt` and `~/.thuis/out/thuis.key` into Home
   Assistant's `/ssl` folder (with the *Samba share* app, its `ssl` share; or
   with the *Terminal & SSH* app).
2. Thuis Open → **Configuration**: `ssl` on, `certfile` `thuis.crt`, `keyfile`
   `thuis.key` → **Save** → **Restart**. Port 8099 now speaks HTTPS only; the
   sidebar panel is unaffected.
3. Trust the authority once on every device, with
   `~/.thuis/out/Thuis-CA.cer`:
   - **iPad and iPhone:** send it over (AirDrop or mail), then *Settings →
     Profile Downloaded → Install*, and *Settings → General → About →
     Certificate Trust Settings* → switch on **Thuis lokaal**.
   - **Android:** *Settings → Security → Encryption & credentials → Install a
     certificate → CA certificate* (the menu names differ per phone).
   - **Mac:** double-click it, then in Keychain Access set *When using this
     certificate* to *Always Trust*. **Windows:** install it under *Trusted Root
     Certification Authorities*.
4. Open `https://homeassistant.local:8099` and add it to the home screen. A home
   screen app made from the `http://` address doesn't follow; add it again and
   pair once more.

Renew before the date the command printed: run it again and repeat steps 1–2.

### B. Remote access through Tailscale

With [remote access](#remote-access) on, Thuis gets its own address in your
tailnet, `https://thuis.<tailnet>.ts.net`, with a valid certificate from
Tailscale. Every device that runs Tailscale can use that address, at home too.

### C. Your own domain

If Home Assistant already has a certificate for a domain in `/ssl` (for example
from the *Let's Encrypt* or *DuckDNS* app with a DNS challenge), turn `ssl` on
with the same `certfile` and `keyfile`. The name must resolve to Home Assistant
on your home network (a local DNS entry or your router's hairpin NAT), and your
devices then depend on that DNS. Still **don't open port 8099 on your router.**

### Behind a reverse proxy

When Thuis runs on its own behind a proxy you manage (NGINX, Caddy, …), proxy
HTTP and the WebSocket (`/api/ws`) to port 8099, keep the `Host` header (or set
`X-Forwarded-Host`), and set `TRUST_PROXY=true`, only when the proxy is the only
way in. Thuis refuses changes and WebSocket connections whose `Origin` doesn't
match the host.

## Remote access

Use Thuis away from home through [Tailscale](https://tailscale.com), built into
the app. Nothing is opened on your router, and only Thuis joins your tailnet (as
the machine `thuis`), not Home Assistant.

1. Thuis Open → **Configuration**: turn on **Remote access (Tailscale)**
   (`remote_access`) → **Save** → **Restart**.
2. At home, open Thuis → **Settings → Remote access** and tap **Add Thuis to
   Tailscale**. Sign in (or create a free account) with the account you'll use on
   your phone.
3. In the [Tailscale console → DNS](https://login.tailscale.com/admin/dns): turn
   on MagicDNS and, under *HTTPS Certificates*, *Enable HTTPS*. Thuis carries on
   by itself and shows its address, `https://thuis.<tailnet>.ts.net`.
4. In [Machines](https://login.tailscale.com/admin/machines) → `thuis` → ⋯ →
   **Disable key expiry**, or Thuis drops off the tailnet when its key expires
   (Thuis warns before that).
5. On the phone: install the Tailscale app and sign in with the same account.
   Open the address, add it to the home screen (give it its own name, say
   “Thuis away”: it's a separate app from the one at home), open it and pair.

Remotely you can use everything in the home (lights, heating, music, the
vacuum, Insights), but not set Thuis up: the floor plan, choosing devices, Home
Assistant settings, the history download and other devices' sessions only work
at home, and the server refuses them remotely. A blue *Remote* label shows when
a device is used from outside. Phones paired remotely are listed under
*Settings → Remote access* at home, where you can sign them out. For a lost
phone, also remove it in the Tailscale console.

Tailscale's state (the machine key) is in `/data/tailscale`, so it's part of the
backups. Its logs aren't uploaded (`--no-logs-no-support`).

## Updates

New versions come as releases. Home Assistant shows an update for Thuis Open
like for any other app; the changelog is on the app's page (from
[`CHANGELOG.md`](../deploy/ha-addon/thuis_open/CHANGELOG.md)). Install it, and
open tablets and phones show *“There's a new version of Thuis.”* with
**Update** (over HTTPS, where the service worker runs). A tablet on the wall
updates itself after three minutes without anyone touching it, never in the
middle of something.

The floor plan, device choices, paired devices and history stay through
updates, and are part of Home Assistant's backups (see [DATA.md](DATA.md)).

## Building it yourself

Instead of the ready-made images you can build the app on Home Assistant from
the source, for example to try a change:

```bash
npm install
npm run addon      # builds the web app and the server into deploy/ha-addon/thuis_open/app
```

1. Remove the `image:` line from `deploy/ha-addon/thuis_open/config.yaml`, so
   Home Assistant builds the folder itself (with `Dockerfile` and `build.yaml`).
2. Copy the `thuis_open` folder into Home Assistant's local apps folder: the
   *Samba share* app's `addons` share (called `local_apps` in newer versions),
   or `scp -r deploy/ha-addon/thuis_open root@homeassistant.local:/addons/`
   with the *Terminal & SSH* app.
3. **Settings → Apps → App store → ⋮ → Check for updates**: **Thuis Open**
   appears under the local apps. Install it (the first build takes a minute or
   two) and configure it as above.

To update a local build, run `npm run addon` again, copy the folder over the old
one, and use *Rebuild* on the app's page (or raise the version in
`package.json` first and use *Update*). The image needs only Node.js from
Alpine: no `npm install` on Home Assistant and no native modules.

## Publishing your own fork

The repository is a Home Assistant app repository: `repository.yaml` at the
root, the app in `deploy/ha-addon/thuis_open`, and
[`.github/workflows/addon.yml`](../.github/workflows/addon.yml) building the
images. To publish a fork:

1. Point `repository.yaml` (`url`) and `deploy/ha-addon/thuis_open/config.yaml`
   (`url`, and `image: ghcr.io/<your account>/thuis-open-{arch}`) at your fork.
2. For a release, raise `version` in `package.json` and in `config.yaml`
   (`npm run addon` copies it over), add an entry to the app's `CHANGELOG.md`,
   commit and push.
3. Publish a GitHub release with the tag `v<version>`. The workflow tests, builds
   the `aarch64` and `amd64` images and pushes them to the GitHub container
   registry, tagged with the version and `latest`.
4. The first time only: make both packages public (GitHub → your profile →
   **Packages** → `thuis-open-aarch64` / `thuis-open-amd64` → *Package settings →
   Change visibility*), or Home Assistant can't download them.

Home Assistant reads the version from `config.yaml` on the default branch, so it
offers the update as soon as you push. Publish the release right away: until
the images are built (a few minutes), installing that version fails.

## Running without the app

Any machine with Node.js 22 or newer that can reach Home Assistant can run Thuis
Open on its own, for example next to Home Assistant Container:

```bash
npm install && npm run build
cp .env.example .env     # set HA_URL, HA_TOKEN and APP_PASSCODE
set -a && . ./.env && set +a
node apps/server/dist/server.mjs
```

Or the demo, without Home Assistant: `THUIS_MODE=demo node apps/server/dist/server.mjs`.
Put the data directory somewhere that is backed up.

### Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `THUIS_MODE` | `live` | `live` or `demo` |
| `HA_URL`, `HA_TOKEN` | – | Together. Without them, the app uses the Supervisor's connection (`SUPERVISOR_TOKEN`, set by Home Assistant) |
| `APP_PASSCODE` | – | Required in live mode (at least 6 characters). In demo mode, leaving it out turns pairing off |
| `PORT` / `HOST` | `8099` / `0.0.0.0` | App, API and WebSocket |
| `DATA_DIR` | `./data` | See below |
| `WEB_DIST` | `apps/web/dist` | The built web app |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | – | Together: serve HTTPS directly |
| `COOKIE_SECURE` | `auto` | `auto` (when the request is HTTPS), `true` or `false` |
| `TRUST_PROXY` | `false` | Honour `X-Forwarded-*` from a reverse proxy |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | – | Together: search Spotify |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `INGRESS_PORT` | – | An extra plain-HTTP listener for Home Assistant ingress (the app uses 8098) |
| `INGRESS` | `false` | Trust the Supervisor's proxy on the main port (only without `INGRESS_PORT`) |
| `REMOTE_PORT`, `TAILSCALE_SOCKET`, `REMOTE_HOSTNAME` | – | Remote access; set by the app when `remote_access` is on |

The data directory holds `sessions.json` (paired devices), a `cache` folder
(map tiles for the rain radar), and per mode (`live/`, `demo/`): `plan.json`
and `plan-images/` (the floor plan), `mapping.json` (the chosen devices),
`history.sqlite` and `vacuum-map.json` (where the robot's map lies on the plan).
