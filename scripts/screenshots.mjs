#!/usr/bin/env node
/**
 * Screenshots of the demo for the documentation (docs/screenshots).
 *
 *   npm run demo                                   # in another terminal
 *   node scripts/screenshots.mjs --url http://localhost:5173/
 *
 * Options:
 *   --url <url>          the running app (default http://localhost:5173/)
 *   --out <dir>          where the PNGs go (default docs/screenshots)
 *   --only <name>        only shots whose name contains this (e.g. phone, editor)
 *   --scale <n>          device pixel ratio (default 2)
 *
 * Uses playwright-core with a local Chromium (CHROMIUM_PATH, the Playwright
 * cache, or Google Chrome). The language and theme are pinned per shot; the
 * demo's clock, weather and devices are whatever the simulation shows.
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const url = arg('url', 'http://localhost:5173/');
const out = resolve(arg('out', 'docs/screenshots'));
const only = arg('only', null);
const scale = Number(arg('scale', '2'));
mkdirSync(out, { recursive: true });

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
      const p = join(cache, dir, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium');
      if (existsSync(p)) return p;
    }
  }
  return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
}

const DEVICES = {
  ipad: { viewport: { width: 1180, height: 820 }, hasTouch: true },
  phone: { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true },
};

// --- helpers --------------------------------------------------------------------------

const MAIN_MENU = { en: 'Main menu', nl: 'Hoofdmenu' };

async function nav(page, label, lang = 'en') {
  await page.getByRole('navigation', { name: MAIN_MENU[lang] }).getByRole('button', { name: label, exact: true }).click();
}

/** Opens a room from its badge in 3D (iPad) or the room list (phone). */
async function openRoom(page, name) {
  await page.getByRole('button', { name: new RegExp(`^${name},`) }).first().click();
}

async function openSettingsGroup(page, title) {
  await nav(page, 'Settings');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: title, exact: true }).first().click();
}

/** Settings → Floor plan → Edit floor plan. */
async function openEditor(page) {
  await openSettingsGroup(page, 'Floor plan');
  await page.getByRole('button', { name: 'Edit floor plan' }).click();
  await page.waitForSelector('.planner', { timeout: 15000 });
  await page.waitForTimeout(900);
}

/** Waits until the 3D view has rendered and its camera and lights have eased in. */
async function settle(page, ms = 2500) {
  await page.waitForSelector('canvas', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

// --- shots ----------------------------------------------------------------------------

/**
 * Each shot loads the app fresh. `device` picks the viewport, `theme` and
 * `lang` the display preferences of that device.
 */
const SHOTS = [
  { name: 'ipad-overview', device: 'ipad', run: async () => {} },
  { name: 'ipad-overview-dark', device: 'ipad', theme: 'dark', run: async () => {} },
  {
    name: 'ipad-room',
    device: 'ipad',
    run: async (page) => {
      await openRoom(page, 'Living room');
      await settle(page, 1800);
    },
  },
  {
    name: 'ipad-first-floor',
    device: 'ipad',
    run: async (page) => {
      await nav(page, 'Lights');
      await page.locator('select.floor-switch__select').selectOption('first');
      await settle(page, 2500);
    },
  },
  {
    name: 'ipad-climate-dark',
    device: 'ipad',
    theme: 'dark',
    run: async (page) => {
      await nav(page, 'Climate');
      await settle(page, 2000);
    },
  },
  {
    name: 'ipad-editor',
    device: 'ipad',
    run: async (page) => {
      await openEditor(page);
    },
  },
  {
    name: 'ipad-editor-room',
    device: 'ipad',
    run: async (page) => {
      await openEditor(page);
      await page.getByRole('tab', { name: 'First floor' }).click();
      await page.waitForTimeout(700);
      // Tap the bedroom (its label on the drawing) so the inspector shows the room.
      const label = page.locator('.planner text.pl-label__name', { hasText: /^Bedroom$/ }).first();
      const box = await label.boundingBox();
      if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height + 30);
      await page.waitForTimeout(700);
    },
  },
  {
    name: 'ipad-devices',
    device: 'ipad',
    run: async (page) => {
      await openSettingsGroup(page, 'Devices');
      await page.waitForSelector('.mapping, .device-row, [class*="mapping"]', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1500);
    },
  },
  {
    name: 'ipad-insights',
    device: 'ipad',
    run: async (page) => {
      await nav(page, 'Insights');
      await page.getByRole('navigation', { name: 'Topics' }).getByRole('button', { name: 'Heating' }).click();
      await page.waitForSelector('.viz svg', { timeout: 15000 });
      await page.waitForTimeout(900);
    },
  },
  {
    name: 'ipad-lights-nl',
    device: 'ipad',
    lang: 'nl',
    run: async (page) => {
      await nav(page, 'Licht', 'nl');
      await settle(page, 2000);
    },
  },
  { name: 'phone-overview', device: 'phone', run: async () => {} },
  {
    name: 'phone-room',
    device: 'phone',
    run: async (page) => {
      await openRoom(page, 'Living room');
      await page.waitForTimeout(1200);
    },
  },
];

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
try {
  for (const shot of SHOTS) {
    if (only && !shot.name.includes(only)) continue;
    const theme = shot.theme ?? 'light';
    const lang = shot.lang ?? 'en';
    const context = await browser.newContext({
      ...DEVICES[shot.device],
      deviceScaleFactor: scale,
      colorScheme: theme,
      locale: lang === 'nl' ? 'nl-NL' : 'en-GB',
      timezoneId: 'Europe/Amsterdam',
    });
    // Language and theme are per device in Thuis (localStorage); pin them before the app starts.
    await context.addInitScript(
      ({ theme, lang }) => {
        localStorage.setItem('thuis.lang', JSON.stringify({ state: { pref: lang }, version: 1 }));
        const prefs = JSON.parse(localStorage.getItem('thuis.prefs') ?? 'null') ?? { state: { quality: 'auto', keepAwake: false, site: null }, version: 1 };
        prefs.state.theme = theme;
        localStorage.setItem('thuis.prefs', JSON.stringify(prefs));
      },
      { theme, lang },
    );
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log(`  [${shot.name}] console error: ${msg.text().slice(0, 160)}`);
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('.panel, .login, .phone', { timeout: 20000 }).catch(() => {});
    await settle(page, shot.device === 'phone' ? 1500 : 4000);
    await shot.run(page);
    await page.waitForTimeout(800);
    const file = join(out, `${shot.name}.png`);
    await page.screenshot({ path: file });
    console.log(`✓ ${file}`);
    await context.close();
  }
} finally {
  await browser.close();
}
