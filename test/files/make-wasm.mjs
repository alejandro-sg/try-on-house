// Packs the two picture decoders of pdf.js (JBIG2/fax and JPEG 2000, used by scanned PDFs) into small modules, so that they
// ship as lazy chunks without any fetch. Run again after an update of pdfjs-dist: node test/files/make-wasm.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { zlibSync } from 'fflate';
for (const n of ['jbig2', 'openjpeg']) {
  const b = Buffer.from(zlibSync(readFileSync(new URL(`../../node_modules/pdfjs-dist/wasm/${n}.wasm`, import.meta.url)), { level: 9 })).toString('base64');
  writeFileSync(new URL(`../../src/plan/files-${n}.js`, import.meta.url), `/* ${n}.wasm of pdfjs-dist (see its LICENSE files), packed by test/files/make-wasm.mjs */\nexport default '${b}';\n`); console.log(n, b.length);
}
// The Draco decoder of three.js (plain script, no WebAssembly) as a module without its node parts, which bundlers trip over.
const src = readFileSync(new URL('../../node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js', import.meta.url), 'utf8').replace(/require\("(fs|path)"\)/g, 'null').replace(/if\s*\(typeof exports\s*===\s*["']object["'][\s\S]*$/, '');
writeFileSync(new URL('../../src/plan/files-draco.js', import.meta.url), `/* draco_decoder.js of three.js (Apache 2.0, The Draco Authors), made a module by test/files/make-wasm.mjs */\n${src}\nexport default DracoDecoderModule;\n`); console.log('draco', src.length);
