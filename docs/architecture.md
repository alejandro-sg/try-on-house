# Architecture

A page of static files. No framework, no database, no account. Houses and designs stay in the visitor's browser (localStorage).

| Part | Where |
|---|---|
| Start-up and controller | `src/main.js` |
| 3D view, drawing look | `src/engine.js`, `src/ink.js`, `src/lines.js`, `src/pools.js` |
| House, light, surfaces | `src/house.js`, `src/light.js`, `src/lit.js`, `src/surfaces.js`, `src/grass.js` |
| Furniture and built-ins | `src/items.js`, `src/built.js`, `src/kit/`, `src/recess.js`, `src/tops.js`, `src/settle.js` |
| Design, undo, saving | `src/state.js` |
| Changes to a design as plain data, with checks | `src/actions.js`, `src/arrange.js`, `src/design.js` |
| Tray, panels | `src/ui.js`, `public/*.css` |
| The visitor's own house: files, reading, editor, building | `src/plan/` |
| AI | `src/ai.js`, `src/ai/`, see [ai.md](ai.md) |
| Library: catalogue, shapes, textures, baked light | `public/data/` |

## Rules that hold everywhere
- The page runs under a strict content security policy: no inline script or style, no eval, no blob workers. `server/server.mjs` sends it and the browser tests fail on a violation.
- Coordinates are feet: x to the right of the plan (east), y up the plan (north), z up. Three.js metres only inside the engine; `toThree` in `src/lit.js` converts.
- `cleanPlan()` in `src/plan/plan.js` takes any plan, from a model, a file or the editor, and returns a safe one. The plan schema, room types, openings and fixtures are defined there too.
- Pictures go through `house.needPictures(names)` before anything wears them; it fetches each file once.
- `engine.prepare()` builds the shaders of the first picture step by step, so the page does not stop.
- Heavy libraries (pdf.js, 3D loaders, the Anthropic SDK) load only when needed.

## Files a visitor brings
`readFiles(files, { onProgress, signal })` in `src/plan/files.js` returns pictures (at most 12), text (at most 60,000 characters), real sizes, a saved house if there is one, and one plain sentence for each problem. A saved house is `{"tray-house": 1, plan, design}` in `<name>.house.json`.

## Generated files
- `public/data/light.json`: light of the sample house. `npm run bake-light`.
- `public/data/shapes/`: one small file per piece of furniture, compressed with meshopt and gzip; only the pieces in view are fetched. `node scripts/pack-shapes.mjs`, which also notes file sizes in `app.json`: run it without files after adding a picture to `tex/`.
- `public/data/trace.wasm`: the ray tracer behind the light of a house, from `rust/trace.rs`. `npm run build:wasm` needs Rust; nothing else does.
- `public/marks.css`: hand-drawn boxes and lines. `python3 scripts/marks.py`.
- `src/plan/files-{draco,jbig2,openjpeg}.js`: decoders packed from three and pdfjs-dist. `node test/files/make-wasm.mjs`.
