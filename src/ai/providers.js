// The AI vendors the app knows. Plain data: the browser and server/server.mjs both read it.
// kind 'openai' is the Chat Completions wire format, 'anthropic' the Messages API.
export const PROVIDERS = [
  { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6-sol', needsKey: true, local: false, webSearch: false, keyUrl: 'https://platform.openai.com/api-keys', note: 'GPT-6.1 and later can give advice here but not change the house.' },
  { id: 'anthropic', label: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-6', needsKey: true, local: false, webSearch: true, keyUrl: 'https://platform.claude.com/settings/keys', note: '' },
  { id: 'gemini', label: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', needsKey: true, local: false, webSearch: false, keyUrl: 'https://aistudio.google.com/apikey', note: '' },
  { id: 'openrouter', label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-6-sol', needsKey: true, local: false, webSearch: true, keyUrl: 'https://openrouter.ai/settings/keys', note: 'One key for models of many vendors.' },
  { id: 'ollama', label: 'Ollama', kind: 'openai', baseUrl: 'http://localhost:11434/v1', model: '', needsKey: false, local: true, webSearch: false, keyUrl: '', note: 'Runs on this computer. Start it with OLLAMA_ORIGINS set to the address of this page, and give the model a context of 32k tokens or more.' },
  { id: 'lmstudio', label: 'LM Studio', kind: 'openai', baseUrl: 'http://localhost:1234/v1', model: '', needsKey: false, local: true, webSearch: false, keyUrl: '', note: 'Runs on this computer. Turn on CORS in its server settings, and load the model with a context of 32k tokens or more.' },
  { id: 'custom', label: 'Other (OpenAI-compatible)', kind: 'openai', baseUrl: '', model: '', needsKey: false, local: false, webSearch: false, keyUrl: '', note: 'Any server with /chat/completions. It must allow requests from this page (CORS).' },
];
export const providerOf = (id) => PROVIDERS.find((p) => p.id === id) || null;

/** '' or the address without what the client adds itself, so a pasted full endpoint works too */
export function tidyBase(url, kind) {
  const u = String(url || '').trim().replace(/\/+$/, '').replace(/\/(chat\/completions|v1\/messages)$/, '');
  if (!/^https?:\/\/[^/]/i.test(u)) return '';
  return kind === 'anthropic' ? u.replace(/\/v1$/, '') : u;
}
