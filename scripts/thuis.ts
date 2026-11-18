#!/usr/bin/env -S npx tsx
/**
 * `npm run thuis -- <command>`: set up a Thuis Open home from the command
 * line, for people who like terminals and for AI agents. Plan files can be
 * checked and previewed offline; the server commands sign in with the
 * passcode, do one thing and sign out. See docs/AI_SETUP.md.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEMO_PLAN, PLAN_DEFAULTS, PLAN_VERSION, planRooms, type DiscoveryResult, type HomePlan, type Mapping } from '@thuis/shared';
import { mappingJsonSchema } from '../apps/server/src/mapping/schema';
import { planJsonSchema } from '../apps/server/src/plan/schema';
import { withSession, ApiError, type Connection } from './thuis/api';
import { findRooms, previewSvg, reviewMapping, ROOM_ROLES, roomsLost, validatePlan } from './thuis/lib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `Thuis Open command line

  npm run -s thuis -- <command> [options]      (-s keeps npm's own lines out of the output)

Plan files (offline, no server needed)
  plan example [studio|apartment|demo|empty]
                                         Print an example plan (JSON) to start from
  plan validate <plan.json> [--json]     Check a plan as the server would, plus drawing hints
  plan preview <plan.json> [--out f.svg] [--png] [--no-dimensions]
                                         Draw the plan (SVG, or PNG with Chrome) to check it by eye
  plan find-rooms <plan.json> [--json]   Spaces enclosed by walls that have no room yet
  schema <plan|mapping>                  JSON Schema of a plan or a device mapping

Server (set THUIS_URL, default http://localhost:8099, and THUIS_PASSCODE)
  status                                 Mode, Home Assistant connection, plan and devices
  plan pull [--out plan.json]            Download the current plan
  plan push <plan.json> [--yes]          Check and save a plan (replaces the current one). Refuses
                                         when mapped devices would lose their room, unless --yes
  devices list [--json]                  Home Assistant entities with suggested and chosen role/room
  devices suggest [--out mapping.json]   The suggested device mapping, to review and push (a review
                                         of what it couldn't place goes to stderr)
  devices check <mapping.json>           What the server would refuse, and what to look at
  devices pull [--out mapping.json]      Download the current device mapping
  devices push <mapping.json>            Check and save a device mapping (replaces the current one)

Options
  --url <url>      Overrides THUIS_URL
  --json           Machine-readable output
  --out <file>     Write to a file instead of stdout
  --yes            plan push: go ahead even if devices lose their room

Relative paths are taken from the folder you ran npm in. To keep your home's
files out of this repository, work in another folder:
  cd ~/thuis-setup && npm --prefix <path to thuis-open> run -s thuis -- plan validate plan.json

The passcode is read from THUIS_PASSCODE only (never pass it as an argument).
Server commands sign in as "Thuis CLI" and sign out again when done.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string' },
    json: { type: 'boolean', default: false },
    out: { type: 'string' },
    png: { type: 'boolean', default: false },
    yes: { type: 'boolean', default: false },
    'no-dimensions': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const connection = (): Connection => ({
  url: values.url ?? process.env.THUIS_URL ?? 'http://localhost:8099',
  ...(process.env.THUIS_PASSCODE ? { passcode: process.env.THUIS_PASSCODE } : {}),
});

/** npm runs scripts in the repository; paths the user typed are meant from where they ran npm (INIT_CWD). */
const here = (file: string) => resolve(process.env.INIT_CWD ?? process.cwd(), file);

function readJson(file: string | undefined, what: string): unknown {
  if (!file) fail(`Give the ${what} file: e.g. plan.json`);
  try {
    return JSON.parse(readFileSync(here(file), 'utf8'));
  } catch (error) {
    fail(`Can't read ${here(file)}: ${(error as Error).message}`);
  }
}

function output(text: string): void {
  if (values.out) {
    writeFileSync(here(values.out), text.endsWith('\n') ? text : `${text}\n`);
    console.error(`Wrote ${here(values.out)}`);
  } else {
    process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  }
}

/** A refusal inside a signed-in command: thrown (not exited) so the session is still signed out. */
class Refused extends Error {}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

function example(name = 'demo'): HomePlan {
  if (name === 'demo') return DEMO_PLAN;
  if (name === 'studio' || name === 'apartment') return JSON.parse(readFileSync(join(root, `examples/plans/${name}.json`), 'utf8')) as HomePlan;
  if (name === 'empty') {
    return {
      version: PLAN_VERSION,
      northBearing: 0,
      updatedAt: new Date(0).toISOString(),
      floors: [{ id: 'ground', name: 'Ground floor', elevation: 0, height: PLAN_DEFAULTS.ceilingHeight, walls: [], openings: [], rooms: [] }],
    };
  }
  fail(`Unknown example "${name}": studio, apartment, demo or empty`);
}

function findChrome(): string | null {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    join(homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

async function svgToPng(svg: string, file: string): Promise<void> {
  const chrome = findChrome();
  if (!chrome) fail('No Chrome or Chromium found for --png (set CHROMIUM_PATH), or write the SVG and open it in a browser.');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const width = Number(/width="(\d+)"/.exec(svg)?.[1] ?? 1200);
    const height = Number(/height="(\d+)"/.exec(svg)?.[1] ?? 800);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`);
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await browser.close();
  }
}

function printReview(review: ReturnType<typeof reviewMapping>): void {
  if (values.json) {
    output(json({ ok: review.errors.length === 0, ...review }));
    return;
  }
  if (review.errors.length) console.log(`✗ The server would refuse this mapping:\n${review.errors.map((e) => `  - ${e}`).join('\n')}`);
  else console.log('✓ Valid mapping');
  if (review.warnings.length) console.log(`To look at:\n${review.warnings.map((w) => `  - ${w}`).join('\n')}`);
}

function printReport(report: ReturnType<typeof validatePlan>): void {
  if (values.json) {
    output(json({ ok: report.errors.length === 0, errors: report.errors, warnings: report.warnings, summary: report.summary }));
    return;
  }
  if (report.errors.length) {
    console.log(`✗ The server would refuse this plan:\n${report.errors.map((e) => `  - ${e}`).join('\n')}`);
    return;
  }
  console.log('✓ Valid plan');
  for (const s of report.summary) {
    console.log(`  ${s.name} (${s.floor}, level ${s.elevation} m): ${s.walls} walls, ${s.openings} openings, ${s.rooms} rooms, ${s.indoorArea} m² indoors`);
  }
  if (report.warnings.length) console.log(`\nHints:\n${report.warnings.map((w) => `  - ${w}`).join('\n')}`);
}

async function main(): Promise<void> {
  const [group, command, arg] = positionals;
  if (values.help || !group) {
    console.log(HELP);
    return;
  }

  if (group === 'schema') {
    const which = command ?? 'plan';
    if (which === 'plan') return output(json(planJsonSchema()));
    if (which === 'mapping') return output(json(mappingJsonSchema()));
    fail('schema plan or schema mapping');
  }

  if (group === 'plan') {
    switch (command) {
      case 'example':
        return output(json(example(arg)));
      case 'validate': {
        const report = validatePlan(readJson(arg, 'plan'));
        printReport(report);
        if (report.errors.length) process.exit(1);
        return;
      }
      case 'preview': {
        const report = validatePlan(readJson(arg, 'plan'));
        if (!report.plan) {
          printReport(report);
          process.exit(1);
        }
        const svg = previewSvg(report.plan, { dimensions: !values['no-dimensions'] });
        if (values.png) {
          const file = here(values.out ?? arg!.replace(/\.json$/i, '') + '.png');
          await svgToPng(svg, file);
          console.error(`Wrote ${file}`);
          return;
        }
        if (!values.out) values.out = arg!.replace(/\.json$/i, '') + '.svg';
        return output(svg);
      }
      case 'find-rooms': {
        const report = validatePlan(readJson(arg, 'plan'));
        if (!report.plan) {
          printReport(report);
          process.exit(1);
        }
        const spaces = findRooms(report.plan);
        if (values.json) return output(json(spaces));
        if (!spaces.length) return console.log('Every enclosed space already has a room.');
        for (const s of spaces) console.log(`${s.floorId}: ${s.area} m² around [${s.anchor.join(', ')}]\n  polygon ${JSON.stringify(s.polygon)}`);
        return;
      }
      case 'pull':
        return output(json(await withSession(connection(), (call) => call<HomePlan>('GET', '/api/plan'))));
      case 'push': {
        const report = validatePlan(readJson(arg, 'plan'));
        if (!report.plan) {
          printReport(report);
          process.exit(1);
        }
        const next = report.plan;
        const { saved, lost } = await withSession(connection(), async (call) => {
          const lost = roomsLost(await call<Mapping>('GET', '/api/mapping'), next);
          const losing = lost.entities.length + lost.vacuumRooms.length;
          if (losing && !values.yes) {
            const list = lost.entities.map((e) => `  - ${e.entityId} (room ${e.room})`).join('\n');
            throw new Refused(
              `✗ Not saved: ${lost.entities.length} mapped device(s) would lose their room, because these room ids are not in the new plan:\n${list}` +
                (lost.vacuumRooms.length ? `\n  - vacuum rooms: ${lost.vacuumRooms.join(', ')}` : '') +
                `\nKeep the old room ids (rename a room instead of giving it a new id), or run again with --yes.`,
            );
          }
          return { saved: await call<HomePlan>('PUT', '/api/plan', next), lost };
        });
        console.log(`✓ Saved: ${saved.floors.length} floor(s), ${planRooms(saved).length} rooms.`);
        if (lost.entities.length) console.log(`${lost.entities.length} device(s) lost their room: ${lost.entities.map((e) => e.entityId).join(', ')}`);
        if (report.warnings.length) console.log(`Hints:\n${report.warnings.map((w) => `  - ${w}`).join('\n')}`);
        return;
      }
      default:
        fail(`Unknown plan command "${command ?? ''}". Try: npm run thuis -- --help`);
    }
  }

  if (group === 'devices') {
    switch (command) {
      case 'list': {
        const { discovery, mapping, plan } = await withSession(connection(), async (call) => ({
          discovery: await call<DiscoveryResult>('GET', '/api/discovery'),
          mapping: await call<Mapping>('GET', '/api/mapping'),
          plan: await call<HomePlan>('GET', '/api/plan'),
        }));
        const chosen = new Map(mapping.entities.map((e) => [e.entityId, e]));
        const rows = discovery.entities.map((e) => ({
          entityId: e.entityId,
          name: e.name,
          area: e.areaName ?? null,
          suggested: e.suggestedRole ? { role: e.suggestedRole, room: e.suggestedRoom } : null,
          chosen: chosen.has(e.entityId) ? { role: chosen.get(e.entityId)!.role, room: chosen.get(e.entityId)!.room } : null,
          allowedRoles: e.allowedRoles,
        }));
        if (values.json) return output(json({ rooms: planRooms(plan).map((r) => ({ id: r.id, name: r.name, type: r.type, floorId: r.floorId })), entities: rows }));
        console.log(`${rows.length} entities, ${mapping.entities.length} chosen (✓). Rooms: ${planRooms(plan).map((r) => r.id).join(', ') || '(none: push a plan first)'}\n`);
        for (const r of rows) {
          if (!r.suggested && !r.chosen) continue;
          const s = r.suggested ? `${r.suggested.role}${r.suggested.room ? ` @ ${r.suggested.room}` : ''}` : '–';
          const c = r.chosen ? `${r.chosen.role}${r.chosen.room ? ` @ ${r.chosen.room}` : ''}` : '–';
          console.log(`${r.chosen ? '✓' : ' '} ${r.entityId.padEnd(48)} suggested ${s.padEnd(28)} chosen ${c}`);
        }
        const other = rows.filter((r) => !r.suggested && !r.chosen && r.allowedRoles.length);
        if (other.length) console.log(`\nNo suggestion, not chosen (add by hand if wanted):\n${other.map((r) => `  ${r.entityId.padEnd(48)} ${r.allowedRoles.join('/')}${r.area ? `  area: ${r.area}` : ''}`).join('\n')}`);
        console.log('\n--json lists every entity with its Home Assistant area.');
        return;
      }
      case 'suggest': {
        const { discovery, plan } = await withSession(connection(), async (call) => ({
          discovery: await call<DiscoveryResult>('GET', '/api/discovery'),
          plan: await call<HomePlan>('GET', '/api/plan'),
        }));
        output(json(discovery.suggestion));
        // The review goes to stderr, so the mapping on stdout stays clean JSON.
        const review = reviewMapping(discovery.suggestion, { plan, discovery });
        console.error(`\n${discovery.suggestion.entities.length} entities suggested.`);
        if (review.warnings.length) console.error(`Review before pushing:\n${review.warnings.map((w) => `  - ${w}`).join('\n')}`);
        return;
      }
      case 'check': {
        const mapping = readJson(arg, 'mapping');
        const review = await withSession(connection(), async (call) =>
          reviewMapping(mapping, { plan: await call<HomePlan>('GET', '/api/plan'), discovery: await call<DiscoveryResult>('GET', '/api/discovery') }),
        );
        printReview(review);
        if (review.errors.length) process.exit(1);
        return;
      }
      case 'pull':
        return output(json(await withSession(connection(), (call) => call<Mapping>('GET', '/api/mapping'))));
      case 'push': {
        const mapping = readJson(arg, 'mapping');
        const { saved, review } = await withSession(connection(), async (call) => {
          const review = reviewMapping(mapping, { plan: await call<HomePlan>('GET', '/api/plan'), discovery: await call<DiscoveryResult>('GET', '/api/discovery') });
          if (review.errors.length) {
            printReview(review);
            throw new Refused('✗ Not saved.');
          }
          return { saved: await call<Mapping>('PUT', '/api/mapping', mapping), review };
        });
        console.log(`✓ Saved: ${saved.entities.length} devices chosen.`);
        if (review.warnings.length) console.log(`To look at:\n${review.warnings.map((w) => `  - ${w}`).join('\n')}`);
        return;
      }
      default:
        fail(`Unknown devices command "${command ?? ''}". Try: npm run thuis -- --help`);
    }
  }

  if (group === 'status') {
    const conn = connection();
    const status = await withSession(conn, async (call) => {
      const health = await call<{ mode: string; ha: string; version: string }>('GET', '/api/health');
      const plan = await call<HomePlan>('GET', '/api/plan');
      const mapping = await call<Mapping>('GET', '/api/mapping');
      const homeless = mapping.entities.filter((e) => ROOM_ROLES.has(e.role) && (e.room === null || !planRooms(plan).some((r) => r.id === e.room))).length;
      return { url: conn.url, ...health, floors: plan.floors.length, rooms: planRooms(plan).length, devices: mapping.entities.length, devicesWithoutRoom: homeless };
    });
    if (values.json) return output(json(status));
    console.log(`Thuis Open ${status.version} at ${status.url}
  mode:           ${status.mode}
  Home Assistant: ${status.ha}
  floor plan:     ${status.floors} floor(s), ${status.rooms} rooms${status.rooms ? '' : '  → draw or push a plan'}
  devices:        ${status.devices} chosen${status.devices ? '' : '  → devices suggest / push'}${status.devicesWithoutRoom ? `, ${status.devicesWithoutRoom} lights/thermostats/sensors/speakers without a room` : ''}`);
    return;
  }

  fail(`Unknown command "${group}". Try: npm run thuis -- --help`);
}

main().catch((error: unknown) => {
  if (error instanceof Refused) fail(error.message);
  if (error instanceof ApiError) fail(`✗ ${error.message}`);
  fail(`✗ ${(error as Error).stack ?? String(error)}`);
});
