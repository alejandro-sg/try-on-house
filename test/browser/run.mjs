// npm run test:browser [-- --ai] [-- <name filter>]     (npm run build first)
// Drives the built app in dist/ with headless Chrome. Screenshots go to test/out/browser/.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from '../chrome.mjs';
import { serveSite } from './server.mjs';
import { aiTests } from './ai.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dist = `${root}dist`, out = `${root}test/out/browser`;
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const SMALL = { viewport: { width: 1000, height: 640 } }; // a software-drawn picture takes time by the pixel: tests of what the app does use this one
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
const READY = 180000; // the house takes a while to draw with WebGL in software

if (!existsSync(`${dist}/index.html`)) { console.error('dist/ is missing: run "npm run build" first'); process.exit(1); }
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const browser = await launch();

/** what one test works with; `problems` collects everything that must not happen */
function harness(problems) {
  const contexts = [], sites = [];
  const t = {
    /** a page in a fresh profile. store: localStorage set before the first load; model: origin of the mock; host: another name for this computer */
    async page({ device = SMALL, store, model = '', host } = {}) {
      const site = await serveSite(dist, model);
      if (host) site.origin = site.origin.replace('127.0.0.1', host);
      sites.push(site);
      const context = await browser.newContext({ ...device, acceptDownloads: true });
      contexts.push(context);
      context.setDefaultTimeout(60000);
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if ([site.origin, model].includes(url.origin) || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
        problems.push(`request left the test origin: ${url.href}`);
        return route.abort();
      });
      await context.addInitScript(() => addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
      // only on the first load: the app's own changes must survive its reloads
      if (store) await context.addInitScript((s) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, store);
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(`page error: ${e.stack || e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()} ${m.location().url}`); });
      page.url_ = `${site.origin}/`;
      return page;
    },
    async ready(page) {
      await page.waitForFunction(() => document.body.dataset.ready || document.body.dataset.failed, null, { timeout: READY });
      assert.equal(await page.evaluate(() => document.body.dataset.failed || ''), '', 'the app failed to start');
    },
    async open(page) {
      await page.goto(page.url_, { timeout: READY });
      await t.ready(page);
      const hint = page.locator('#hint-ok');
      if (await hint.isVisible()) await hint.click();
    },
    /** click something that reloads the page, and wait for the house to be drawn again */
    async reload(page, act) {
      await Promise.all([page.waitForEvent('load', { timeout: READY }), act()]);
      await t.ready(page);
    },
    /** the editor's Build button; when it has to tidy the rooms first, it wants a second click */
    async build(page) {
      const button = page.getByRole('button', { name: /^(Build|Update) my house$/ }).first();
      await t.reload(page, async () => {
        await button.click();
        await page.waitForTimeout(1000);
        if (await button.isVisible().catch(() => false)) await button.click().catch(() => {});
      });
    },
    async shot(page, name) {
      await page.evaluate(() => window.app?.idle(250));
      await page.screenshot({ path: `${out}/${name}.png`, timeout: 120000 });
    },
    async close(failedName) {
      if (failedName) {
        for (const [i, c] of contexts.entries()) await c.pages()[0]?.screenshot({ path: `${out}/FAIL-${failedName}-${i}.png`, timeout: 60000 }).catch(() => {});
      }
      for (const c of contexts) await c.close();
      for (const s of sites) s.close();
    },
  };
  return t;
}

const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click();
const rooms = (page) => page.evaluate(() => window.app.house.manifest.rooms.length);
const home = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('tray.home')));

async function sample(t, device, name) {
  const page = await t.page({ device });
  await page.goto(page.url_, { timeout: READY });
  await t.ready(page);
  await t.shot(page, `${name}-first`);
  const hint = page.locator('#hint-ok');
  if (await hint.isVisible()) await hint.click();
  assert.ok((await rooms(page)) > 3);
  for (const tab of ['furniture', 'plants', 'lamps', 'time']) await page.click(`#tabs [data-tab="${tab}"]`);
  await t.shot(page, `${name}-time`);
}

/** runs in the page: every change to a built-in piece is committed, then undone, and must leave nothing behind */
async function changeAndUndo() {
  const { app } = window, A = app.actions, parts = app.house.manifest.parts;
  const part = (kind, room) => parts.find((p) => p.kind === kind && (!room || p.room === room));
  const id = (kind, room) => part(kind, room).id;
  const kitchen = part('cooktop').room, bath = part('vanity').room;
  const bedroom = app.house.manifest.rooms.find((r) => r.use === 'bedroom').slug;
  const sink = `b:${kitchen}:sink`, vanity = id('vanity', bath), range = part('cooktop').at;
  const siding = Object.keys(app.house.manifest.surfaces).find((s) => /siding|brick/.test(s));
  const changes = {
    'vase on the counter': [{ do: 'place', item: 'decor_vase_trio', spot: 'on', of: 'counter', room: kitchen }],
    'swap vanity': [{ do: 'swap', id: vanity, item: 'vanity_walnut_48' }],
    'swap window': [{ do: 'swap', id: id('window'), item: 'window_black_picture' }],
    'swap front door': [{ do: 'swap', id: id('door'), item: 'door_shaker' }],
    'swap tub': [{ do: 'swap', id: id('tub'), item: 'tub_freestanding' }],
    'swap sink cabinet': [{ do: 'swap', id: sink, item: 'kit:sinkbase_white_36' }],
    'remove sink cabinet': [{ do: 'remove', id: sink }],
    'move vanity': [{ do: 'move', id: vanity, dx: 0.3 }],
    'another vanity': [{ do: 'remove', id: vanity }, { do: 'place', item: 'vanity_white_36', room: bath }],
    'swap range': [{ do: 'swap', id: id('cooktop'), item: 'kit:range_36' }],
    'sink to the range': [{ do: 'move', id: sink, x: range[0], y: range[1] }],
    'move island': [{ do: 'move', id: id('island'), dx: -0.5 }],
    'take the fridge out': [{ do: 'remove', id: id('fridge') }],
    'fridge out and back': [{ do: 'remove', id: id('fridge') }, { do: 'restore', id: id('fridge') }],
    restyle: [{ do: 'furnish', room: bedroom, style: 'industrial' }],
    'paint cabinets': [{ do: 'colour', surface: `cab:${kitchen}`, hex: '#26413c' }],
    'paint outside': [{ do: 'colour', surface: siding, hex: '#f2efe6' }],
    'built-in niche': [{ do: 'build_in', item: 'niche_shelf', room: bedroom }],
  };
  const state = () => JSON.stringify(app.state.serialize()), base = state(), bad = [];
  app.engine.hold(true); // nothing here looks at the picture until the end
  for (const [name, list] of Object.entries(changes)) {
    try {
      const work = A.workingCopy(), planned = A.plan(list, work);
      if (!planned.ok) { bad.push(`${name}: ${planned.lines.join(' | ')}`); continue; }
      await A.commit(work, name, name);
      await app.items.whenReady();
      await new Promise((ok) => setTimeout(ok, 50));
      if (!app.state.undo() && state() !== base) bad.push(`${name}: undo gave nothing back`);
      if (state() !== base) bad.push(`${name}: undo left a difference`);
    } catch (e) { bad.push(`${name}: ${e.stack}`); }
  }
  app.engine.hold(false);
  await app.idle();
  return bad;
}

const tests = {
  'sample house on a desktop': (t) => sample(t, DESKTOP, 'desktop'),
  'sample house on a phone': (t) => sample(t, PHONE, 'phone'),

  async 'swaps and moves of built-in pieces undo cleanly'(t) {
    const page = await t.page();
    await t.open(page);
    assert.deepEqual(await page.evaluate(changeAndUndo), []);
  },

  async 'draw by hand, build, save, open the file elsewhere, back to the sample'(t) {
    const page = await t.page();
    await t.open(page);
    await page.click('#home-btn');
    await page.locator('.hm-start', { hasText: 'Apartment' }).click();
    await page.locator('.hm-plan .room').first().waitFor();
    const drawn = await page.locator('.hm-plan .room').count();
    await click(page, 'Add room');
    await page.waitForFunction((n) => document.querySelectorAll('.hm-plan .room').length === n, drawn + 1);
    await t.shot(page, 'hand-editor');
    await t.build(page);
    const built = await rooms(page);
    assert.notEqual(await home(page), 'example');
    assert.equal(built, drawn + 1);
    await t.shot(page, 'hand-built');

    await page.click('#home-btn');
    const [download] = await Promise.all([page.waitForEvent('download'), click(page, 'Save this house to a file')]);
    assert.match(download.suggestedFilename(), /\.house\.json$/);
    const file = `${out}/${download.suggestedFilename()}`;
    await download.saveAs(file);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).plan.rooms.length, built);

    const other = await t.page();
    await t.open(other);
    await other.click('#home-btn');
    await t.reload(other, () => other.getByLabel('Open a house file').setInputFiles(file));
    assert.equal(await rooms(other), built);
    await t.shot(other, 'hand-from-file');

    await other.click('#home-btn');
    await t.reload(other, () => click(other, 'Back to the sample house'));
    assert.equal(await home(other), 'example');
  },

  async 'a two-storey plan builds'(t) {
    const plan = JSON.parse(readFileSync(`${root}test/plans/two.json`, 'utf8'));
    const page = await t.page({ store: { 'tray.homes': [{ id: 't', name: plan.name, plan, at: 1 }], 'tray.home': 't' } });
    await t.open(page);
    assert.equal(await home(page), 't', 'fell back to the sample house');
    assert.ok(await page.evaluate(() => window.app.house.manifest.two), 'no upstairs');
    assert.equal(await rooms(page), plan.rooms.length);
    await t.shot(page, 'two-storeys');
  },
};

const args = process.argv.slice(2), ai = args.includes('--ai'), only = args.find((a) => !a.startsWith('--'));
let failed = 0;
for (const [name, test] of Object.entries({ ...tests, ...(ai ? aiTests : {}) })) {
  if (only && !name.includes(only)) continue;
  const problems = [], t = harness(problems), start = Date.now();
  let error = null;
  try { await test(t); } catch (e) { error = e; }
  const bad = error || problems.length;
  await t.close(bad && name.replace(/\W+/g, '-'));
  if (bad) failed++;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${name} (${Math.round((Date.now() - start) / 1000)} s)`);
  if (error) console.log(`     ${error.stack.split('\n').slice(0, 8).join('\n     ')}`);
  for (const p of [...new Set(problems)].slice(0, 8)) console.log(`     ${p.slice(0, 500)}`);
}
if (!ai) console.log('skip the AI flows (add -- --ai)');
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
