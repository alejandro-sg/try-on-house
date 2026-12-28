// Serves dist/ and, when AI_API_KEY or AI_BASE_URL is set, passes AI requests on so the key stays here.
// No dependencies. Settings: see .env.example.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { providerOf, tidyBase } from '../src/ai/providers.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), squeeze = promisify(gzip);
const MAX_BODY = 30 * 1024 * 1024, PER_MINUTE = 60, WRONG_CODE_COSTS = 6;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const TEXT = /^(text\/|application\/(json|manifest|wasm)|image\/svg)/;

const HEADERS = {
  'content-security-policy': [
    "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "img-src 'self' data: blob:", "font-src 'self'", "media-src 'self' data: blob:",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*", "worker-src 'self' blob:", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
};

/* What a visitor may set in a request; the model and the key are ours. */
const FIELDS = {
  openai: ['messages', 'tools', 'tool_choice', 'stream', 'max_tokens', 'max_completion_tokens', 'reasoning_effort', 'reasoning', 'plugins'],
  anthropic: ['messages', 'system', 'tools', 'tool_choice', 'stream', 'max_tokens', 'output_config', 'thinking', 'cache_control', 'container', 'fallbacks'],
};
const ROUTES = { openai: '/api/ai/v1/chat/completions', anthropic: '/api/ai/v1/messages' };

/** the AI part of the environment, or null when the server only serves files */
export function aiFrom(env) {
  if (!env.AI_API_KEY && !env.AI_BASE_URL) return null;
  const id = env.AI_PROVIDER || (env.AI_BASE_URL ? 'custom' : 'openai'), p = providerOf(id);
  if (!p) throw new Error(`AI_PROVIDER "${id}" is not known.`);
  const base = tidyBase(env.AI_BASE_URL || p.baseUrl, p.kind), model = env.AI_MODEL || p.model;
  if (!base) throw new Error('AI_BASE_URL must be an http or https address.');
  if (!model) throw new Error(`Set AI_MODEL: there is no default model for "${id}".`);
  if (p.needsKey && !env.AI_API_KEY) throw new Error(`Set AI_API_KEY for "${id}".`);
  return { id, kind: p.kind, label: p.label, webSearch: p.webSearch, model, key: env.AI_API_KEY || '', code: env.ACCESS_CODE || '', url: `${base}${p.kind === 'anthropic' ? '/v1/messages' : '/chat/completions'}` };
}

export function createServer(env = process.env, { dist = path.join(ROOT, 'dist') } = {}) {
  const ai = aiFrom(env), files = fileServer(dist), allow = limiter();
  return http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    const url = req.url.split(/[?#]/)[0];
    try {
      if (!url.startsWith('/api/')) return await files(req, res, url);
      res.setHeader('cache-control', 'no-store');
      if (url === '/api/config' && req.method === 'GET') return ai ? json(res, 200, { managed: true, provider: ai.id, label: ai.label, kind: ai.kind, model: ai.model, webSearch: ai.webSearch, locked: !!ai.code }) : json(res, 200, { managed: false });
      if (!ai || url !== ROUTES[ai.kind]) return fail(res, 404, 'not_found', 'There is nothing here.');
      if (req.method !== 'POST') return fail(res, 405, 'method', 'Use POST.');
      return await proxy(req, res, ai, allow);
    } catch (e) {
      if (res.headersSent) res.destroy();
      else fail(res, 500, 'server', 'The server had a problem.');
    }
  });
}

/* ---------- files ---------- */
function fileServer(dist) {
  const zipped = new Map(); // file -> { etag, body }
  return async (req, res, url) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method', 'Use GET.');
    const none = () => fail(res, 404, 'not_found', 'There is no such file.');
    let name; try { name = decodeURIComponent(url); } catch (e) { return none(); }
    if (/[\0\\]|(^|\/)\./.test(name)) return none(); // "..", hidden files, Windows paths
    let file, info;
    try {
      const root = await realpath(dist);
      file = await realpath(path.join(root, name.endsWith('/') ? `${name}index.html` : name));
      if (!file.startsWith(root + path.sep)) return none(); // a link that leads out
      info = await stat(file);
    } catch (e) { return none(); }
    if (!info.isFile()) return none();

    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', etag = `W/"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
    res.setHeader('etag', etag);
    res.setHeader('cache-control', /^chunk-[\w-]+\.js$/.test(path.basename(file)) ? 'public, max-age=31536000, immutable' : 'no-cache'); // only chunks have their hash in the name
    if (TEXT.test(type)) res.setHeader('vary', 'accept-encoding');
    if ((req.headers['if-none-match'] || '').split(/,\s*/).includes(etag)) { res.writeHead(304); return res.end(); }

    let body;
    if (TEXT.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      let z = zipped.get(file);
      if (!z || z.etag !== etag) zipped.set(file, z = { etag, body: await squeeze(await readFile(file)) });
      body = z.body; res.setHeader('content-encoding', 'gzip');
    } else body = await readFile(file);
    res.writeHead(200, { 'content-type': type, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

/* ---------- AI ---------- */
async function proxy(req, res, ai, allow) {
  if (!sameOrigin(req)) return fail(res, 403, 'cross_origin', 'Requests from other sites are not allowed.');
  const ip = req.socket.remoteAddress;
  if (!allow(ip, 1)) return fail(res, 429, 'rate_limit', 'Too many requests. Wait a minute.');
  if (ai.code && !sameCode(req.headers['x-access-code'], ai.code)) { allow(ip, WRONG_CODE_COSTS - 1); return fail(res, 401, 'access_code', 'The access code is missing or wrong.'); }
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return fail(res, 415, 'content_type', 'Send JSON.');

  const raw = await readBody(req);
  if (!raw) return fail(res, 413, 'request_too_large', 'The request is too large.');
  let sent; try { sent = JSON.parse(raw); } catch (e) { sent = null; }
  if (!sent || !Array.isArray(sent.messages)) return fail(res, 400, 'bad_request', 'The request is not valid.');
  const body = { model: ai.model };
  for (const k of FIELDS[ai.kind]) if (k in sent) body[k] = sent[k];
  if (body.fallbacks !== 'default') delete body.fallbacks; // a list could name other models

  const headers = { 'content-type': 'application/json' };
  if (ai.kind === 'anthropic') {
    headers['x-api-key'] = ai.key;
    headers['anthropic-version'] = req.headers['anthropic-version'] || '2023-06-01';
    if (req.headers['anthropic-beta']) headers['anthropic-beta'] = req.headers['anthropic-beta'];
  } else if (ai.key) headers.authorization = `Bearer ${ai.key}`;

  const gone = new AbortController();
  res.on('close', () => gone.abort()); // the visitor pressed Stop or left: stop paying for the answer
  if (res.destroyed) return;
  let up;
  try { up = await fetch(ai.url, { method: 'POST', headers, body: JSON.stringify(body), signal: gone.signal, redirect: 'error' }); } catch (e) {
    if (gone.signal.aborted) return;
    console.error(`AI service unreachable: ${(e.cause && e.cause.code) || e.name}`);
    return fail(res, 502, 'upstream', 'The AI service could not be reached.');
  }
  if (up.status === 401 || up.status === 403) { // may quote the key
    await up.body?.cancel();
    console.error(`The AI service refused AI_API_KEY (${up.status}).`);
    return fail(res, up.status, 'authentication_error', 'The AI service did not accept the key of this server.');
  }
  for (const h of ['content-type', 'retry-after', 'request-id', 'x-should-retry']) if (up.headers.has(h)) res.setHeader(h, up.headers.get(h));
  res.setHeader('x-accel-buffering', 'no'); // nginx would hold the stream back
  res.writeHead(up.status);
  if (!up.body) return res.end();
  await pipeline(Readable.fromWeb(up.body), res).catch(() => res.destroy());
}

/** Browsers send Origin with every POST; without one it is no browser, so no other site is behind it. */
function sameOrigin(req) {
  if (/^(cross-site|same-site)$/.test(req.headers['sec-fetch-site'] || '')) return false;
  if (req.headers.origin === undefined) return true;
  try { return new URL(req.headers.origin).host === req.headers.host; } catch (e) { return false; }
}

const digest = (s) => createHash('sha256').update(s).digest();
function sameCode(sent, code) {
  let s = String(sent || ''); try { s = decodeURIComponent(s); } catch (e) { /* as it came */ }
  return timingSafeEqual(digest(s), digest(code));
}

/** at most PER_MINUTE requests a minute for each address */
function limiter() {
  let used = new Map(), until = 0;
  return (ip, cost) => {
    if (Date.now() > until) { used = new Map(); until = Date.now() + 60000; }
    const n = (used.get(ip) || 0) + cost;
    used.set(ip, n);
    return n <= PER_MINUTE;
  };
}

/** the body as text, or null when it is over the limit */
async function readBody(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) return null;
  const parts = []; let size = 0;
  for await (const p of req.iterator({ destroyOnReturn: false })) { size += p.length; if (size > MAX_BODY) return null; parts.push(p); }
  return Buffer.concat(parts).toString('utf8');
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
/** an error both wire formats understand; the Anthropic SDK must not repeat it. */
function fail(res, status, code, message) {
  res.setHeader('x-should-retry', 'false');
  json(res, status, { type: 'error', error: { type: code, code, message } });
}

const isLoopback = (host) => host === 'localhost' || host === '::1' || /^127\./.test(host);

function main() {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const { HOST = '127.0.0.1', PORT = '4173' } = process.env;
  let server;
  try { server = createServer(); } catch (e) { console.error(e.message); process.exit(1); }
  const ai = aiFrom(process.env);
  if (!ai && process.env.AI_PROVIDER) console.warn('AI_PROVIDER does nothing without AI_API_KEY or AI_BASE_URL.');
  if (ai && ai.key && !ai.code && !isLoopback(HOST)) console.warn('WARNING: anyone who can open this page can use your AI key. Set ACCESS_CODE.');
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Set PORT to another one.` : e.message); process.exit(1); });
  server.listen(Number(PORT), HOST, () => console.log(`Try-on house: http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}  (AI: ${ai ? `${ai.label}, ${ai.model}` : 'each visitor brings their own, or none'})`));
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
