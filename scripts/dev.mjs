#!/usr/bin/env node
/**
 * Local development: Thuis server (tsx watch) + Vite dev server.
 *
 *   npm run demo   simulated devices, no Home Assistant needed
 *   npm run dev    live mode, reads HA_URL / HA_TOKEN / APP_PASSCODE from .env
 *
 * PORT (server, default 8099) and WEB_PORT (Vite, default 5173) choose the ports.
 *
 * Open http://localhost:5173 (Vite proxies /api to the server).
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const demo = process.argv.includes('--demo');

function loadDotEnv(file) {
  if (!existsSync(file)) return {};
  const env = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

const fileEnv = loadDotEnv(resolve(root, '.env'));
const port = process.env.PORT ?? fileEnv.PORT ?? '8099';
const webPort = process.env.WEB_PORT ?? fileEnv.WEB_PORT ?? '5173';
const env = {
  ...fileEnv,
  ...process.env,
  PORT: port,
  THUIS_MODE: demo ? 'demo' : (process.env.THUIS_MODE ?? fileEnv.THUIS_MODE ?? 'live'),
  DATA_DIR: process.env.DATA_DIR ?? fileEnv.DATA_DIR ?? resolve(root, 'data'),
  THUIS_BACKEND: `http://localhost:${port}`,
  FORCE_COLOR: '1',
};

if (env.THUIS_MODE === 'live' && !env.HA_TOKEN && !env.SUPERVISOR_TOKEN) {
  console.warn('[dev] Live mode without HA_TOKEN: the app will show "Home Assistant niet ingesteld". Use `npm run demo` to try the demo.');
}

const children = [];
function run(name, color, cmd, args, cwd) {
  const child = spawn(cmd, args, { cwd, env, stdio: ['inherit', 'pipe', 'pipe'] });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) out.write(prefix + line + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}exited with ${code}`);
    shutdown(code ?? 0);
  });
  children.push(child);
}

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
run('server', '33', npx, ['tsx', 'watch', '--clear-screen=false', 'src/index.ts'], resolve(root, 'apps/server'));
run('web', '36', npx, ['vite', '--strictPort', '--port', webPort], resolve(root, 'apps/web'));
console.log(`[dev] ${env.THUIS_MODE} mode → http://localhost:${webPort} (server on :${port})`);
