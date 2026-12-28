import test from 'node:test';
import assert from 'node:assert/strict';
import { browser, claude, json, mock } from './mock.mjs';
browser();
const { connect, listModels, testSettings, writeSettings } = await import('../../src/ai/client.js');

async function setup(t, script, settings = {}) {
  const m = await mock(...script); t.after(m.close);
  writeSettings({ provider: 'anthropic', baseUrl: m.url, key: 'sk-ant-secret-secret', model: '', ...settings });
  return { ...m, sample: (await connect()).sample };
}
const text = (s, citations) => ({ type: 'text', text: s, citations });
const use = (id, input) => ({ type: 'tool_use', id, name: 'paint', input });
const think = { type: 'thinking', thinking: '', signature: 'S' };
const tools = [{ name: 'paint', description: 'd', inputSchema: { type: 'object', properties: { hex: { type: 'string' } } }, execute: async ({ hex }) => { if (hex === 'bad') throw new Error('no'); return 'fine'; } }];
const code = (c, t) => (e) => { assert.equal(e.code, c, e.message); assert.ok(!e.message.includes('secret')); assert.equal(e.text, t); return true; };

test('request shape and streaming', async (t) => {
  const { sample, seen } = await setup(t, [claude([think, text('Hello')])]), got = [];
  assert.deepEqual(await sample('hi', { modelTier: 'complex', images: [new Blob(['abc'], { type: 'image/webp' })], onText: (x) => got.push(x) }), { text: 'Hello', truncated: false });
  assert.deepEqual(got, [{ text: 'Hello', delta: 'Hello' }]);
  const { url, headers, body } = seen[0];
  assert.match(url, /^\/v1\/messages/);
  assert.ok([headers['x-api-key'], headers.authorization].join().includes('sk-ant-secret-secret'));
  assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(body.model, 'claude-opus-5-6'); assert.equal(body.stream, true); assert.equal(body.fallbacks, 'default');
  assert.deepEqual(body.output_config, { effort: 'high' }); assert.equal(body.thinking, undefined);
  assert.deepEqual(body.messages[0].content[0], { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'YWJj' } });
});

test('tool loop sends the whole turn back', async (t) => {
  const { sample, seen } = await setup(t, [claude([think, text('Painting.'), use('a', { hex: '#1' }), use('b', { hex: 'bad' })], 'tool_use'), claude([text('Done.')])]);
  assert.equal((await sample('go', { tools })).text, 'Painting.\n\nDone.');
  const [, turn, results] = seen[1].body.messages;
  assert.deepEqual(turn.content.map((b) => b.type), ['thinking', 'text', 'tool_use', 'tool_use']);
  assert.equal(turn.content[0].signature, 'S');
  assert.deepEqual(results.content, [{ type: 'tool_result', tool_use_id: 'a', content: 'fine' }, { type: 'tool_result', tool_use_id: 'b', content: 'Error: no', is_error: true }]);
});

test('after a fallback the declined part is not echoed or run', async (t) => {
  const fallback = { type: 'fallback', from: { model: 'x' }, to: { model: 'y' } };
  const { sample, seen } = await setup(t, [claude([think, text('Pain'), use('old', { hex: 'bad' }), fallback, text('ting.'), use('new', { hex: '#1' })], 'tool_use'), claude([text('Done.')])]);
  assert.equal((await sample('go', { tools })).text, 'Painting.\n\nDone.');
  assert.deepEqual(seen[1].body.messages[1].content.map((b) => b.id || b.type), ['text', 'fallback', 'text', 'new']);
  assert.equal(seen[1].body.messages[2].content.length, 1);
});

test('web search: pause_turn, container, https sources', async (t) => {
  const search = { type: 'server_tool_use', id: 's', name: 'web_search', input: {} };
  const hit = { type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: 'https://a.test/', title: 'A' }, { type: 'web_search_result', url: 'http://b.test/', title: 'B' }] };
  const { sample, seen } = await setup(t, [claude([text('Looking.'), search], 'pause_turn', { container: { id: 'box', expires_at: '' } }), claude([hit, text('Found '), text('it.')])]);
  assert.deepEqual(await sample('x', { webSearch: true }), { text: 'Looking.\n\nFound it.', truncated: false, sources: [{ url: 'https://a.test/', title: 'A' }] });
  assert.equal(seen[0].body.tools[0].type, 'web_search_20260318');
  assert.equal(seen[1].body.container, 'box');
  assert.equal(seen[1].body.messages.length, 2);
});

test('stop reasons', async (t) => {
  const once = async (...a) => (await setup(t, [claude(...a)])).sample('x', { tools });
  assert.deepEqual(await once([text('Half'), use('a', { hex: '#1' })], 'max_tokens'), { text: 'Half', truncated: true });
  await assert.rejects(once([text('Half')], 'refusal'), code('refused', 'Half'));
  await assert.rejects(once([], 'model_context_window_exceeded'), code('prompt_too_large'));
  await assert.rejects(once([], 'schema_enforcement_failed'), code('upstream_error'));
  await assert.rejects(once([]), code('empty_completion'));
});

test('older models: rejected options are left out', async (t) => {
  const no = (message) => json(400, { type: 'error', error: { type: 'invalid_request_error', message } });
  const { sample, seen } = await setup(t, [no('This model does not support the effort parameter.'), no('max_tokens: 64000 > 8192, which is the maximum allowed'), claude([text('ok')])]);
  await sample('x', { modelTier: 'complex' });
  assert.equal(seen.length, 3); assert.equal(seen[2].body.output_config, undefined); assert.equal(seen[2].body.max_tokens, 8192);
});

test('errors', async (t) => {
  for (const [want, status, type, message] of [
    ['bad_key', 401, 'authentication_error', 'invalid x-api-key'], ['no_credit', 400, 'invalid_request_error', 'Your credit balance is too low'],
    ['model_missing', 404, 'not_found_error', 'model: x'], ['prompt_too_large', 400, 'invalid_request_error', 'prompt is too long: 9 tokens > 8 maximum'], ['access_code', 401, 'access_code', ''],
  ]) {
    const m = await setup(t, [json(status, { type: 'error', error: { type, message } })]);
    await assert.rejects(m.sample('x'), code(want));
  }
  const s = await setup(t, [(b, q, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n'); }]);
  await assert.rejects(s.sample('x'), code('upstream_error'));
  assert.equal((await testSettings({ provider: 'anthropic', baseUrl: 'http://127.0.0.1:9', key: 'k' })).code, 'unreachable');
});

test('stop while streaming', async (t) => {
  const c = new AbortController();
  const { sample } = await setup(t, [(b, q, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], usage: {} } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } }]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); }]);
  await assert.rejects(sample('x', { signal: c.signal, onText: () => c.abort() }), code('cancelled', 'Half'));
});

test('lists models', async (t) => {
  const m = await setup(t, [json(200, { data: [{ id: 'claude-a' }, { id: 'claude-b' }], has_more: false })]);
  assert.deepEqual(await listModels({ provider: 'anthropic', baseUrl: `${m.url}/v1`, key: 'k' }), ['claude-a', 'claude-b']);
});
