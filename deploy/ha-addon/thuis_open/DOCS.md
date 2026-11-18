# Thuis Open

A home control panel for Home Assistant with a 3D model of your home that you
draw yourself. Use it on a tablet on the wall, on your phone and in any browser.

## Getting started

1. Set a **passcode** (at least 6 characters) on the Configuration tab and start the app.
2. Open `http://homeassistant.local:8099` on the device you want to use (or the *Thuis* panel in the Home Assistant sidebar) and pair it with the passcode.
3. Follow the setup card on the home screen:
   - **Draw your floor plan** (Settings → Floor plan): draw the walls, put in doors and windows, and tap inside each space to make it a room. More floors can be added with **+**. A photo or scan of your floor plan can go underneath to trace over.
   - **Choose your devices** (Settings → Devices): *Apply suggestions* puts every device in the room whose name matches its Home Assistant area. Check the rooms and roles, and save. Only devices you choose are shown and can be controlled.
4. On a tablet or phone, add it to the home screen (Safari: Share → *Add to Home Screen*; Chrome: ⋮ → *Install app*).

Try it first with **mode: demo**: a simulated two-storey house where nothing real is controlled. Demo and live keep separate settings.

## Configuration

- **passcode** (required, at least 6 characters): pairs each tablet, phone or browser once.
- **mode**: `live` controls your devices through Home Assistant; `demo` uses simulated devices and controls nothing.
- **ssl / certfile / keyfile**: serve HTTPS on port 8099 with a certificate from `/ssl`. Needed for the offline app shell, the update prompt and *Keep the screen on* on iPad and iPhone.
- **remote_access**: use Thuis away from home through Tailscale. Only Thuis joins your tailnet; nothing is opened on your router. Finish the setup at home in Thuis → *Settings → Remote access*.
- **ha_url / ha_token** (optional): use a long-lived token instead of the Supervisor connection.
- **spotify_client_id / spotify_client_secret** (optional): a Spotify app's key, so the music drawer can search Spotify (Home Assistant's Spotify integration can't).

## Network

- Port **8099**: the app for your devices (local network; don't forward it on your router).
- Port 8098: internal, used only by Home Assistant ingress.
- Port 8097: internal (loopback only), used only by Tailscale for remote access.

## Data

Everything lives in the app's `/data` folder: the floor plan (`plan.json` and
tracing images), the device mapping, paired devices and the history database
(about 15–30 MB a year), separately for `live` and `demo`. It is included in
Home Assistant backups; Thuis stops for the few seconds a backup takes.
