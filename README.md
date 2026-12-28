# Try-On House

[Website](https://alejandrosierra.com/try-on-house) · [Open the app](https://alejandrosierra.com/try-on-house/app/index.html)

Try paint, floors, furniture, plants, lamps and time of day on a house in 3D. It opens on a sample house; bring your own as a floor plan, photos, a sketch, a CAD or 3D file, or draw it by hand. The house is a drawing until you try something on, and what you try turns real.

![Half drawing, half real: the sample house](public/thumb.png)

It runs in the browser as plain static files. AI is optional and works in a copy you run on your own computer: OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama or LM Studio on your own computer, or any OpenAI-compatible server.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run build
npm start        # http://127.0.0.1:4173
```

`npm run dev` rebuilds when `src/` changes; reload the page to see it. Changes in `public/` need a restart.

## AI

Without AI everything works except asking for changes in plain words and having a plan read for you. The public website has no AI and never asks for a key. On your own computer there are two ways to add it:

- **In `.env` (best).** Copy `.env.example` to `.env`, set `AI_PROVIDER` and `AI_API_KEY`, and restart `npm start`. The key stays out of the browser.
- **In the app.** Tap Ask and choose a service. This is offered only at `localhost` or `127.0.0.1`. The key is kept in that browser and goes only to that service.

If you put the server online, set `ACCESS_CODE` too, or strangers can spend your credit.

For Ollama, allow the page to reach it: `OLLAMA_ORIGINS=http://127.0.0.1:4173 ollama serve`. Details: [docs/ai.md](docs/ai.md).

## Put it online

- **Static host** (Netlify, Vercel, Cloudflare Pages, S3, any web server): build command `npm run build`, publish folder `dist`. This has no AI.
- **With the server:** `docker build -t try-on-house . && docker run -p 4173:4173 --env-file .env try-on-house`

## Test

```sh
npm test              # everything; needs Chrome, takes several minutes
npm run test:unit     # AI connection, server, light
npm run test:files    # reading plans, photos, CAD and 3D files
npm run test:browser  # the app in Chrome, with a stand-in AI
```

Set `CHROME_PATH` if Chrome is not found.

## More

[Architecture](docs/architecture.md) · [AI](docs/ai.md) · [Third-party notices](THIRD_PARTY.md)
