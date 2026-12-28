// Chat Completions: OpenAI, Gemini, OpenRouter, Ollama, LM Studio and anything that speaks the same format.
import { AiError, httpError } from './errors.js';
import { MAX_ROUNDS, answer, base64, runTool, tidySources } from './util.js';

const headersOf = (to, more) => ({ ...more, ...(to.key ? { authorization: `Bearer ${to.key}` } : {}), ...to.headers });

/** to: { provider, baseUrl, key, model, headers }; returns run(messages, opts) */
export function openaiRunner(to) {
  // What this server turned out not to take, remembered between requests.
  const quirks = { efforts: new Set(), toolsNeedNone: to.provider === 'openai', plugin: false, stream: true };

  function bodyFor(messages, opts) {
    const tools = (opts.tools || []).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
    const body = { model: to.model, messages, ...(quirks.stream ? { stream: true } : {}) };
    // No max_tokens: vendors disagree on its name, and without it all of them allow the model's own maximum.
    // OpenAI takes tools in Chat Completions only with reasoning_effort 'none'.
    const effort = tools.length && quirks.toolsNeedNone ? 'none' : opts.modelTier === 'complex' ? 'high' : '';
    if (quirks.efforts.has(effort)) { /* this model does not know it */ } else if (effort && to.provider === 'openrouter') body.reasoning = { effort };
    else if (effort) body.reasoning_effort = effort;
    if (opts.webSearch && quirks.plugin) body.plugins = [{ id: 'web' }];
    else if (opts.webSearch) tools.push({ type: 'openrouter:web_search' });
    if (tools.length) body.tools = tools;
    return body;
  }

  /** true when the request is worth sending again without what the server just rejected */
  function adapt(status, error, body, had) {
    if (![400, 404, 422, 501].includes(status)) return false;
    const e = (error && error.error) || error || {}, words = `${e.param || ''} ${typeof e === 'string' ? e : e.message || e.detail || ''}`;
    if (had.tools && /reasoning_effort/.test(words) && /tool/i.test(words)) {
      return quirks.toolsNeedNone ? false : (quirks.toolsNeedNone = true);
    }
    if (/web_search/.test(words) && !quirks.plugin && !had.tools) return (quirks.plugin = true);
    const effort = body.reasoning_effort || (body.reasoning && body.reasoning.effort);
    if (effort && /reasoning|effort|think/i.test(words)) { quirks.efforts.add(effort); return true; }
    if (body.stream && /\bstream/i.test(words)) { quirks.stream = false; return true; }
    return false;
  }

  async function post(messages, opts, had) {
    for (;;) {
      const body = bodyFor(messages, opts);
      const res = await fetch(`${to.baseUrl}/chat/completions`, { method: 'POST', headers: headersOf(to, { 'content-type': 'application/json' }), body: JSON.stringify(body), signal: opts.signal });
      if (res.ok) return res;
      const error = await bodyOf(res);
      if (!adapt(res.status, error, body, had)) throw toolsNeedResponses(error, had) || httpError(res.status, error, { key: to.key, ...had });
    }
  }

  return async function run(input, opts) {
    const say = answer(opts.onText), had = { tools: !!(opts.tools && opts.tools.length), images: !!(opts.images && opts.images.length) };
    const messages = await withImages(input, opts.images), sources = [];
    let ran = 0;
    const done = (truncated) => {
      if (!say.text && !ran) throw new AiError('empty_completion', truncated ? 'It ran out of room before the answer began.' : '');
      return { text: say.text, truncated, ...(opts.webSearch ? { sources: tidySources(sources) } : {}) };
    };
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const turn = await readTurn(await post(messages, opts, had), say, round, { key: to.key, ...had });
      sources.push(...turn.sources);
      if (turn.finish === 'content_filter' || turn.refusal) throw new AiError('refused', turn.refusal.slice(0, 240));
      if (turn.finish === 'length') return done(true); // calls in it may be cut off: run none
      if (!turn.calls.length) return done(false);
      messages.push(turn.message);
      for (const c of turn.calls) {
        const out = await runTool(opts.tools, c.name, c.input, opts.signal);
        messages.push({ role: 'tool', tool_call_id: c.id, content: out.content });
        ran++;
      }
      say.gap();
    }
    return done(true);
  };
}

/** OpenAI's newer models take tools only in its other API */
function toolsNeedResponses(error, had) {
  const m = String((error && error.error && error.error.message) || '');
  return had.tools && /tool/i.test(m) && /reasoning_effort|responses/i.test(m) ? new AiError('tools_unavailable') : null;
}

async function bodyOf(res) {
  const text = await res.text().catch(() => '');
  try { const v = JSON.parse(text); return Array.isArray(v) ? v[0] : v; } catch (e) { return { message: /^\s*</.test(text) ? '' : text.slice(0, 500) }; } // Gemini wraps errors in a list
}

async function withImages(input, images) {
  const messages = input.map((m) => ({ role: m.role, content: m.content }));
  if (!images || !images.length) return messages;
  const last = messages[messages.length - 1];
  const parts = await Promise.all(images.map(async (b) => ({ type: 'image_url', image_url: { url: `data:${b.type || 'image/jpeg'};base64,${await base64(b)}` } })));
  last.content = [...parts, { type: 'text', text: last.content }];
  return messages;
}

/** reads one reply, streamed or not */
async function readTurn(res, say, round, had) {
  const calls = [], reasoning = [], sources = [];
  let finish = '', refusal = '', ended = false, thought = '', content = '', chunks = 0;

  const take = (chunk) => {
    if (chunk.error) { const s = Number(chunk.error.code) || 500; throw httpError(s, chunk, had); }
    const choice = chunk.choices && chunk.choices[0];
    if (!choice) return;
    chunks++;
    if (choice.error) throw httpError(Number(choice.error.code) || 500, choice, had);
    const d = choice.delta || choice.message || {};
    const text = typeof d.content === 'string' ? d.content : Array.isArray(d.content) ? d.content.map((p) => p.text || '').join('') : '';
    content += text; say.add(text);
    if (d.refusal) refusal += d.refusal;
    if (typeof d.reasoning_content === 'string') thought += d.reasoning_content;
    for (const r of d.reasoning_details || []) addReasoning(reasoning, r);
    for (const c of d.tool_calls || []) addCall(calls, c);
    for (const a of d.annotations || []) if (a && a.url_citation) sources.push(a.url_citation);
    if (choice.finish_reason) finish = choice.finish_reason;
  };

  let plain = ''; // lines outside the event format: a server that ignored "stream"
  const line = (l) => {
    if (l.startsWith('data:')) {
      const data = l.slice(5).trim();
      if (data === '[DONE]') ended = true;
      else if (data) { let v; try { v = JSON.parse(data); } catch (e) { throw new AiError('upstream_error', 'It sent a broken reply.'); } take(v); }
    } else if (!chunks && l && !/^(:|event:|id:|retry:)/.test(l)) plain += `${l}\n`;
  };
  const reader = res.body.getReader(), utf8 = new TextDecoder();
  try {
    for (let rest = ''; ;) {
      const { done, value } = await reader.read();
      rest += done ? utf8.decode() : utf8.decode(value, { stream: true });
      const lines = rest.split(/\r?\n/);
      rest = done ? '' : lines.pop();
      lines.forEach(line);
      if (done || ended) break;
    }
  } finally { reader.cancel().catch(() => {}); }
  if (!chunks && plain) {
    let whole; try { whole = JSON.parse(plain); } catch (e) { throw new AiError('unreachable', 'What answered at this address is not an AI server.'); }
    take(whole); ended = true;
  }
  if (!ended && !finish) throw new AiError('upstream_error', 'The connection ended early.');

  calls.forEach((c, i) => {
    c.id = c.id || `call_${round}_${i}`;
    try { c.input = c.args.trim() ? JSON.parse(c.args) : {}; } catch (e) { c.input = null; c.args = '{}'; } // some servers choke on broken arguments in the history
  });
  const message = { role: 'assistant', content: content || null, tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' }, ...c.extra })) };
  if (reasoning.length) message.reasoning_details = reasoning; // OpenRouter and DeepSeek want their reasoning back
  else if (thought) message.reasoning_content = thought;
  return { calls, finish, refusal, message, sources };
}

const isWhole = (s) => { try { JSON.parse(s); return true; } catch (e) { return false; } };

/** Pieces of a call share an index. Some servers send whole calls with no index, no id, or index 0 for each. */
function addCall(calls, d) {
  const f = d.function || {}, last = calls[calls.length - 1];
  let c = d.index === undefined || d.index === null ? last : calls.findLast((x) => x.index === d.index);
  if (c && ((d.id && c.id && d.id !== c.id) || (!d.id && f.name && c.name && isWhole(c.args)))) c = null;
  if (c && (d.index === undefined || d.index === null) && d.id && !c.id) c = null;
  if (!c) calls.push(c = { index: d.index, id: '', name: '', args: '', extra: {} });
  if (d.id) c.id = d.id;
  if (f.name && !c.name) c.name = f.name;
  if (f.arguments) c.args += typeof f.arguments === 'string' ? f.arguments : JSON.stringify(f.arguments);
  if (d.extra_content) c.extra.extra_content = d.extra_content; // Gemini's thought signature must go back unchanged
}

function addReasoning(list, r) {
  const last = list[list.length - 1];
  if (!last || last.type !== r.type || last.index !== r.index) { list.push({ ...r }); return; }
  for (const [k, v] of Object.entries(r)) if (v !== null && v !== undefined) last[k] = ['text', 'summary', 'data'].includes(k) && last[k] ? last[k] + v : v;
}

export async function openaiModels(to, signal) {
  const res = await fetch(`${to.baseUrl}/models`, { headers: headersOf(to), signal });
  const body = await bodyOf(res);
  if (!res.ok) throw httpError(res.status, body, { key: to.key });
  const ids = (body.data || body.models || []).map((m) => String(m.id || m.name || '').replace(/^models\//, '')).filter(Boolean);
  if (to.local) return ids.filter((id) => !/embed/i.test(id)); // newest first, as the server lists them
  return ids.filter((id) => !/embed|whisper|tts|dall-e|moderation|image|audio|realtime|transcribe|sora|veo|imagen|lyria/i.test(id)).sort();
}
