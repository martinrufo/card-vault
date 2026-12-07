// Copy the OCR engine (Tesseract.js worker, WASM core, English data) into public/ so the app
// never depends on a CDN at scan time. Runs before dev and build.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}public/vendor/tesseract`;
mkdirSync(out, { recursive: true });
const copy = (from, name) => cpSync(`${root}node_modules/${from}`, `${out}/${name}`);
copy('tesseract.js/dist/worker.min.js', 'worker.min.js');
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  copy(`tesseract.js-core/${f}`, f);
}
copy('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz');
console.log('OCR engine copied to public/vendor/tesseract');
