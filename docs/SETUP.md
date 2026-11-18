# Development

## Requirements

- **Node.js 22 or 24** (`.nvmrc` pins 24). The history uses Node's built-in
  `node:sqlite`; on a Node version without it, only the history is off.
- Optional: **Google Chrome or Chromium** for the screenshot script.
- Optional: **OpenSSL** for `npm run cert` (macOS and Linux have it).

```bash
npm install
```

## Run

```bash
npm run demo     # simulated devices, no Home Assistant needed
npm run dev      # live: reads .env (HA_URL, HA_TOKEN, APP_PASSCODE)
```

Open <http://localhost:5173>. Vite serves the app with hot reload and proxies
`/api` (HTTP and WebSocket) to the server, which restarts when its code changes.
`PORT` (server, default 8099) and `WEB_PORT` (Vite, default 5173) choose the
ports, for example `PORT=8200 WEB_PORT=5200 npm run demo`.

Data goes to `./data` (git-ignored; `DATA_DIR` moves it), with demo and live
kept apart: the floor plan, device mapping and history of one never touch the
other.

For live mode, copy `.env.example` to `.env` and fill in `HA_URL` (the address
you open Home Assistant at), `HA_TOKEN` (a long-lived access token from your
Home Assistant profile → Security) and `APP_PASSCODE` (at least six
characters). Without a token the app starts and says Home Assistant isn't set up.

To try a tablet or phone on your network during development, open
`http://<your computer>.local:5173` (without HTTPS there is no service worker;
that's fine for development).

### The floor plan editor on its own

`apps/web/planner-dev.html` is a harness for the editor without the app shell or
a server: saving runs the server's own validation in the browser. With Vite
running (`npm run demo`), open:

```
http://localhost:5173/planner-dev.html?plan=demo
```

Options: `plan=demo|empty|big` (big is about 500 walls, for performance),
`theme=dark`, `lang=nl`, `remote=1` (as if used from outside the home).

## Test and check

```bash
npm test             # server and web (vitest)
npm run typecheck    # shared, server and web
npm run build        # web → apps/web/dist, server → apps/server/dist/server.mjs
npm start            # the built server, serving the built app
```

CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs the same
typecheck, tests and build on every push to `main` and every pull request.

Other scripts:

| Command | |
| --- | --- |
| `npm run addon` | Builds the Home Assistant app folder `deploy/ha-addon/thuis_open/app` (see [DEPLOYMENT.md](DEPLOYMENT.md#building-it-yourself)) |
| `npm run thuis -- --help` | The command line tool: check, preview and upload floor plans, choose devices (see [AI_SETUP.md](AI_SETUP.md)) |
| `npm run cert -- --ip <address>` | A local certificate authority and server certificate for HTTPS (see [DEPLOYMENT.md](DEPLOYMENT.md#https)) |

## Screenshots

The images in [`docs/screenshots`](screenshots) come from the demo, at 2× for a
tablet in landscape (1180 × 820) and a phone (393 × 852):

```bash
npm run demo                                    # in one terminal
node scripts/screenshots.mjs --url http://localhost:5173/
node scripts/screenshots.mjs --only editor      # just the shots whose name contains "editor"
```

The script (`playwright-core` with a local Chrome or Chromium) pins the language
and theme per shot and waits for the 3D view to settle. Look at every image
before committing it; the checked-in ones were also palette-compressed (for
example with pngquant) to keep the repository small.

## Project layout

See [ARCHITECTURE.md](ARCHITECTURE.md) for the whole picture. In short:

- `packages/shared` is the contract: protocol types, the floor plan model
  (`plan.ts`), room types (`rooms.ts`), the demo house (`demoPlan.ts`) and Home
  Assistant capability helpers. Change it first, then server and web.
- `apps/server/src/home.ts` wires the provider (live or demo), the mapping, the
  plan, validation and the relay.
- `apps/web/src/state` holds the socket client, the store with optimistic
  overlays, and selectors. Features live in `apps/web/src/features/*`; the editor
  in `features/planner`, the 3D view in `features/scene`.
- Texts live in `apps/web/src/i18n/locales/{en,nl}/<namespace>.ts`.

## Adding a text

Add the key to the English file of its namespace, then the same key to the
Dutch file; TypeScript and a test check that both languages have the same keys
and placeholders. In components use `const t = useT()` and `t('namespace.key')`;
`{name}` placeholders and plural forms (`one`/`other`, optionally `zero`) are
supported. Format numbers and dates with `lib/format`, which follows the
language.

## Adding a device type

1. Add a role to `EntityRole`, `ENTITY_ROLES` and `ROLE_DOMAINS` in
   `packages/shared/src/protocol.ts` (and command types if it can be controlled).
2. Server: a discovery heuristic (`mapping/discovery.ts`), validation
   (`commands/validate.ts`), execution (`commands/execute.ts`), what the history
   keeps (`history/recorder.ts`), and a demo entity if useful
   (`providers/demo`).
3. Web: the role's name in `settings.roles` (both languages), selectors in
   `state/hooks.ts`, a control in `features/…`, and optionally a badge mode in
   `features/scene/three/RoomBadges.tsx`.
