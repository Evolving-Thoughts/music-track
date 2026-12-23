// Stempelt vor jedem Veröffentlichen alle Dateien mit einer Versionsnummer.
// Der Browser darf Dateien von GitHub Pages zehn Minuten behalten. Mit ?v=... an jedem Import kann er nie alte und
// neue Dateien mischen, und version.json sagt einer offenen Seite, dass es etwas Neues gibt.
// Aufruf: node werkzeug/version.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = f => fs.readFileSync(path.join(R, f)), hash = l => { const h = createHash('sha256'); for (const b of l) h.update(b); return h.digest('hex').slice(0, 8); };
const JS = fs.readdirSync(path.join(R, 'js')).filter(f => f.endsWith('.js')).sort().map(f => 'js/' + f), bare = t => t.replace(/\?v=[0-9a-f]{8}/g, '').replace(/ data-v="[^"]*" data-am="[^"]*"/, '');
const text = f => read(f).toString(), html = text('index.html');
const lib = hash([read('vendor/three.min.js'), read('vendor/decoders.min.js')]), v = hash([...JS.map(f => bare(text(f))), bare(html), text('css/style.css'), lib, ...fs.readdirSync(path.join(R, 'songs')).sort().map(f => read('songs/' + f))]);
let old = {}; try { old = JSON.parse(text('version.json')); } catch { /* erster Lauf */ } const am = old.v === v ? old.am : new Date().toISOString().slice(0, 16) + 'Z', put = (f, t) => { if (t !== text(f)) fs.writeFileSync(path.join(R, f), t); };
for (const f of JS) put(f, bare(text(f)).replace(/((?:from |new URL\()'\.\/[\w-]+\.js)'/g, `$1?v=${v}'`).replace(/(from '\.\.\/vendor\/[\w.-]+\.js)'/g, `$1?v=${lib}'`));
put('index.html', bare(html).replace('<html lang="de"', `<html lang="de" data-v="${v}" data-am="${am}"`).replace('css/style.css', `css/style.css?v=${v}`).replace('js/main.js', `js/main.js?v=${v}`));
fs.writeFileSync(path.join(R, 'version.json'), JSON.stringify({ v, am }) + '\n'); console.log('Version', v, am);
