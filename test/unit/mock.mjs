// A local stand-in for an AI vendor. script: one function (body, req, res) per expected request; the last one repeats.
import http from 'node:http';
import { once } from 'node:events';

export async function mock(...script) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let s = ''; for await (const p of req) s += p;
    const body = s ? JSON.parse(s) : null, step = script[Math.min(seen.length, script.length - 1)];
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    step(body, req, res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}

export const json = (status, value) => (b, q, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
export const sse = (...events) => (b, q, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('')); };

/* Chat Completions */
export const delta = (d, finish_reason = null) => ({ choices: [{ index: 0, delta: d, finish_reason }] });
export const says = (...parts) => sse(...parts.map((content) => delta({ content })), delta({}, 'stop'), '[DONE]');

/* Messages API: blocks -> the event stream */
export const claude = (blocks, stop_reason = 'end_turn', more = {}) => (b, q, res) => {
  const ev = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 }, ...more } }];
  blocks.forEach((block, index) => {
    const start = block.type === 'text' ? { type: 'text', text: '' } : block.type === 'tool_use' ? { ...block, input: {} } : block.type === 'thinking' ? { ...block, signature: '' } : block;
    ev.push({ type: 'content_block_start', index, content_block: start });
    if (block.type === 'text') ev.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } });
    if (block.type === 'text') for (const citation of block.citations || []) ev.push({ type: 'content_block_delta', index, delta: { type: 'citations_delta', citation } });
    if (block.type === 'tool_use') ev.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    if (block.type === 'thinking') ev.push({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: block.signature } });
    ev.push({ type: 'content_block_stop', index });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }, { type: 'message_stop' });
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
};

/** the browser parts the client needs */
export function browser(href = 'http://127.0.0.1:1/') {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  globalThis.location = new URL(href);
  return kept;
}
