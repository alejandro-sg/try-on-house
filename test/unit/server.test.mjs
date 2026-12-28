import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browser, claude, json, mock, says } from './mock.mjs';
import { aiFrom, createServer } from '../../server/server.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'house-')), dist = path.join(dir, 'dist');
mkdirSync(path.join(dist, 'data'), { recursive: true });
for (const [f, s] of [['index.html', '<p>home'], ['app.js', 'x'.repeat(5000)], ['chunk-AB12.js', '1'], ['a.wasm', '0'], ['b.webp', '0'], ['c.woff2', '0'], ['d.mjs', '1'], ['.env', 'K'], ['../secret.txt', 'S']]) writeFileSync(path.join(dist, f), s);
symlinkSync(path.join(dir, 'secret.txt'), path.join(dist, 'link.txt'));
test.after(() => rmSync(dir, { recursive: true }));

async function start(t, env = {}) {
  const s = createServer(env, { dist }); s.listen(0, '127.0.0.1'); await once(s, 'listening');
  t.after(() => { s.closeAllConnections(); s.close(); });
  return `http://127.0.0.1:${s.address().port}`;
}
/** fetch tidies "..", this does not */
const raw = (base, p, headers = {}) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: new URL(base).port, path: p, headers }, (r) => { let n = ''; r.on('data', (d) => { n += d; }).on('end', () => ok({ status: r.statusCode, headers: r.headers, body: n })); }).on('error', no));
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const ASK = { messages: [{ role: 'user', content: 'hi' }] };

test('files: types, headers, cache, gzip', async (t) => {
  const base = await start(t);
  const home = await raw(base, '/');
  assert.equal(home.body, '<p>home');
  assert.match(home.headers['content-security-policy'], /script-src 'self' 'wasm-unsafe-eval';/);
  assert.equal(home.headers['x-content-type-options'], 'nosniff');
  for (const [f, type] of [['a.wasm', 'application/wasm'], ['b.webp', 'image/webp'], ['c.woff2', 'font/woff2'], ['d.mjs', 'text/javascript; charset=utf-8']]) assert.equal((await raw(base, `/${f}`)).headers['content-type'], type);
  assert.match((await raw(base, '/chunk-AB12.js')).headers['cache-control'], /immutable/);
  const app = await raw(base, '/app.js?v=1', { 'accept-encoding': 'gzip, br' });
  assert.equal(app.headers['cache-control'], 'no-cache'); assert.equal(app.headers['content-encoding'], 'gzip'); assert.ok(app.headers['content-length'] < 200);
  assert.equal((await fetch(`${base}/app.js`).then((r) => r.text())).length, 5000);
  assert.equal((await raw(base, '/app.js', { 'if-none-match': app.headers.etag })).status, 304);
  assert.equal((await raw(base, '/b.webp', { 'accept-encoding': 'gzip' })).headers['content-encoding'], undefined);
});

test('files: nothing outside dist', async (t) => {
  const base = await start(t);
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/data/..%5c..%5csecret.txt', '/link.txt', '/.env', '/%00', '/%', '/data', '/data/', '//etc/passwd', '/nope']) assert.equal((await raw(base, p)).status, 404, p);
  assert.equal((await fetch(`${base}/app.js`, { method: 'PUT' })).status, 405);
  assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { managed: false });
  assert.equal((await post(`${base}/api/ai/v1/messages`, ASK)).status, 404);
});

test('proxy: forces the model, adds the key, keeps visitor headers and fields out', async (t) => {
  const up = await mock(says('Hi')); t.after(up.close);
  const base = await start(t, { AI_BASE_URL: `${up.url}/v1/`, AI_API_KEY: 'real', AI_MODEL: 'mine', AI_PROVIDER: 'custom' });
  assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { managed: true, provider: 'custom', label: 'Other (OpenAI-compatible)', kind: 'openai', model: 'mine', webSearch: false, locked: false });
  const res = await post(`${base}/api/ai/v1/chat/completions`, { ...ASK, model: 'dear', models: ['dear'], stream: true }, { authorization: 'Bearer theirs', cookie: 'a=b', origin: base });
  assert.match(await res.text(), /Hi/); assert.equal(res.headers.get('content-type'), 'text/event-stream');
  assert.deepEqual(up.seen[0].body, { model: 'mine', ...ASK, stream: true });
  assert.equal(up.seen[0].url, '/v1/chat/completions'); assert.equal(up.seen[0].headers.authorization, 'Bearer real'); assert.equal(up.seen[0].headers.cookie, undefined);
  assert.equal((await post(`${base}/api/ai/v1/messages`, ASK)).status, 404);
});

test('proxy: turns away other sites, wrong codes, bad and huge bodies, floods', async (t) => {
  const up = await mock(says('Hi')); t.after(up.close);
  const env = { AI_BASE_URL: up.url, AI_MODEL: 'm' }, base = await start(t, env), url = `${base}/api/ai/v1/chat/completions`;
  for (const h of [{ origin: 'https://evil.test' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await post(url, ASK, h)).status, 403);
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await post(url, ASK, { 'content-type': 'text/plain' })).status, 415);
  for (const b of ['{', '[]', '{}']) assert.equal((await post(url, b)).status, 400);
  assert.equal((await post(url, 'x'.repeat(31 * 1024 * 1024))).status, 413);
  assert.equal(up.seen.length, 0);
  const all = await Promise.all(Array.from({ length: 70 }, () => post(url, ASK).then((r) => r.status)));
  assert.ok(all.includes(200) && all.includes(429));

  const locked = `${await start(t, { ...env, ACCESS_CODE: 'open sésame' })}/api/ai/v1/chat/completions`;
  assert.equal((await post(locked, ASK, { 'x-access-code': encodeURIComponent('open sésame') })).status, 200);
  for (let i = 0; i < 9; i++) assert.equal((await post(locked, ASK, { 'x-access-code': 'guess' })).status, 401);
  assert.equal((await post(locked, ASK, { 'x-access-code': 'guess' })).status, 401);
  assert.equal((await post(locked, ASK, { 'x-access-code': 'guess' })).status, 429);
});

test('proxy: a visitor who leaves stops the request; a refused key is not quoted', async (t) => {
  let left; const gone = new Promise((r) => { left = r; });
  const up = await mock((b, q, res) => { res.on('close', left); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: {}\n\n'); }, json(401, { error: { message: 'Incorrect API key: real' } })); t.after(up.close);
  const url = `${await start(t, { AI_BASE_URL: up.url, AI_MODEL: 'm', AI_API_KEY: 'real' })}/api/ai/v1/chat/completions`, c = new AbortController();
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ASK), signal: c.signal });
  await res.body.getReader().read(); c.abort(); await gone;
  const no = await post(url, ASK); assert.equal(no.status, 401); assert.ok(!(await no.text()).includes('real'));
});

test('settings', () => {
  assert.equal(aiFrom({}), null);
  assert.equal(aiFrom({ AI_API_KEY: 'k' }).id, 'openai');
  assert.equal(aiFrom({ AI_API_KEY: 'k', AI_PROVIDER: 'anthropic' }).url, 'https://api.anthropic.com/v1/messages');
  for (const env of [{ AI_API_KEY: 'k', AI_PROVIDER: 'x' }, { AI_BASE_URL: 'http://h' }, { AI_BASE_URL: 'http://h', AI_PROVIDER: 'openai' }]) assert.throws(() => aiFrom(env));
});

test('browser client through the managed server, with an access code', async (t) => {
  const up = await mock(claude([{ type: 'text', text: 'Hello' }])); t.after(up.close);
  const base = await start(t, { AI_PROVIDER: 'anthropic', AI_API_KEY: 'real', AI_BASE_URL: up.url, ACCESS_CODE: 'pässword' });
  browser(`${base}/index.html`);
  const { connect, readSettings, serverConfig, setAccessCode, writeSettings } = await import('../../src/ai/client.js');
  const c = await connect();
  assert.deepEqual([c.label, c.model, c.managed, (await serverConfig()).locked], ['Anthropic (Claude)', 'claude-opus-5-6', true, true]);
  await assert.rejects(c.sample('x'), { code: 'access_code' });
  setAccessCode('wrong'); await assert.rejects(c.sample('x'), { code: 'access_code' });
  setAccessCode('pässword'); assert.equal((await c.sample('x')).text, 'Hello');
  assert.equal(up.seen.length, 1);
  assert.equal(up.seen[0].headers['x-api-key'], 'real'); assert.match(up.seen[0].headers['anthropic-beta'], /fallback/); assert.equal(up.seen[0].body.fallbacks, 'default');
  writeSettings({ provider: 'ollama', model: 'x' });
  assert.deepEqual(readSettings(), { provider: 'ollama', baseUrl: '', key: '', model: 'x' });
  assert.equal((await connect()).managed, false);
  writeSettings(null); assert.equal(readSettings(), null);
});

test('a public website never keeps or uses a key', async (t) => {
  const base = await start(t, {}); browser(`${base}/index.html`);
  const { connect, ownAI, readSettings, writeSettings } = await import('../../src/ai/client.js');
  const own = { provider: 'openai', baseUrl: '', key: 'sk-x', model: '' };
  writeSettings(own); assert.equal(ownAI(), true); assert.deepEqual(readSettings(), own);
  globalThis.location = new URL('https://example.com/app/index.html');
  assert.equal(ownAI(), false); assert.equal(readSettings(), null);
  globalThis.location = new URL(`${base}/index.html`); assert.equal(readSettings(), null, 'the stored key is gone');
  globalThis.location = new URL('https://example.com/app/index.html'); writeSettings(own);
  globalThis.location = new URL(`${base}/index.html`); assert.equal(readSettings(), null);
});
