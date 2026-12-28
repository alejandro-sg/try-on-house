// The two servers of the browser tests: dist/ under a strict Content-Security-Policy, and a stand-in for an OpenAI-compatible model.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** `connect` is one more origin the page may talk to (the model mock) */
export function serveSite(root, connect = '') {
  const csp = `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; worker-src 'none'; connect-src 'self' ${connect}; font-src 'self'; base-uri 'none'; form-action 'none'`;
  return listen((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-security-policy': csp });
    res.end(readFileSync(file));
  });
}

/** `answer(body)` returns { text } or { tool, args }. Calls are kept in .calls */
export async function serveModel(answer) {
  const calls = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const server = await listen(async (req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method !== 'POST' || !req.url.endsWith('/v1/chat/completions')) { res.writeHead(404, cors); return res.end(); }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push(body);
    const { text, tool, args } = answer(body);
    const call = tool && { index: 0, id: `call_${calls.length}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } };
    const message = { role: 'assistant', content: text || null, ...(call ? { tool_calls: [call] } : {}) };
    const finish_reason = call ? 'tool_calls' : 'stop';
    const reply = { id: 'mock', model: body.model, created: 0 };
    if (!body.stream) {
      res.writeHead(200, { ...cors, 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ...reply, object: 'chat.completion', choices: [{ index: 0, message, finish_reason }] }));
    }
    res.writeHead(200, { ...cors, 'content-type': 'text/event-stream' });
    for (const choice of [{ delta: message, finish_reason: null }, { delta: {}, finish_reason }]) {
      res.write(`data: ${JSON.stringify({ ...reply, object: 'chat.completion.chunk', choices: [{ index: 0, ...choice }] })}\n\n`);
    }
    res.end('data: [DONE]\n\n');
  });
  return { ...server, calls };
}
