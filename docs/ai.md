# How the app talks to AI

The app never talks to a model vendor directly. It calls one function, `sample`, made by `src/ai/client.js`.

## src/ai/client.js
- `PROVIDERS`: `[{ id, label, kind: 'openai' | 'anthropic', baseUrl, model, needsKey, local, webSearch, keyUrl, note }]`. ids: openai, anthropic, gemini, openrouter, ollama, lmstudio, custom. `kind: 'openai'` means the Chat Completions wire format.
- `readSettings()` -> `{ provider, baseUrl, key, model } | null`; `writeSettings(settings | null)`. localStorage key `tryon.ai`.
- `serverConfig()` -> `{ managed: true, provider, label, kind, model, webSearch, locked } | null`. GET `./api/config`; plain static hosting serves the file `public/api/config`, which says there is none. Memoized.
- `ownAI()` -> true only at localhost, 127.0.0.1 or [::1]. Anywhere else the app never shows a key field, `readSettings()` is null and deletes a stored key, and without a server AI the Ask buttons are hidden.
- `connect()` -> `{ sample, label, model, managed } | null`. On their own computer the user's settings win; else the server's; else null.
- `listModels(settings)` -> `[id]`; `testSettings(settings)` -> `{ ok: true } | { ok: false, code, message }` (one small real request).

## sample
- `sample(input, opts)` -> `{ text, truncated, sources? }`; `sample.json(input, opts)` -> value; `sample.limits()` -> `{ images: { maxCount } | null, modelTiers: ['default', 'complex'], webSearch: boolean }`.
- `input`: string or `[{ role, content: string }]` ending on user.
- opts: `onText({ text, delta })` (text = the whole answer so far), `signal`, `tools: [{ name, description, inputSchema, execute(input) }]` (the client runs the loop; a thrown error goes back to the model as a tool error), `images: Blob[]` (belong to the last user message), `modelTier` ('complex' = more effort where supported), `webSearch`, `cache` (ignored).
- Rejects with an Error carrying `code` and, when some text had arrived, `text`. Codes: cancelled, bad_key, no_credit, rate_limited, model_missing, unreachable, image_rejected, prompt_too_large, refused, tools_unavailable, empty_completion, invalid_json, access_code, upstream_error.
- `tools_unavailable` when the model or server says it has no tool support: ai.js then asks again without tools.

## server/server.mjs (optional, no dependencies)
Serves dist/ and, when `AI_API_KEY` or `AI_BASE_URL` is set, keeps the key on the server: `GET /api/config`, `POST /api/ai/v1/chat/completions` or `/api/ai/v1/messages`. Env: `PORT` (4173), `HOST` (127.0.0.1), `AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `ACCESS_CODE` (visitors must type it; sent as the `x-access-code` header; `locked: true` in the config).

## Good to know
- OpenAI models from GPT-6.1 on offer tools only through the Responses API, which this app does not use. They can advise but not change the house; `gpt-6-sol` can. Supporting them means one more runner beside `src/ai/openai.js`.
- A model without vision works for changes in words. Reading a floor plan needs one that sees pictures.
- To add a vendor with an OpenAI-compatible address, add one line to `src/ai/providers.js`.
- Prompts live in `src/ai.js` (changes, ideas, second opinion) and `src/plan/read.js` (floor plans). Everything a model returns is treated as data and checked before it touches the design.
