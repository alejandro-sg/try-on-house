import test from 'node:test';
import assert from 'node:assert/strict';
import { browser, delta, json, mock, says, sse } from './mock.mjs';
browser();
const { connect, listModels, testSettings, writeSettings } = await import('../../src/ai/client.js');

/** a sample function talking to a mock with these replies */
async function setup(t, script, settings = {}) {
  const m = await mock(...script); t.after(m.close);
  writeSettings({ provider: 'custom', baseUrl: `${m.url}/v1`, key: 'sk-secret-secret-1234', model: 'm1', ...settings });
  return { ...m, sample: (await connect()).sample };
}
const paint = (execute = () => 'ok') => [{ name: 'paint', description: 'd', inputSchema: { type: 'object', properties: {}, required: ['hex'] }, execute }];
const call = (over = {}) => ({ index: 0, id: 'c1', type: 'function', function: { name: 'paint', arguments: '{"hex":"#fff"}' }, ...over });
const code = (c, more = {}) => (e) => { assert.equal(e.code, c, e.message); assert.ok(!e.message.includes('secret')); for (const [k, v] of Object.entries(more)) assert.equal(e[k], v); return true; };

test('streams text and sends the key', async (t) => {
  const { sample, seen } = await setup(t, [says('Hel', 'lo')]), got = [];
  assert.deepEqual(await sample('hi', { onText: (x) => got.push(x) }), { text: 'Hello', truncated: false });
  assert.deepEqual(got, [{ text: 'Hel', delta: 'Hel' }, { text: 'Hello', delta: 'lo' }]);
  assert.equal(seen[0].url, '/v1/chat/completions');
  assert.equal(seen[0].headers.authorization, 'Bearer sk-secret-secret-1234');
});

test('a server that ignores "stream", CRLF and multi-byte splits', async (t) => {
  const { sample } = await setup(t, [
    json(200, { choices: [{ message: { content: 'whole' }, finish_reason: 'length' }] }),
    (b, q, res) => { const buf = Buffer.from(`: ping\r\n\r\ndata: ${JSON.stringify(delta({ content: 'é€' }, 'stop'))}`); const at = buf.indexOf(0xe2) + 1; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(buf.subarray(0, at)); setTimeout(() => res.end(buf.subarray(at)), 20); },
  ]);
  assert.deepEqual(await sample('hi'), { text: 'whole', truncated: true });
  assert.equal((await sample('hi')).text, 'é€');
});

test('tool loop: split deltas, order, errors, vendor extras', async (t) => {
  const extra_content = { google: { thought_signature: 'SIG' } };
  const { sample, seen } = await setup(t, [
    sse(delta({ content: 'Painting.' }), delta({ tool_calls: [{ index: 0, id: 'a', function: { name: 'paint', arguments: '{"he' }, extra_content }] }), delta({ tool_calls: [{ index: 0, function: { arguments: 'x":"#1"}' } }] }), delta({ tool_calls: [{ index: 1, id: 'b', function: { name: 'paint', arguments: '{"hex":"#2"}' } }] }), delta({}, 'tool_calls'), '[DONE]'),
    says('Done.'),
  ]);
  const ran = [];
  const res = await sample('go', { tools: paint(async ({ hex }) => { ran.push(hex); if (hex === '#2') throw new Error('no such colour'); return 'fine'; }) });
  assert.equal(res.text, 'Painting.\n\nDone.');
  assert.deepEqual(ran, ['#1', '#2']);
  const [, turn, one, two] = seen[1].body.messages;
  assert.deepEqual(turn.tool_calls[0].extra_content, extra_content);
  assert.equal(turn.tool_calls[0].function.arguments, '{"hex":"#1"}');
  assert.deepEqual([one.tool_call_id, one.content, two.tool_call_id, two.content], ['a', 'fine', 'b', 'Error: no such colour']);
});

test('calls without ids or all with index 0 stay apart; bad arguments go back to the model', async (t) => {
  const { sample, seen } = await setup(t, [
    sse(delta({ tool_calls: [call({ id: undefined })] }), delta({ tool_calls: [call({ id: undefined })] }), delta({}, 'stop'), '[DONE]'),
    sse(delta({ tool_calls: [call({ id: 'x' })] }), delta({ tool_calls: [call({ id: 'y' })] }), delta({}, 'tool_calls')),
    sse(delta({ tool_calls: [call({ function: { name: 'paint', arguments: '{"hex":' } }), call({ index: 1, id: 'c2', function: { name: 'paint', arguments: '{}' } }), call({ index: 2, id: 'c3', function: { name: 'nope', arguments: '' } })] }), delta({}, 'tool_calls')),
    says('ok'),
  ]);
  let n = 0; await sample('go', { tools: paint(() => { n++; return ''; }) });
  assert.equal(n, 4);
  const ids = seen[1].body.messages[1].tool_calls.map((c) => c.id);
  assert.equal(new Set(ids).size, 2); assert.ok(ids.every(Boolean));
  const last = seen[3].body.messages.slice(-3).map((m) => m.content);
  assert.match(last[0], /not a valid JSON/); assert.match(last[1], /Missing in the input: hex/); assert.match(last[2], /no tool called/);
  assert.equal(seen[3].body.messages.at(-4).tool_calls[0].function.arguments, '{}');
});

test('the loop is capped, and calls cut off by the length limit do not run', async (t) => {
  const { sample, seen } = await setup(t, [sse(delta({ tool_calls: [call()] }), delta({}, 'tool_calls'))]);
  assert.equal((await sample('go', { tools: paint() })).truncated, true);
  assert.equal(seen.length, 16);
  const two = await setup(t, [sse(delta({ content: 'x', tool_calls: [call()] }), delta({}, 'length'))]);
  assert.deepEqual(await two.sample('go', { tools: paint(() => assert.fail()) }), { text: 'x', truncated: true });
});

test('images are data URLs on the last user message', async (t) => {
  const { sample, seen } = await setup(t, [says('ok')]);
  await sample([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }], { images: [new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })] });
  const m = seen[0].body.messages;
  assert.equal(m[0].content, 'a');
  assert.deepEqual(m[2].content, [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }, { type: 'text', text: 'c' }]);
});

test('leaves out what the server rejects, and remembers', async (t) => {
  const { sample, seen } = await setup(t, [json(400, { error: { message: '"m1" does not support thinking' } }), says('ok')]);
  await sample('x', { modelTier: 'complex' }); await sample('x', { modelTier: 'complex' });
  assert.deepEqual(seen.map((s) => s.body.reasoning_effort), ['high', undefined, undefined]);
});

test('OpenAI: tools go with effort none; models that need the other API say tools_unavailable', async (t) => {
  const no = json(400, { error: { message: "Function tools with reasoning_effort are not supported for m1 in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.", param: 'reasoning_effort' } });
  const a = await setup(t, [no, json(400, { error: { message: "Unsupported value: 'reasoning_effort' does not support 'none' with this model.", param: 'reasoning_effort' } }), no]);
  await assert.rejects(a.sample('x', { tools: paint() }), code('tools_unavailable'));
  assert.deepEqual(a.seen.map((s) => s.body.reasoning_effort), [undefined, 'none', undefined]);
  const b = await setup(t, [says('ok')], { provider: 'openai' });
  await b.sample('x', { tools: paint() });
  assert.equal(b.seen[0].body.reasoning_effort, 'none');
});

test('OpenRouter web search with sources, plugin when the tool is rejected', async (t) => {
  const cite = (url) => ({ type: 'url_citation', url_citation: { url, title: 'T' } });
  const { sample, seen } = await setup(t, [json(400, { error: { message: 'unknown tool type openrouter:web_search' } }), sse(delta({ content: 'a', annotations: [cite('https://a.test/'), cite('http://b.test/'), cite('https://a.test/')] }, 'stop'))], { provider: 'openrouter' });
  assert.deepEqual((await sample('x', { webSearch: true })).sources, [{ url: 'https://a.test/', title: 'T' }]);
  assert.deepEqual(seen[0].body.tools, [{ type: 'openrouter:web_search' }]);
  assert.deepEqual([seen[1].body.tools, seen[1].body.plugins], [undefined, [{ id: 'web' }]]);
  assert.equal(sample.limits().webSearch, true);
  const other = await setup(t, [says('ok')]);
  assert.equal(other.sample.limits().webSearch, false);
  await assert.rejects(other.sample('x', { webSearch: true }), code('tools_unavailable'));
});

test('vendor errors become codes', async (t) => {
  const img = { images: [new Blob(['x'], { type: 'image/png' })] }, tools = { tools: paint() };
  for (const [want, status, message, opts, more] of [
    ['bad_key', 401, 'Incorrect API key provided: sk-secret-secret-1234'],
    ['bad_key', 400, 'API key not valid. Please pass a valid API key.'],
    ['bad_key', 403, 'Forbidden'],
    ['no_credit', 402, 'Insufficient credits'],
    ['no_credit', 429, 'You exceeded your current quota, please check your plan and billing details.', {}, { code: 'insufficient_quota' }],
    ['rate_limited', 429, 'You exceeded your current quota. Please retry in 34s.'],
    ['rate_limited', 429, 'Slow down sk-secret-secret-1234'],
    ['model_missing', 404, 'model "llama-vision" not found, try pulling it first', img],
    ['model_missing', 400, 'No models loaded.'],
    ['unreachable', 404, '404 page not found'],
    ['image_rejected', 404, 'No endpoints found that support image input', img],
    ['tools_unavailable', 400, 'registry.ollama.ai/library/x does not support tools', { ...tools, ...img }],
    ['tools_unavailable', 404, 'No endpoints found that support tool use.', tools],
    ['prompt_too_large', 400, "This model's maximum context length is 8192 tokens"],
    ['prompt_too_large', 413, ''],
    ['refused', 403, 'Your input was flagged by moderation'],
    ['upstream_error', 503, 'overloaded'],
    ['upstream_error', 400, 'Function call is missing a thought_signature', tools],
  ]) {
    const { sample } = await setup(t, [json(status, { error: { message, ...more } })]);
    await assert.rejects(sample('x', opts), code(want), `${status} ${message}`);
  }
});

test('a model without eyes: limits() says so afterwards', async (t) => {
  const images = [new Blob(['x'], { type: 'image/png' })];
  const a = await setup(t, [json(400, { error: { message: 'This model does not support images' } })]);
  assert.equal(a.sample.limits().images.maxCount, 20);
  await assert.rejects(a.sample('x', { images }), code('image_rejected'));
  assert.equal(a.sample.limits().images, null);
  const b = await setup(t, [json(400, { error: { message: 'Does not support image format heic' } })]);
  await assert.rejects(b.sample('x', { images }), code('image_rejected'));
  assert.ok(b.sample.limits().images);
});

test('failures in the middle keep the text', async (t) => {
  const start = delta({ content: 'Half' });
  for (const [want, ...events] of [
    ['rate_limited', start, { error: { code: 429, message: 'slow' } }],
    ['upstream_error', start],
    ['refused', start, delta({}, 'content_filter')],
  ]) await assert.rejects((await setup(t, [sse(...events)])).sample('x'), code(want, { text: 'Half' }));
  await assert.rejects((await setup(t, [says()])).sample('x'), code('empty_completion'));
  await assert.rejects((await setup(t, [(b, q, res) => res.end('<html>hi</html>')])).sample('x'), code('unreachable'));
});

test('stop: while streaming, while a tool runs, and before', async (t) => {
  let closed; const gone = new Promise((r) => { closed = r; });
  const a = await setup(t, [(b, q, res) => { res.on('close', closed); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(delta({ content: 'Half' }))}\n\n`); }]), c = new AbortController();
  await assert.rejects(a.sample('x', { signal: c.signal, onText: () => c.abort() }), code('cancelled', { text: 'Half' }));
  await gone;
  await assert.rejects(a.sample('x', { signal: c.signal }), code('cancelled'));
  const b = await setup(t, [sse(delta({ tool_calls: [call()] }), delta({}, 'tool_calls'))]), d = new AbortController();
  await assert.rejects(b.sample('x', { signal: d.signal, tools: paint(() => { d.abort(); return new Promise(() => {}); }) }), code('cancelled'));
  assert.equal(b.seen.length, 1);
});

test('nothing listening is unreachable', async () => {
  assert.equal((await testSettings({ provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1', model: 'x' })).code, 'unreachable');
  assert.equal((await testSettings({ provider: 'custom', baseUrl: 'ftp://x', model: 'x' })).code, 'unreachable');
  assert.equal((await testSettings({ provider: 'openai', key: '' })).code, 'bad_key');
});

test('sample.json', async (t) => {
  for (const [text, want] of [
    ['{"a":1}', { a: 1 }], ['Here [see below]:\n```json\n{"a":["}"]}\n```\nBye {now}', { a: ['}'] }], ['<think>{"no":1}</think>[{"b":2}] ok', [{ b: 2 }]],
  ]) assert.deepEqual(await (await setup(t, [says(...text)])).sample.json('x'), want);
  for (const text of ['no json', '{"rooms":[{"id":1},{"id":2}', '```json\n{"a":{"b":1},,}\n```']) await assert.rejects((await setup(t, [says(text)])).sample.json('x'), code('invalid_json', { text }));
});

test('hides the thinking of local models', async (t) => {
  const got = [], { sample } = await setup(t, [says('<th', 'ink>hm', 'm</thi', 'nk>\n', 'Hi', ' there')]);
  assert.equal((await sample('x', { onText: (x) => got.push(x.delta) })).text, 'Hi there');
  assert.deepEqual(got, ['Hi', ' there']);
});

test('models: listed, and picked when none is set', async (t) => {
  const list = json(200, { data: [{ id: 'nomic-embed' }, { id: 'models/z' }, { id: 'a' }] });
  const a = await setup(t, [list, list, says('ok')], { provider: 'ollama', model: '' });
  assert.deepEqual(await listModels({ provider: 'ollama', baseUrl: `${a.url}/v1/` }), ['z', 'a']);
  await a.sample('x');
  assert.equal(a.seen[2].body.model, 'z');
});
