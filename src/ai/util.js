import { AiError } from './errors.js';

export const MAX_ROUNDS = 16;

/** the answer as it grows, over all rounds; calls onText with the visible part (the "<think>" of local models is left out) */
export function answer(onText) {
  let before = '', raw = '', text = '';
  const visible = (t) => ('<think>'.startsWith(t.trimStart()) ? '' : t.replace(/^\s*<think>[\s\S]*?(<\/think>\s*|$)/, ''));
  return {
    get text() { return text; },
    /** what comes next is a new paragraph */
    gap() { before = text && `${text}\n\n`; raw = ''; },
    add(piece) {
      raw += piece;
      const part = visible(raw), now = part ? before + part : text, delta = now.slice(text.length);
      if (!delta) return;
      text = now;
      if (onText) onText({ text, delta });
    },
  };
}

/** settles with p, or at once with 'cancelled' when the signal fires */
export function orAbort(p, signal) {
  if (!signal) return p;
  return new Promise((ok, no) => {
    const stop = () => no(new AiError('cancelled'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    Promise.resolve(p).then(ok, no).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** runs one tool call; never throws for the tool's own errors, only when aborted */
export async function runTool(tools, name, input, signal) {
  const tool = (tools || []).find((t) => t.name === name);
  try {
    if (!tool) throw new Error(`There is no tool called "${name}".`);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The input was not a valid JSON object. Send the call again.');
    const missing = ((tool.inputSchema && tool.inputSchema.required) || []).filter((k) => !(k in input));
    if (missing.length) throw new Error(`Missing in the input: ${missing.join(', ')}.`);
    const out = await orAbort((async () => tool.execute(input))(), signal);
    return { content: typeof out === 'string' ? out : JSON.stringify(out === undefined ? null : out), failed: false };
  } catch (e) {
    if (signal && signal.aborted) throw new AiError('cancelled');
    return { content: `Error: ${(e && e.message) || e}`, failed: true };
  }
}

export async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** web pages behind an answer: https only, each once */
export function tidySources(list) {
  const seen = new Map();
  for (const s of list) if (s && /^https:\/\//i.test(s.url || '') && !seen.has(s.url)) seen.set(s.url, { url: s.url, title: String(s.title || s.url) });
  return [...seen.values()].slice(0, 20);
}

/** the JSON value in an answer, also inside fences or prose; undefined when there is none or it is cut off */
export function findJson(text) {
  try { return JSON.parse(text); } catch (e) { /* look inside */ }
  let best, size = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{' && text[i] !== '[') continue;
    if (!/^(\{\s*["}]|\[\s*[[{"\]\d-])/.test(text.slice(i, i + 200))) continue; // a bracket in prose
    const end = closing(text, i);
    if (end < 0) break; // cut off: a smaller piece from inside would be wrong
    if (end - i > size) try { best = JSON.parse(text.slice(i, end + 1)); size = end - i; } catch (e) { /* not JSON */ }
    i = end;
  }
  return best;
}
function closing(text, from) {
  let depth = 0, quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return i;
  }
  return -1;
}
