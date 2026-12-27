// pdf.js loads these at runtime from the site: wasm decoders (JBIG2 scans, JPEG 2000, colour profiles),
// the standard fonts PDFs may reference without embedding, and character maps for CJK text.
// They are copied from the installed pdfjs-dist into public/pdfjs, so they always match its version.
import { cpSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const out = new URL('../public/pdfjs/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });
for (const dir of ['wasm', 'standard_fonts', 'cmaps', 'iccs']) cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
console.log(`pdf.js assets copied to ${out}`);
