// The one door to any AI vendor. See docs/ai.md.
import { AiError } from './errors.js';
import { openaiModels, openaiRunner } from './openai.js';
import { anthropicModels, anthropicRunner } from './anthropic.js';
import { PROVIDERS, providerOf, tidyBase } from './providers.js';
import { findJson, orAbort } from './util.js';

export { PROVIDERS };
const STORE = 'tryon.ai', CODE = 'tryon.ai.code', MAX_IMAGES = 20;

/* ---------- what is stored in this browser ---------- */
const load = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const save = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* private mode: lasts for this visit only */ } };

/** May someone type a key into this page? Only on their own computer: a public website must never ask for one. */
export const ownAI = () => !globalThis.location || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export function readSettings() {
  if (!ownAI()) { save(STORE, null); return null; } // also forgets a key from when the website took them
  try {
    const s = JSON.parse(load(STORE));
    return s && providerOf(s.provider) ? { provider: s.provider, baseUrl: String(s.baseUrl || ''), key: String(s.key || ''), model: String(s.model || '') } : null;
  } catch (e) { return null; }
}
export function writeSettings(s) {
  if (!ownAI()) s = null;
  save(STORE, s && JSON.stringify({ provider: s.provider, baseUrl: s.baseUrl || '', key: s.key || '', model: s.model || '' }));
}
export function setAccessCode(code) { save(CODE, String(code || '').trim()); }

/* ---------- the optional server ---------- */
const here = (path) => new URL(path, globalThis.document ? document.baseURI : location.href).href;
let config;
export function serverConfig() {
  return config || (config = (async () => {
    try {
      const res = await fetch(here('./api/config'), { signal: AbortSignal.timeout(5000) });
      const c = res.ok ? await res.json() : null;
      return c && c.managed === true && ['openai', 'anthropic'].includes(c.kind) ? c : null;
    } catch (e) { return null; }
  })());
}

/* ---------- where requests go ---------- */
function targetOf(settings) {
  const p = settings && providerOf(settings.provider);
  if (!p) return null;
  return { provider: p.id, kind: p.kind, label: p.label, local: p.local, needsKey: p.needsKey, webSearch: p.webSearch, baseUrl: tidyBase(settings.baseUrl || p.baseUrl, p.kind), key: String(settings.key || '').trim(), model: String(settings.model || '').trim() || p.model };
}
function managedTarget(c) {
  return {
    provider: c.provider, kind: c.kind, label: c.label, webSearch: !!c.webSearch, model: c.model, locked: !!c.locked, key: '',
    baseUrl: here(c.kind === 'anthropic' ? './api/ai' : './api/ai/v1'), // the SDK adds /v1/messages itself
    get headers() { const code = load(CODE); return code ? { 'x-access-code': encodeURIComponent(code) } : {}; },
  };
}
function check(to) {
  if (!to || !to.baseUrl) throw new AiError('unreachable', 'The address must start with http:// or https://.');
  if (to.needsKey && !to.key) throw new AiError('bad_key', 'No key is set.');
  if (to.locked && !load(CODE)) throw new AiError('access_code');
}
/** anything fetch or a stream can throw -> AiError */
function tidyError(e, signal) {
  if ((signal && signal.aborted) || (e && e.name === 'AbortError')) return new AiError('cancelled');
  if (e instanceof AiError) return e;
  return new AiError(e instanceof TypeError || (e && e.name === 'TimeoutError') ? 'unreachable' : 'upstream_error');
}
const modelsOf = (to, signal) => (to.kind === 'anthropic' ? anthropicModels(to, signal) : openaiModels(to, signal));

/* ---------- sample ---------- */
function makeSample(to) {
  const run = to.kind === 'anthropic' ? anthropicRunner(to) : openaiRunner(to);
  let sees = true;

  async function sample(input, opts = {}) {
    const { signal } = opts;
    let got = '';
    const onText = (t) => { if (signal && signal.aborted) return; got = t.text; if (opts.onText) opts.onText(t); };
    try {
      if (signal && signal.aborted) throw new AiError('cancelled');
      check(to);
      if (opts.webSearch && !to.webSearch) throw new AiError('tools_unavailable', 'There is no web search with this provider.');
      if (!to.model) to.model = (await modelsOf(to, signal))[0] || '';
      if (!to.model) throw new AiError('model_missing', 'No model is chosen.');
      return await orAbort(run(typeof input === 'string' ? [{ role: 'user', content: input }] : input, { ...opts, onText }), signal);
    } catch (e) {
      const err = tidyError(e, signal);
      if (err.code === 'image_rejected' && /supports? (image|vision)|image input|modalit|(a|expected a) string/i.test(err.message) && !/format|mime|media.?type/i.test(err.message)) sees = false; // the model has no eyes: limits() says so from now on
      if (got) err.text = got;
      throw err;
    }
  }
  sample.json = async (input, opts) => {
    const { text } = await sample(input, opts), value = findJson(text);
    if (value === undefined) throw new AiError('invalid_json', '', text);
    return value;
  };
  sample.limits = () => ({ images: sees ? { maxCount: MAX_IMAGES } : null, modelTiers: ['default', 'complex'], webSearch: !!to.webSearch });
  return sample;
}

/** on their own computer the user's settings win, else the server's, else null */
export async function connect() {
  const mine = targetOf(readSettings()), to = mine && mine.baseUrl ? mine : null;
  const server = to ? null : await serverConfig(), use = to || (server && managedTarget(server));
  return use ? { sample: makeSample(use), label: use.label, model: use.model, managed: !to } : null;
}

export async function listModels(settings) {
  const to = targetOf(settings);
  try { check(to); return await modelsOf(to, AbortSignal.timeout(15000)); } catch (e) { throw tidyError(e); }
}

export async function testSettings(settings) {
  const to = targetOf(settings);
  try {
    if (to) to.maxRetries = 0;
    check(to);
    await makeSample(to)('Reply with the word OK.');
    return { ok: true };
  } catch (e) { return { ok: false, code: e.code, message: e.message }; }
}
