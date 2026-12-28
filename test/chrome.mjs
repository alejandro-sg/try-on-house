// Finds a Chrome: CHROME_PATH, then the installed Google Chrome as Playwright knows it, then the usual places.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PLACES = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
// WebGL drawn in software, so that the 3D house works on a machine without a graphics card
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export async function launch() {
  const set = process.env.CHROME_PATH;
  const tries = set ? [{ executablePath: set }] : [{ channel: 'chrome' }, ...PLACES.filter(existsSync).map((executablePath) => ({ executablePath }))];
  let last;
  for (const how of tries) {
    try { return await chromium.launch({ ...how, args: ARGS }); } catch (e) { last = e; }
  }
  throw new Error(`No Chrome found. Set CHROME_PATH to a Chrome or Chromium binary.\n${last.message}`);
}
