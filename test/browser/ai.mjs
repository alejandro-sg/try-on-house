// The two AI flows, against the stand-in model of server.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { serveModel } from './server.mjs';

const FLOOR_PLAN = fileURLToPath(new URL('../files/fixtures/floor plan.png', import.meta.url));
const room = (id, name, type, x, y, w, d) => ({ id, name, type, level: 1, x, y, w, d });
// what a model would answer when asked to draw the house of the floor plan picture
const PLAN = {
  found: 'plan', work: 'x', name: 'Sample cottage', ceiling: 9, front: 's', facing: 'west', roof: { type: 'hip', pitch: 6 },
  rooms: [room('living', 'Living room', 'living', 0, 0, 22, 16), room('kitchen', 'Kitchen', 'kitchen', 22, 0, 18, 16), room('bed1', 'Bedroom 1', 'bedroom', 0, 16, 16, 12), room('bath', 'Bathroom', 'bath', 16, 16, 8, 12), room('bed2', 'Bedroom 2', 'bedroom', 24, 16, 16, 12)],
  openings: [{ kind: 'front', level: 1, at: [8, 0] }, { kind: 'window', level: 1, at: [30, 0], w: 4 }, { kind: 'opening', level: 1, at: [22, 8], w: 5 }, { kind: 'door', level: 1, at: [10, 16] }, { kind: 'door', level: 1, at: [20, 16] }, { kind: 'door', level: 1, at: [30, 16] }],
  pictures: [{ n: 1, level: 1, box: [0.05, 0.05, 0.95, 0.95] }], assumptions: ['The ceiling is assumed to be 9 feet high.'],
};

async function withModel(t, answer, run) {
  const model = await serveModel(answer);
  const settings = { provider: 'custom', baseUrl: `${model.origin}/v1`, key: 'test', model: 'mock' };
  try {
    const page = await t.page({ model: model.origin, store: { 'tryon.ai': settings } });
    await run(page, model);
  } finally { model.close(); }
}

export const aiTests = {
  async 'AI: a public website never asks for a key'(t) {
    const page = await t.page({ host: 'website.localhost', store: { 'tryon.ai': { provider: 'openai', key: 'left over' } } });
    await t.open(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('tryon.ai')), null, 'a stored key was kept');
    assert.equal(await page.locator('#ask-tab').isVisible(), false);
    await page.keyboard.press('/');
    await page.click('#home-btn');
    await page.setInputFiles('#hm-files', FLOOR_PLAN);
    await page.locator('.hm-send a', { hasText: 'How to run it with AI' }).waitFor();
    assert.equal(await page.locator('#hm-words').isVisible(), false);
    assert.equal(await page.locator('input[type="password"], .hm-send button:has-text("Set up AI")').count(), 0);
    await t.shot(page, 'ai-website');
    await page.click('.hm-send button.go');
    await page.locator('.hm-plan').waitFor();
  },

  async 'AI: ask for a change, then undo it'(t) {
    let wall = '';
    const answer = (body) => (body.messages.some((m) => m.role === 'tool') || !body.tools ? { text: 'I painted the walls sage green.' }
      : { tool: 'change', args: { actions: [{ do: 'colour', on: wall, hex: '#7b8f6c' }] } });
    await withModel(t, answer, async (page, model) => {
      await t.open(page);
      wall = await page.evaluate(() => `room:${window.app.actions.rooms()[0].id}:walls`);
      const design = () => page.evaluate(() => JSON.stringify(window.app.state.serialize()));
      const before = await design();
      await page.click('#ask-tab');
      await page.fill('#ask-q', 'Paint the walls sage green');
      await page.click('#ask-go');
      await page.locator('#ask-text', { hasText: 'sage green' }).waitFor();
      await page.locator('#ask-note[aria-busy="false"]').waitFor();
      assert.notEqual(await design(), before, 'the design did not change');
      assert.ok(model.calls.length >= 2, 'the tool result never went back to the model');
      await t.shot(page, 'ai-ask');
      await page.click('#undo');
      assert.equal(await design(), before, 'undo did not take the change back');
    });
  },

  async 'AI: draw my house from a floor plan'(t) {
    const answer = (body) => ({ text: JSON.stringify(/Compare them wall by wall/.test(JSON.stringify(body.messages.at(-1))) ? { ok: true } : PLAN) });
    await withModel(t, answer, async (page, model) => {
      await t.open(page);
      await page.click('#home-btn');
      await page.setInputFiles('#hm-files', FLOOR_PLAN);
      await page.locator('.hm-note', { hasText: 'Ready' }).waitFor();
      await page.click('.hm-send button.go');
      await page.locator('.hm-plan .room').first().waitFor();
      assert.equal(await page.locator('.hm-plan .room').count(), PLAN.rooms.length);
      assert.ok(JSON.stringify(model.calls[0].messages).includes('data:image/'), 'the picture was not sent');
      await t.shot(page, 'ai-plan');
      await t.build(page);
      assert.equal(await page.evaluate(() => window.app.house.manifest.rooms.length), PLAN.rooms.length);
    });
  },
};
