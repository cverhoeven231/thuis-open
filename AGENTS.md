# Thuis Open — notes for AI agents

Thuis Open is a home control panel for Home Assistant: a React PWA with a 3D
model of the home that the household draws itself, served by a small Node
server that is the only thing talking to Home Assistant. English and Dutch.

There are two kinds of work an agent does here. Read the part that fits:

- **Setting up a home** (installing Thuis Open for someone, drawing their floor
  plan from a description or a drawing, choosing their devices): follow
  **[docs/AI_SETUP.md](docs/AI_SETUP.md)**. You don't need to change any code
  for that; the `npm run thuis` tool does the work.
- **Changing the code**: the rest of this file.

## Commands

```bash
npm install                 # Node 22 or 24 (.nvmrc: 24)
npm run demo                # simulated house → http://localhost:5173 (no Home Assistant needed)
npm run dev                 # live mode, reads .env (HA_URL, HA_TOKEN, APP_PASSCODE)
npm test                    # vitest: apps/server, then apps/web
npm run typecheck           # shared, server, web and scripts
npm run build               # web → apps/web/dist, server → apps/server/dist/server.mjs
npm run thuis -- --help     # the command line tool (plans, devices, status)
npm run addon               # the Home Assistant app folder (deploy/ha-addon/thuis_open/app)
```

`PORT` (server, default 8099) and `WEB_PORT` (Vite, default 5173) pick the
ports; `DATA_DIR` the data folder. Use your own ports and a temporary
`DATA_DIR` when you run the app next to someone else's, and stop what you
start.

Before you call a change done: `npm run typecheck` and `npm test` pass, and
for anything visible you have looked at it (see "Seeing it" below).

## Map

| Where | What |
| --- | --- |
| `packages/shared/src` | The contract. `protocol.ts` (messages, commands, roles, mapping), `plan.ts` (floor plan model and geometry), `rooms.ts` (room types, suggestions), `demoPlan.ts` (the demo house), `entities.ts` (Home Assistant capability helpers). Change this first, then server and web. |
| `apps/server/src` | Fastify. `home.ts` wires everything: provider (`providers/live.ts` or `providers/demo/*`), mapping, plan, validation, relay. Routes in `routes/*`, plan validation and storage in `plan/*`, auth in `auth/*` + `security.ts`. |
| `apps/web/src` | React 19. `state/` (socket, zustand store with optimistic overlays, hooks), `features/*` (one folder per part: `planner` = floor plan editor, `scene` = 3D, `setup` = first-run card, …), `components/` (shared controls), `i18n/` (texts), `styles/` (plain CSS with tokens). |
| `scripts/` | `dev.mjs`, `build-addon.mjs`, `make-cert.mjs`, `screenshots.mjs`, and `thuis.ts` + `thuis/` (the CLI). |
| `deploy/ha-addon/thuis_open` | The Home Assistant app (add-on). `repository.yaml` at the root makes this repo an app repository. |
| `docs/` | User and developer docs. `docs/schema/*.json` are generated (see below). |
| `examples/plans` | Example plan files (tested). |

Deeper background: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/FLOOR_PLAN.md](docs/FLOOR_PLAN.md), [docs/DESIGN.md](docs/DESIGN.md),
[docs/SETUP.md](docs/SETUP.md).

## Rules that are easy to break

- **Every visible text goes through translations.** `const t = useT()` in
  components, `t()` outside React. Keys live in
  `apps/web/src/i18n/locales/en/<namespace>.ts` (English is the source) and the
  same key in `locales/nl/<namespace>.ts`; `src/__tests__/i18n.test.ts` fails if
  keys or `{placeholders}` differ. Don't edit the `index.ts` files unless you
  add a namespace. Dutch: informal *je*, short and plain. Numbers and dates go
  through `apps/web/src/lib/format.ts` (it follows the language). Server
  messages are short English; the app translates by `CommandError.code`, so
  keep codes stable.
- **Rooms are data, not code.** Room ids come from the user's plan (any
  `PLAN_ID_PATTERN` string). Never hard-code room ids or names; use
  `useRooms()`, `useRoom()`, `useRoomName()` and room *types* (`RoomType`) for
  behaviour. Devices are mapped to room ids; saving a plan clears rooms that
  disappeared from the mapping (`withoutUnknownRooms` in `home.ts`).
- **The plan format is a stored file.** `HomePlan.version` is 1. Changes must
  keep old `plan.json` files loading (`parsePlan` in
  `apps/server/src/plan/schema.ts` drops unknown keys and normalises). If you
  change the schema, regenerate the published JSON Schema:
  `npm run thuis -- schema plan --out docs/schema/plan.schema.json` (and
  `mapping`); a test compares them.
- **Security model.** The browser never talks to Home Assistant; the HA token
  stays on the server. Only mapped entities are relayed, and every command is
  checked against the entity's capabilities (`commands/validate.ts`). Setting
  up (`HOME_ONLY` in `security.ts`) is refused for remote (Tailscale) sessions.
  Mutating requests with an `Origin` header must be same-origin. Don't add a
  generic proxy to Home Assistant.
- **CSP.** `script-src 'self'`, no WebAssembly, no CDNs: no Draco/Meshopt/KTX2
  decoders, no remote fonts or scripts.
- **Demo and live never share data.** `<DATA_DIR>/demo/*` and
  `<DATA_DIR>/live/*` are separate. The demo must keep working without Home
  Assistant and is labelled as simulated in the UI.
- **No personal data.** This is a shareable project: no real names, addresses,
  coordinates or devices of a real home in code, tests, fixtures or docs.
- **Style.** TypeScript strict; small pure functions with a doc comment that
  says *why*; follow the surrounding code. Reuse `components/ui.tsx`,
  `components/Icon.tsx` and the tokens in `styles/tokens.css`; both light and
  dark themes must work. There is no formatter config in the repo: don't run
  Prettier with its defaults over files (it would rewrite quotes and line
  lengths); match the existing style by hand.
- **Versions.** The version in the root `package.json` is the release; keep the
  workspaces' `package.json` versions in step, add a line to
  `deploy/ha-addon/thuis_open/CHANGELOG.md`, and `npm run addon` copies the
  version into the app's `config.yaml`. A GitHub release `v<version>` builds the
  images (`.github/workflows/addon.yml`).

## Seeing it

- `npm run demo` and open the app. Screenshots: `node scripts/screenshots.mjs
  --url http://localhost:5173/ [--only <name>]` (playwright-core with a local
  Chrome; WebGL may need `--use-angle=metal` on macOS or a GPU flag elsewhere).
- The floor plan editor on its own: `http://localhost:5173/planner-dev.html`
  (`?plan=demo|empty|big`, `&theme=dark`, `&lang=nl`).
- A plan without the app: `npm run thuis -- plan preview plan.json --png`.
- Phones get a list layout without 3D; check layouts at 1180×820 (tablet
  landscape), 820×1180 and 393×852.
- In development React's StrictMode logs "Attempted to synchronously unmount a
  root" for the 3D room labels (drei `Html`); that's known and harmless.

## Tests worth knowing

- `apps/server/test/plan.test.ts`: plan API end to end. `cli.test.ts`: the CLI,
  the examples and the published schemas. `e2e.test.ts`: the WebSocket protocol
  against the demo.
- `apps/web/src/__tests__/planner-*.test.ts`: editor logic (room detection,
  wall splitting, round trips through the server's `parsePlan`).
  `sceneModel.test.ts`: the 3D builders. `i18n.test.ts`: translation parity.
