// Claude through the official SDK, which is loaded only when it is used.
import { AiError, httpError } from './errors.js';
import { MAX_ROUNDS, answer, base64, runTool, tidySources } from './util.js';

const loadSdk = async () => (await import('@anthropic-ai/sdk')).default;

function clientFor(Anthropic, to) {
  // A managed server puts in the real key; the SDK insists on some value.
  return new Anthropic({ apiKey: to.key || 'managed', baseURL: to.baseUrl, defaultHeaders: to.headers, dangerouslyAllowBrowser: true, maxRetries: to.maxRetries === undefined ? 2 : to.maxRetries });
}

/** SDK errors -> ours */
function translate(e, Anthropic, had) {
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('cancelled');
  if (e instanceof Anthropic.APIConnectionError) return new AiError('unreachable');
  if (e instanceof Anthropic.APIError) return httpError(e.status || 500, e.error || {}, had); // without a status it came inside the stream
  return e;
}

export function anthropicRunner(to) {
  // Older models lack some options; what one rejects is left out from then on.
  const quirks = { effort: true, fallbacks: true, search: 'web_search_20260318', maxTokens: 64000 };

  function bodyFor(messages, opts, container) {
    const tools = (opts.tools || []).map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
    return {
      model: to.model, max_tokens: quirks.maxTokens, messages,
      ...(tools.length ? { cache_control: { type: 'ephemeral' } } : {}), // each round of a tool loop sends the same start again
      ...(tools.length || opts.webSearch ? { tools: [...tools, ...(opts.webSearch ? [{ type: quirks.search, name: 'web_search', max_uses: 6 }] : [])] } : {}),
      ...(opts.modelTier === 'complex' && quirks.effort ? { output_config: { effort: 'high' } } : {}),
      ...(quirks.fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}), // a declined request is tried on the model Anthropic recommends
      ...(container ? { container } : {}),
    };
  }
  function adapt(e, body) {
    if (!e || e.status !== 400) return false;
    const m = String(e.message), cap = /max_tokens: \d+ > (\d+)/.exec(m);
    if (cap && Number(cap[1]) < quirks.maxTokens) quirks.maxTokens = Number(cap[1]);
    else if (body.output_config && /effort|output_config/.test(m)) quirks.effort = false;
    else if (body.fallbacks && /fallback/.test(m)) quirks.fallbacks = false;
    else if (/web_search|programmatic|allowed_callers/.test(m) && quirks.search !== 'web_search_20250305') quirks.search = 'web_search_20250305';
    else return false;
    return true;
  }

  async function turn(client, messages, opts, say, container) {
    for (;;) {
      const body = bodyFor(messages, opts, container);
      try {
        const stream = client.beta.messages.stream(body, { signal: opts.signal });
        let before = '';
        stream.on('streamEvent', (ev) => {
          if (ev.type !== 'content_block_start') return;
          const t = ev.content_block.type;
          if (t === 'text' && before && before !== 'text' && before !== 'fallback') say.gap(); // cited text comes in many blocks, a fallback goes on mid-sentence
          before = t;
        });
        stream.on('text', (delta) => say.add(delta));
        return await stream.finalMessage();
      } catch (e) {
        if (!adapt(e, body)) throw e;
      }
    }
  }

  return async function run(input, opts) {
    const say = answer(opts.onText), had = { key: to.key, tools: !!(opts.tools && opts.tools.length), images: !!(opts.images && opts.images.length) };
    const cited = [], found = [];
    let container, ran = 0;
    const done = (truncated) => {
      if (!say.text && !ran) throw new AiError('empty_completion', truncated ? 'It ran out of room before the answer began.' : '');
      return { text: say.text, truncated, ...(opts.webSearch ? { sources: tidySources(cited.length ? cited : found) } : {}) };
    };
    const messages = await withImages(input, opts.images), Anthropic = await loadSdk(), client = clientFor(Anthropic, to);
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const m = await turn(client, messages, opts, say, container);
        if (m.container) container = m.container.id;
        for (const b of m.content) {
          if (b.type === 'text') cited.push(...(b.citations || []));
          if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) found.push(...b.content); // an object there is a search error
        }
        switch (m.stop_reason) {
          case 'refusal': throw new AiError('refused');
          case 'max_tokens': return done(true);
          case 'model_context_window_exceeded': if (!say.text) throw new AiError('prompt_too_large'); return done(true);
          case 'schema_enforcement_failed': throw new AiError('upstream_error', 'The answer did not keep to the asked format.');
          case 'server_timeout': throw new AiError('upstream_error', 'It took too long.');
          case 'pause_turn': messages.push({ role: 'assistant', content: echo(m.content) }); continue; // the server goes on where it stopped
          case 'tool_use': break;
          default: return done(false);
        }
        const content = echo(m.content), results = [];
        for (const b of content) {
          if (b.type !== 'tool_use') continue;
          const out = await runTool(opts.tools, b.name, b.input, opts.signal);
          results.push({ type: 'tool_result', tool_use_id: b.id, content: out.content, ...(out.failed ? { is_error: true } : {}) });
          ran++;
        }
        if (!results.length) return done(false);
        messages.push({ role: 'assistant', content }, { role: 'user', content: results });
        say.gap();
      }
      return done(true);
    } catch (e) {
      throw translate(e, Anthropic, had);
    }
  };
}

/** The turn as it must be sent back: whole, except after a fallback, where the declined model's thinking and calls are left out. */
function echo(content) {
  const at = content.findLastIndex((b) => b.type === 'fallback');
  if (at < 0) return content;
  const answered = new Set(content.map((b) => b.tool_use_id).filter(Boolean));
  return content.filter((b, i) => i >= at || ['text', 'fallback'].includes(b.type) || b.tool_use_id || (b.type === 'server_tool_use' && answered.has(b.id)));
}

async function withImages(input, images) {
  const messages = input.map((m) => ({ role: m.role, content: m.content }));
  if (!images || !images.length) return messages;
  const last = messages[messages.length - 1];
  const parts = await Promise.all(images.map(async (b) => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await base64(b) } })));
  last.content = [...parts, { type: 'text', text: last.content }];
  return messages;
}

export async function anthropicModels(to, signal) {
  const Anthropic = await loadSdk();
  try {
    const ids = [];
    for await (const m of clientFor(Anthropic, to).models.list({}, { signal })) ids.push(m.id);
    return ids;
  } catch (e) { throw translate(e, Anthropic, { key: to.key }); }
}
