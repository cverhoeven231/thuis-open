#!/usr/bin/env node
/**
 * Your own version as a Home Assistant app repository:
 *   npm run addon && node scripts/build-ha-repo.mjs <folder> <version>
 *
 * Fills <folder> with repository.yaml and the built app. Without the `image:`
 * line Home Assistant builds the app itself, so nothing has to be published to
 * a container registry. Home Assistant offers an update whenever the version
 * differs from the installed one, so every publication needs its own. Used by
 * .github/workflows/eigen-versie.yml.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'deploy/ha-addon/thuis_open');
const [out, version] = process.argv.slice(2);
if (!out || !/^\d+(\.\d+)+$/.test(version ?? '')) {
  console.error('Usage: node scripts/build-ha-repo.mjs <folder> <version, e.g. 0.1.0.12>');
  process.exit(1);
}
if (!existsSync(resolve(source, 'app/server.mjs')) || !existsSync(resolve(source, 'app/web/index.html'))) {
  console.error('Run `npm run addon` first.');
  process.exit(1);
}

const app = resolve(out, 'thuis_open');
mkdirSync(out, { recursive: true });
cpSync(source, app, { recursive: true });
const config = readFileSync(resolve(source, 'config.yaml'), 'utf8')
  .replace(/^# Prebuilt images.*\n/m, '')
  .replace(/^image: .*\n/m, '')
  .replace(/^name: .*$/m, 'name: Thuis Open (eigen versie)')
  .replace(/^version: .*$/m, `version: "${version}"`);
writeFileSync(resolve(app, 'config.yaml'), config);
cpSync(resolve(root, 'LICENSE'), resolve(out, 'LICENSE'));
writeFileSync(resolve(out, 'repository.yaml'), 'name: Thuis Open (eigen versie)\n');
console.log(`✓ Home Assistant app repository in ${resolve(out)} (version ${version})`);
