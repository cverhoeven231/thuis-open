#!/usr/bin/env node
/**
 * Build the Home Assistant add-on folder:
 *   npm run addon
 * → deploy/ha-addon/thuis_open/ with app/server.mjs and app/web/. Used by the
 *   image workflow (.github/workflows/addon.yml), and for installing a local
 *   build: copy the folder to the local apps folder on Home Assistant OS, then
 *   install it from Settings → Apps → App store → Local apps.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const addon = resolve(root, 'deploy/ha-addon/thuis_open');
const app = resolve(addon, 'app');

function run(cmd, args) {
  console.log(`▸ ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
if (!process.argv.includes('--skip-build')) run(npm, ['run', 'build']);

const serverBundle = resolve(root, 'apps/server/dist/server.mjs');
const webDist = resolve(root, 'apps/web/dist');
if (!existsSync(serverBundle) || !existsSync(resolve(webDist, 'index.html'))) {
  console.error('Build output missing (apps/server/dist/server.mjs or apps/web/dist).');
  process.exit(1);
}

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
// Source maps stay out of the image (they're only useful during development).
const noMaps = (src) => !src.endsWith('.map');
cpSync(resolve(root, 'apps/server/dist'), app, { recursive: true, filter: noMaps });
cpSync(webDist, resolve(app, 'web'), { recursive: true, filter: noMaps });

// Keep the add-on version in step with the project version.
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const configPath = resolve(addon, 'config.yaml');
writeFileSync(configPath, readFileSync(configPath, 'utf8').replace(/^version: .*$/m, `version: "${version}"`));

console.log(`
✓ App (add-on) ready in deploy/ha-addon/thuis_open (version ${version})

To install this local build instead of the published images:
  1. Remove the \`image:\` line from deploy/ha-addon/thuis_open/config.yaml, so Home Assistant
     builds the folder itself.
  2. Copy the folder into Home Assistant's local apps folder (the Samba share app's
     "addons"/"local_apps" share, or: scp -r deploy/ha-addon/thuis_open root@homeassistant.local:/addons/).
  3. Settings → Apps → App store → ⋮ → Check for updates → "Thuis Open" under Local apps.
  4. Install, set a passcode in Configuration, start, then open http://homeassistant.local:8099.
See docs/DEPLOYMENT.md.`);
