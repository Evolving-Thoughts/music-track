// Spielablauf: Menü, Song laden, Countdown, Rennen, Ergebnis.
import { World, paletteFor } from './world.js?v=5844965f';
import { buildTrack, DS, KINDS } from './track.js?v=5844965f';
import { Car, Bot, STEP, simulate, frame, landing } from './physics.js?v=5844965f';
import { ANALYSIS_VERSION, unpack, alignBeats, songId } from './analysis.js?v=5844965f';
import { b64dec, b64enc, clamp, lerp } from './dmath.js?v=5844965f';
import { ledOf } from './stadion.js?v=5844965f';
import { Sound } from './audio.js?v=5844965f';
import * as store from './store.js?v=5844965f';

const $ = id => document.getElementById(id), { prefs, me } = store, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const DEMOS = [['vollgas', 'Vollgas', 'schnell, zwei Drops'], ['wolkenbahn', 'Wolkenbahn', 'ruhig und weit'], ['neonjagd', 'Neonjagd', 'Drum and Bass']];
const MEDALS = [['Platin', '#d9f4ff'], ['Gold', '#ffcf3f'], ['Silber', '#c9d0d8'], ['Bronze', '#e0955a']];
const fmt = (t, d = 2) => { const s = Math.round(t * 10 ** d) / 10 ** d, m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(d).padStart(d ? 3 + d : 2, '0').replace('.', ','); };
const num = (x, d = 1) => x.toFixed(d).replace('.', ',');
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const css = h => '#' + h.toString(16).padStart(6, '0');
const BUILD = document.documentElement.dataset, V = BUILD.v ? '?v=' + BUILD.v : '';

const world = new World($('view')), snd = new Sound();
snd.vol = { music: prefs.get('vMusic', 90) / 100, fx: prefs.get('vFx', 60) / 100 }; world.camMode = prefs.get('cam', 0);
let view = 'menu', cur = null, race = null, attract = null, picked = new Map(), wantedId = null, loadJob = 0;

// ---------- Ansichten ----------
function show(v) {
  view = v; document.body.dataset.view = v; if (v !== 'race') snd.quiet();
  if (v === 'menu') { if (cur?.tr && !race && !attract) { attract = { car: new Car(cur.tr), bot: new Bot(cur.tr) }; world.clearGhosts(); world.resetRun(); } fillLibrary(); $('note').hidden = !$('note').textContent; } const s = document.querySelector('.sheet#' + v); if (s) { s.scrollTop = 0; } freshen();
}
// Gibt es eine neuere Fassung des Spiels? Zwischen zwei Rennen lädt die Seite sie von selbst nach.
let newer = '', askedAt = -1e9;
async function freshen() {
  if (!BUILD.v || !['menu', 'song', 'end'].includes(view)) return; const now = performance.now(); if (!newer && now - askedAt > 45000) { askedAt = now; try { const d = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json(); if (d.v && d.v !== BUILD.v) newer = d.v; } catch { /* offline */ } }
  $('neu').hidden = !newer; if (newer && ['menu', 'song'].includes(view) && !race) { let was = newer; try { was = sessionStorage.getItem('geladen'); sessionStorage.setItem('geladen', newer); } catch { /* gesperrt */ } if (was !== newer) reload(); }
}
async function reload() { try { await fetch(location.pathname, { cache: 'reload' }); } catch { /* dann eben so */ } location.reload(); }
function tint(pal) { const r = document.documentElement.style; r.setProperty('--road', css(pal.road)); r.setProperty('--line', css(pal.line)); r.setProperty('--rail', css(pal.rail)); r.setProperty('--on-rail', (pal.rail >> 16) * 0.299 + (pal.rail >> 8 & 255) * 0.587 + (pal.rail & 255) * 0.114 > 128 ? '#15131a' : '#fff'); r.setProperty('--acc', css(pal.acc)); r.setProperty('--mel', css(pal.mel)); document.querySelector('meta[name=theme-color]').content = css(pal.road); }
const note = t => { $('note').textContent = t || ''; $('note').hidden = !t; };

// ---------- Strecke aufbauen ----------
function setTrack(song, viz) {
  const tr = buildTrack(song.bp), pal = paletteFor(tr); if (!viz) viz = plainViz(song.bp); tint(pal); world.title = song.title; world.build(tr, viz, pal); const s = cur = { ...cur, song, tr, viz, pal, dur: tr.t1 - tr.t0 };
  { const r = simulate(tr); song.par = Math.round((r.done ? r.time : s.dur * 0.92) * 10) / 10 * 1000 | 0; }
  s.par = song.par / 1000; s.medals = [s.par, s.par * 1.014, Math.max(s.dur, s.par * 1.03), Math.max(s.dur, s.par * 1.03) * 1.06];        // Silber: so schnell wie der Song
  attract = { car: new Car(tr), bot: new Bot(tr) }; attract.car.place(tr.len * 0.1, 40); acc = 0; return s;
}
function plainViz(bp) { const b = unpack(bp), n = Math.ceil(bp.dur / 200), land = new Uint8Array(n * 12), wave = new Uint8Array(n); let k = 0; for (let i = 0; i < n; i++) { while (k + 1 < b.beats.length && b.beats[k + 1] < i * 200) k++; wave[i] = b.energy[k]; for (let q = 0; q < 12; q++) land[i * 12 + q] = clamp(lerp(b.bass[k], b.tilt[k], q / 11) * 0.8 + ((i * 7 + q * 13) % 5) * 9, 0, 255); } return { step: 0.2, bands: 12, land, wave }; }

// ---------- Song laden ----------
let worker = null;
function analyseFile(buf, name, onP) {
  return new Promise((ok, no) => {
    worker?.terminate(); worker = new Worker(new URL('./worker.js?v=5844965f', import.meta.url), { type: 'module' });
    worker.onerror = e => { e.preventDefault?.(); no(new Error(e.message || 'Hintergrundprozess gestoppt')); };
    let tags = {}; const copy = buf.slice(0);
    worker.onmessage = async e => {
      const d = e.data; if (d.progress !== undefined) return onP(d.progress); if (d.error) return no(new Error(d.error)); if (d.done) { d.done.tags = { ...tags, ...d.done.tags }; return ok(d.done); }
      if (d.needBrowser) { tags = d.tags; try { const C = new OfflineAudioContext(2, 44100, 44100), a = await C.decodeAudioData(copy), ch = [a.getChannelData(0).slice(), a.getChannelData(Math.min(1, a.numberOfChannels - 1)).slice()]; worker.postMessage({ channels: ch, sampleRate: a.sampleRate, name }, [...new Set(ch.map(c => c.buffer))]); } catch { no(new Error('format')); } }
    };
    worker.postMessage({ buf, name }, [buf]);
  });
}
const ERR = { format: 'Diese Datei lässt sich nicht als Musik lesen. Probier den Song als normale MP3.', kurz: 'Der Song ist kürzer als 15 Sekunden, das reicht nicht für eine Strecke.', lang: 'Der Song ist länger als 20 Minuten. Nimm bitte einen kürzeren.', schutz: 'Diese Datei ist kopiergeschützt (zum Beispiel aus einer Streaming-App) und lässt sich nicht auslesen.' };

async function openFile(file, demo) {
  const job = ++loadJob; snd.unlock(); stopRace(); show('load'); const base = (file.name || 'Song').replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim(); $('l-title').textContent = demo?.title || base; const step = p => { if (job !== loadJob) return; $('l-bar').style.width = Math.round(p * 100) + '%'; $('l-text').textContent = p < 0.2 ? 'Datei lesen' : p < 0.5 ? 'Takt suchen' : p < 0.75 ? 'Tonhöhen und Bass messen' : p < 0.95 ? 'Drops und Abschnitte finden' : 'Strecke bauen'; }; step(0);
  try {
    if (/\.(m4p|aax|ogg_encrypted)$/i.test(file.name || '')) throw new Error('schutz');
    const a = await analyseFile(await file.arrayBuffer(), file.name, step); if (job !== loadJob) return; step(0.96);
    a.title = (demo?.title || a.tags.title || base || 'Ohne Titel').slice(0, 120); a.artist = (demo?.artist || a.tags.artist || '').slice(0, 120);
    const r = await store.resolveSong(a, wantedId); if (job !== loadJob) return; let off = 0;
    if (r.song.id !== a.id) off = alignBeats(unpack(a.bp).beats, unpack(r.song.bp).beats, r.shift * 1000).off / 1000;       // andere Datei, gleiche Aufnahme
    a.viz.off = off; cur = { off, wav: a.wav }; const s = setTrack({ ...r.song, added: r.song.added || Date.now() }, a.viz); snd.load(a.wav, unpack(r.song.bp).beats.map(b => b / 1000 + off)); store.keepAudio(s.song.id, file); store.saveSong(s.song);
    for (const o of await store.outdated(s.song.title, s.song.dur)) store.forget(o); cur.same = r.found && r.song.id !== a.id; cur.wrong = wantedId && wantedId !== s.song.id; wantedId = null; openSong();
  } catch (e) { if (job !== loadJob) return; console.warn(e); note(ERR[e.message] || 'Das hat nicht geklappt. Die Datei ließ sich nicht als Musik lesen. Probier eine MP3.'); show('menu'); }
}
async function openDemo(key) {
  const [, title] = DEMOS.find(d => d[0] === key), job = ++loadJob; snd.unlock(); stopRace(); $('l-title').textContent = title; $('l-text').textContent = 'Song laden'; $('l-bar').style.width = '0'; show('load');
  try { const r = await fetch(`songs/${key}.mp3${V}`); if (!r.ok) throw 0; const b = await r.arrayBuffer(); if (job !== loadJob) return; await openFile(new File([b], key + '.mp3'), { title, artist: 'Music Track' }); } catch { if (job !== loadJob) return; note('Der Beispielsong ließ sich nicht laden. Prüf deine Internetverbindung.'); show('menu'); }
}
async function openKnown(id) {                      // Song aus der Liste
  const job = ++loadJob; stopRace(); $('l-title').textContent = 'Strecke wird geladen'; $('l-text').textContent = 'Bauplan holen'; $('l-bar').style.width = '0'; show('load');
  const f = await store.audioOf(id); if (job !== loadJob) return; if (f) return openFile(f); const demo = demoIds.get(id); if (demo) return openDemo(demo);
  let s = await store.get('song:' + id); if (!s) { try { const r = (await store.rpc('get_song', { p_id: id }))[0]; if (r) s = { id: r.id, title: r.title, artist: r.artist, dur: r.dur_ms, par: r.par_ms, bp: r.bp, fp: r.fp, shared: true }; } catch { /* offline */ } }
  if (job !== loadJob) return; const was = cur;
  try { if (!s || !store.usable(s)) throw 0; cur = { off: 0 }; setTrack(s); } catch { cur = was; note(s?.bp && s.bp.v < ANALYSIS_VERSION ? 'Diese Strecke stammt aus einer früheren Fassung des Spiels. Öffne den Song als Datei, dann wird sie neu gebaut.' : 'Diese Strecke ist gerade nicht erreichbar.'); show('menu'); return; }
  wantedId = id; openSong();
}

// ---------- Songseite ----------
let boardData = [];
async function openSong() {
  const c = cur, s = c.song, st = c.tr.stats; $('s-title').textContent = s.title; $('s-artist').textContent = s.artist || ''; note(''); show('song'); location.hash = 's-' + s.id;
  const f = $('s-facts'); f.replaceChildren(); const add = (b, t) => { const l = el('li'); l.append(el('b', '', b), ' ' + t); f.append(l); };
  add(fmt(c.dur, 0), 'Minuten'); add(Math.round(c.tr.bpm), 'Schläge pro Minute'); add(num(st.km), 'km'); for (const [n, a, b] of [[st.jumps, 'Sprung', 'Sprünge'], [st.loops, 'Looping', 'Loopings'], [st.corks, 'Fassrolle', 'Fassrollen'], [st.helix, 'Spirale', 'Spiralen'], [st.walls, 'Steilkurve', 'Steilkurven']]) if (n) add(n, n === 1 ? a : b);
  drawWave($('s-wave'), 1, 0); const has = !!c.wav; $('s-go').textContent = has ? 'Losfahren' : 'Song-Datei auswählen';
  $('s-need').hidden = has && !c.same && !c.wrong; $('s-need').textContent = !has ? 'Zum Fahren brauchst du den Song als Datei auf diesem Gerät. Jede Fassung derselben Aufnahme passt, zum Beispiel deine eigene MP3.' : c.wrong ? 'Das ist eine andere Aufnahme als in der Herausforderung. Du kannst sie trotzdem fahren, sie hat ihre eigene Bestenliste.' : 'Wiedererkannt: Diese Aufnahme gibt es schon, du fährst auf derselben Strecke wie die anderen.';
  let best = await store.best(s.id); if (cur !== c) return; const medals = () => $('s-medals').replaceChildren(...MEDALS.map(([n, m], i) => { const d = el('div', 'medal' + (best && best.time <= c.medals[i] ? ' got' : '')); d.style.setProperty('--m', m); d.append(n, el('b', '', fmt(c.medals[i], 1))); return d; })); medals();
  picked = new Map(); if (best?.ghost) picked.set('me', { name: 'Dein Rekord', time: best.time, splits: best.splits, ghost: best.ghost }); boardData = []; drawBoard($('s-board'), best); $('s-hint').textContent = 'Bestenliste wird geladen';
  try { boardData = await store.leaderboard(s.id); if (cur !== c) return; const mine = boardData.findIndex(r => r.player_id === me.id), rival = mine > 0 ? boardData[mine - 1] : mine < 0 ? boardData[0] : null; const own = boardData[mine];
    if (own && (!best || own.time_ms < Math.round(best.time * 1000))) {        // auf einem anderen Gerät schneller gefahren
      const g = await store.ghostOf(s.id, me.id); if (cur !== c) return;
      if (g) { best = { time: g.time_ms / 1000, splits: g.splits.map(x => x / 1000), hits: own.hits, falls: own.falls, ghost: g.ghost, date: Date.parse(own.updated_at), pending: false }; await store.set('best:' + s.id, best); medals(); if (g.ghost) picked.set('me', { name: 'Dein Rekord', ...best }); }
    }
    if (rival) await pick(rival, true); if (cur !== c) return; if (race) joinGhosts();
    $('s-hint').textContent = boardData.length ? 'Häkchen: Diese Geister fahren mit.' : 'Noch keine Zeit. Leg du die erste vor.'; } catch { $('s-hint').textContent = 'Die gemeinsame Bestenliste ist gerade nicht erreichbar. Deine Zeiten werden gespeichert und später nachgereicht.'; }
  if (cur === c) drawBoard($('s-board'), best);
}
async function pick(r, on) { const c = cur, k = r.player_id === me.id ? 'me' : r.player_id; if (!on) { picked.delete(k); return; } try { const g = await store.ghostOf(c.song.id, r.player_id); if (cur === c && g?.ghost) { while (picked.size >= 4) picked.delete(picked.keys().next().value); picked.set(k, { name: k === 'me' ? 'Dein Rekord' : g.name, time: g.time_ms / 1000, splits: g.splits.map(x => x / 1000), ghost: g.ghost }); } } catch { /* ohne Geist fahren */ } }
function drawBoard(ol, best, choose = true) {
  const rows = boardData.map(r => ({ ...r, time: r.time_ms / 1000, mine: r.player_id === me.id })); if (best && !rows.some(r => r.mine)) rows.push({ rank: '', name: me.name || 'Du', time: best.time, mine: true, player_id: me.id, local: true });
  rows.sort((a, b) => a.time - b.time); ol.replaceChildren(...rows.map((r, i) => { const l = el('li', r.mine ? 'me' : ''); l.append(el('span', '', r.rank || (r.local ? '' : i + 1)), el('span', 'n', r.name), el('span', '', fmt(r.time)));
    if (choose) { const lb = el('label'), c = el('input'); c.type = 'checkbox'; c.id = 'g-' + i; c.checked = picked.has(r.mine ? 'me' : r.player_id); c.setAttribute('aria-label', 'Geist von ' + r.name + ' fährt mit'); c.onchange = async () => { if (r.mine && r.local) { c.checked ? picked.set('me', { name: 'Dein Rekord', time: best.time, splits: best.splits, ghost: best.ghost }) : picked.delete('me'); } else { c.disabled = true; await pick(r, c.checked); c.disabled = false; c.checked = picked.has(r.mine ? 'me' : r.player_id); } }; lb.append(c, 'Geist'); l.append(lb); } else l.append(el('span')); return l; }));
}

// Wellenform als Karte: Abschnitte getönt, Fortschritt hell
function drawWave(cv, done, marks) {
  const c = cur, w = cv.clientWidth, h = cv.clientHeight || cv.height, pr = Math.min(2, devicePixelRatio || 1); if (!w) return; if (cv.width !== Math.round(w * pr)) cv.width = Math.round(w * pr); if (cv.height !== Math.round(h * pr)) cv.height = Math.round(h * pr); const g = cv.getContext('2d'); g.setTransform(pr, 0, 0, pr, 0, 0); g.clearRect(0, 0, w, h);
  const n = Math.floor(w / 4), tr = c.tr; if (!cv._b || cv._b.tr !== tr || cv._b.n !== n) { const a = []; for (let i = 0; i < n; i++) { const s = (i + 0.5) / n * tr.len, k = Math.floor(s / DS), sec = tr.secs.find(q => s < q.s1) || tr.secs.at(-1); a.push([c.viz.wave[world.vizAt(tr.time[k])] / 255, css(ledOf(sec.kind)), tr.el[k]]); } cv._b = { tr, n, a }; }
  cv._b.a.forEach(([v, lv, e], i) => { const on = i / n <= done, y = Math.max(3, (h - (marks ? 8 : 22)) * v); g.globalAlpha = on ? 1 : 0.42; g.fillStyle = lv; g.fillRect(i * 4, h - y, 3, y); if (e) { g.fillStyle = '#fff'; g.fillRect(i * 4, h - y - 4, 3, 2); } }); g.globalAlpha = 1;
  if (!marks) {        // Songseite: Abschnitte beschriften, wo Platz ist
    g.font = '650 12px Saira, sans-serif'; g.textBaseline = 'top'; let free = 0; for (const q of tr.secs) { const x = q.s0 / tr.len * w, t = KINDS[q.kind], b = g.measureText(t).width; g.fillStyle = '#fff'; g.globalAlpha = 0.35; if (q.s0 > 0) g.fillRect(x, 0, 1, h); if (x < free || x + b + 5 > w) continue; g.globalAlpha = 1; g.fillStyle = css(ledOf(q.kind)); g.fillText(t, x + 5, 0); free = x + b + 6; } g.globalAlpha = 1;
  }
  if (marks) for (const [p, col, big] of marks) { const x = clamp(p, 0, 1) * w; g.fillStyle = col; g.beginPath(); g.moveTo(x - (big ? 8 : 5), h - (big ? 52 : 46)); g.lineTo(x + (big ? 8 : 5), h - (big ? 52 : 46)); g.lineTo(x, h - (big ? 40 : 38)); g.fill(); g.fillRect(x - 1, h - 42, 2, 42); }
}

// ---------- Geister ----------
function packGhost(rec) { const n = rec.length / 3, b = new ArrayBuffer(n * 8), v = new DataView(b); for (let i = 0; i < n; i++) { v.setUint32(i * 8, Math.round(rec[i * 3] * 100), true); v.setInt16(i * 8 + 4, clamp(Math.round(rec[i * 3 + 1] * 100), -32000, 32000), true); v.setInt16(i * 8 + 6, clamp(Math.round(rec[i * 3 + 2] * 50), -32000, 32000), true); } const o = b64enc(new Uint8Array(b)); return o.length < 119000 ? o : ''; }
function openGhost(g) { try { const u = b64dec(g.ghost), v = new DataView(u.buffer), n = u.length >> 3; if (n < 2) return null; return { ...g, n, at(t) { const q = clamp(t * 10, 0, n - 1.001), i = Math.floor(q), f = q - i, s0 = v.getUint32(i * 8, true) / 100, s1 = v.getUint32(i * 8 + 8, true) / 100, k = Math.abs(s1 - s0) > 40 ? 0 : f; return [lerp(s0, s1, k), lerp(v.getInt16(i * 8 + 4, true), v.getInt16(i * 8 + 12, true), k) / 100, lerp(v.getInt16(i * 8 + 6, true), v.getInt16(i * 8 + 14, true), k) / 50]; } }; } catch { return null; } }

// ---------- Rennen ----------
const keys = { left: 0, right: 0, gas: 0, brake: 0, drift: 0 };
function startRace() {
  if (!cur?.wav) { $('file').click(); return; } snd.unlock(); if (!cur.song.shared) store.registerSong(cur.song); attract = null; $('settings').open && $('settings').close();
  world.clearGhosts();
  race = { car: new Car(cur.tr), ghosts: [], ref: null, sec: -1, rec: [], state: 'count', count: 3, wait: 0.35, beat: 60 / cur.tr.bpm * (cur.tr.bpm > 150 ? 2 : 1), paused: false }; joinGhosts(); acc = 0; world.resetRun(); world.camDir.set(cur.tr.tx[3], cur.tr.ty[3], cur.tr.tz[3]); world.camUp.set(0, 1, 0);
  snd.cue(cur.tr.t0 + cur.off); $('h-song').textContent = cur.song.title; cur.sec = -1; $('h-sec').textContent = ''; $('h-combo').textContent = $('h-combot').textContent = ''; $('h-lead').textContent = ''; $('h-count').textContent = ''; $('h-cp').className = $('h-msg').className = ''; show('race'); $('view').focus?.(); if (document.activeElement !== document.body) document.activeElement?.blur();
}
// Geister einsteigen lassen. Lädt die Bestenliste noch, kommen sie kurz nach dem Start dazu.
function joinGhosts() {
  const r = race; if (!r || r.state === 'end') return; const cols = [cur.pal.line, cur.pal.acc, cur.pal.cap, cur.pal.rail];
  for (const [k, p] of picked) { if (r.ghosts.some(g => g.key === k)) continue; const g = openGhost(p), c = cols[r.ghosts.length % 4]; if (!g) continue; g.key = k; g.mesh = world.addGhost(c, p.name); g.col = css(c); r.ghosts.push(g); }
  r.ref = r.ghosts.find(g => g.key === 'me') || r.ghosts[0];
}
function stopRace() { if (race) { race = null; snd.pause(); world.clearGhosts(); } }
function pauseRace(on) { if (!race || race.state === 'end') return; race.paused = on; if (on) { snd.pause(); show('pause'); } else { show('race'); if (race.state === 'go') snd.resume(); last = 0; } }
const pop = (id, txt, cls = '') => { const e = $(id); e.textContent = txt; e.className = ''; void e.offsetWidth; e.className = 'pop ' + cls; };

function raceStep(dt) {
  const r = race, car = r.car, tr = cur.tr;
  if (r.state === 'count') { r.wait -= dt; if (r.wait <= 0) { const e = $('h-count'); if (r.count > 0) { e.textContent = r.count; snd.tone(snd.note(tr.key, tr.mode, 0), 0.18, 0.3, 'triangle'); r.count--; r.wait = r.beat; } else { e.textContent = 'Los'; r.state = 'go'; snd.play(tr.t0 + cur.off); snd.tone(snd.note(tr.key, tr.mode, 5), 0.5, 0.32, 'triangle'); } e.className = ''; void e.offsetWidth; e.className = 'beat'; } return; }
  acc += dt; let n = 0; const T0 = car.fr.time, inp = { steer: (keys.right - keys.left) || pad.steer, gas: keys.gas || pad.gas || touchOn ? 1 : 0, brake: keys.brake || pad.brake, drift: keys.drift || pad.drift }; if (window.MT?.auto) Object.assign(inp, window.MT.auto(car));
  while (acc >= STEP && n++ < 14) { acc -= STEP; car.step(inp); if (!car.done && (car.tick - 1) % 12 === 0) r.rec.push(car.s, car.x, car.h); }
  if (n >= 14) acc = 0; r.inp = inp; for (const e of car.events) onEvent(e, car); car.events.length = 0;
  // r.ratio: Songzeit je Sekunde. Bei Sprüngen zum Checkpoint zählt das Tempo des Autos, beim Anfahren spielt der Song sofort im Tempo los
  if (r.state === 'go') { const f = car.fr; if (n) { const q = (f.time - T0) / (n * STEP); r.ratio = Math.abs(q) < 3 ? q : car.speed / Math.max(12, f.v); if (inp.gas && car.t < 1.6) r.ratio = lerp(1, r.ratio, clamp(car.t - 0.6, 0, 1)); } 
    let T = f.time; if (car.ground || car.airT < 0.06 || car.lost) r.fly = null; else if (!r.fly) { const q = landing(car); r.fly = q && q.t - car.t > 0.3 ? { t: car.t, T, k: (q.T - T) / (q.t - car.t) } : {}; }
    if (r.fly?.k > 0.75 && r.fly.k < 1.25) { r.ratio = r.fly.k; T = r.fly.T + (car.t - r.fly.t) * r.fly.k; }        // im Flug läuft der Song ruhig weiter, und zwar so, dass er bei der Landung genau stimmt
    snd.sync(T + acc * snd.ratio + cur.off, r.ratio ?? 1, dt); r.slow = snd.mode === 'original' && car.t > 2 && r.ratio < 0.55 ? (r.slow || 0) + dt : 0; snd.filter(car.lost || r.slow > 0.15 || (!car.ground && car.airT > 0.3), 0.07); snd.engine(car, inp.gas); }
}
function onEvent(e, car) {
  const tr = cur.tr, r = race;
  if (e.type === 'pad') { world.hitPad(e.i); world.burst(car, 'pad'); const p = tr.pads[e.i]; if (p.k === 1) snd.tone(120, 0.13, 0.22, 'sine', 0.42); else if (p.k === 2) snd.hiss(0.09, 0.16, 2600, 1500, 1.1); else snd.tone(snd.note(tr.key, tr.mode, 5 + Math.round(clamp(p.x / 9, -1, 1) * 4 + 1)), 0.25, 0.06, 'triangle'); }
  if (e.type === 'miss' && e.combo > 7) pop('h-msg', `Serie vorbei: ${e.combo} Noten`);
  if (e.type === 'strip') { world.burst(car, 'boost'); snd.hiss(0.7, 0.3, 300, 3200, 0.8); }
  if (e.type === 'land') {
    world.burst(car, 'land', e.imp); world.shake = Math.max(world.shake, Math.min(1.3, e.imp / 15) * (calm ? 0 : 1)); world.kick = Math.min(3.4, 0.5 + e.imp * 0.17); snd.filter(false, 0.015); snd.tone(95, 0.22, Math.min(0.5, 0.1 + e.imp * 0.02), 'sine', 0.45); if (Math.abs(e.yaw) > 0.16) snd.hiss(0.3, 0.25, 1500, 700, 1.6);
    if (e.good) { pop('h-msg', e.perfect ? 'Perfekte Landung' : 'Saubere Landung', 'good'); world.burst(car, 'boost'); } else if (e.real && e.loss > 2) pop('h-msg', Math.abs(e.yaw) > 0.25 ? 'Schief gelandet' : 'Harte Landung', 'bad');
  }
  if (e.type === 'rail') { world.burst(car, 'rail', e.v); world.shake = Math.max(world.shake, Math.min(1.1, e.v / 20) * (calm ? 0 : 1)); snd.hiss(0.16, Math.min(0.5, 0.1 + e.v * 0.02), 2600, 900, 1.4); if (e.v > 14) snd.tone(90, 0.2, Math.min(0.5, e.v * 0.012), 'square', 0.4); }
  if (e.type === 'block') { world.burst(car, 'block', e.v); world.nod = -Math.min(1.2, e.v * 0.03); world.shake = calm ? 0 : Math.min(1.6, 0.3 + e.v / 30); snd.hiss(0.35, Math.min(0.65, 0.15 + e.v * 0.012), 1400, 160, 0.7); snd.tone(75, 0.35, Math.min(0.6, 0.15 + e.v * 0.01), 'square', 0.35); }
  if (e.type === 'slide') snd.hiss(0.35, 0.16, 1700, 1100, 2.2);
  if (e.type === 'driftboost') { world.burst(car, 'boost'); snd.hiss(0.5, 0.22, 500, 2600, 0.9); pop('h-msg', e.time > 1.3 ? 'Starker Drift' : 'Drift-Schub', 'good'); }
  if (e.type === 'respawn') { $('flash').className = ''; void $('flash').offsetWidth; $('flash').className = 'fl'; world.camDir.set(car.fx, car.fy, car.fz); world.camUp.set(car.nx, car.ny, car.nz); world.trailReset = true; world.skL = [null, null]; for (let i = car.pad; i < tr.pads.length; i++) world.padHit.array[i] = -1; world.padHit.needsUpdate = true; if (r.state === 'go') { snd.jump(car.fr.time + cur.off); snd.filter(false, 0.01); } }
  if (e.type === 'cp') { world.passGate(e.n - 1); snd.tone(snd.note(tr.key, tr.mode, 7), 0.25, 0.14, 'triangle'); snd.tone(snd.note(tr.key, tr.mode, 9), 0.4, 0.14, 'triangle', 1, 0.09); const ref = r.ref?.splits?.[e.n - 1], d = ref ? e.t - ref : e.t - (frame(tr, tr.cps[e.n - 1], {}).time - tr.t0); pop('h-cp', (d >= 0 ? '+' : '−') + num(Math.abs(d), 2), d <= 0 ? 'good' : 'bad'); }
  if (e.type === 'finish') finish(e.t);
}
async function finish(time) {
  const r = race, c = cur, car = r.car; r.state = 'end'; snd.quiet(); snd.filter(false, 0.02); snd.fade(7); [0, 2, 4, 5, 7].forEach((n, i) => snd.tone(snd.note(c.tr.key, c.tr.mode, n + 3), 0.7, 0.16, 'triangle', 1, i * 0.1)); world.passGate(-1);
  const run = { time, splits: car.splits.slice(), hits: car.hits, falls: car.falls, ghost: packGhost(r.rec) }, m = c.medals.findIndex(x => time <= x), prev = await store.best(c.song.id), now = !prev || time < prev.time ? run : prev, sent = store.submit(c.song, run);
  if (cur === c) picked.set('me', { name: 'Dein Rekord', time: now.time, splits: now.splits, ghost: now.ghost });      // gleich speichern, auch wer sofort neu startet verliert nichts
  await new Promise(q => setTimeout(q, 1500)); if (race !== r) return;
  $('e-song').textContent = c.song.title; $('e-time').textContent = fmt(time); const d = c.dur - time; $('e-vs').textContent = `${num(Math.abs(d))} s ${d >= 0 ? 'schneller' : 'langsamer'} als der Song` + (prev ? time < prev.time ? `, neuer Rekord um ${num(prev.time - time, 2)} s` : `, ${num(time - prev.time, 2)} s hinter deinem Rekord` : '');
  const md = $('e-medal'); md.replaceChildren(); if (m >= 0) { const i = el('i'); i.style.setProperty('--m', MEDALS[m][1]); md.append(i, el('span', '', MEDALS[m][0] + (m ? `, noch ${num(time - c.medals[m - 1], 1)} s bis ${MEDALS[m - 1][0]}` : ', schneller als der Computer'))); } else md.append(el('span', '', `Noch ${num(time - c.medals[3], 1)} s bis Bronze`));
  const f = $('e-facts'); f.replaceChildren(); for (const [b, t] of [[`${car.hits} von ${c.tr.pads.length}`, 'Noten'], [car.best, 'längste Serie'], [Math.round(car.topSpeed * 3.6), 'km/h Spitze'], [num(car.airMax), 's längster Flug'], [car.falls, car.falls === 1 ? 'Sturz' : 'Stürze']]) { const l = el('li'); l.append(el('b', '', String(b)), ' ' + t); f.append(l); }
  $('e-name').hidden = !!me.name; $('e-n').value = ''; boardData = []; drawBoard($('e-board'), now, false); $('e-net').textContent = 'Zeit wird eingetragen'; show('end'); $('e-re').focus({ preventScroll: true });
  const send = async () => { const s = await sent; if (cur !== c) return; $('e-net').textContent = s.refused ? 'Die Bestenliste hat diese Zeit nicht angenommen. Sie ist nur auf diesem Gerät gespeichert.' : !s.online ? 'Gerade keine Verbindung zur Bestenliste. Deine Zeit ist gespeichert und wird nachgereicht.' : s.rank ? `Platz ${s.rank} von ${s.total}` : ''; try { boardData = await store.leaderboard(c.song.id); } catch { /* lokal */ } if (cur === c) drawBoard($('e-board'), now, false); }; send();
  r.after = true;
}
$('e-name').onsubmit = async e => { e.preventDefault(); const n = $('e-n').value.trim(); if (!n) return; $('e-name').hidden = true; try { await me.save(n); boardData = await store.leaderboard(cur.song.id); } catch { prefs.set('name', n); } drawBoard($('e-board'), await store.best(cur.song.id), false); };

// ---------- Anzeige ----------
let hudT = 0;
function hud(dt) {
  const r = race, car = r.car, tr = cur.tr; if (r.state === 'end' && r.after) return; $('h-time').textContent = fmt(car.done ? car.time : car.t); $('h-kmh').textContent = Math.round(car.speed * 3.6); hudT += dt; if (hudT < 0.1) return; hudT = 0;
  if (car.stuckT > 0.7 && !r.stuck && r.state === 'go') { r.stuck = true; pop('h-msg', touchOn ? 'Bremse halten: rückwärts' : 'S halten: rückwärts, R: letzter Checkpoint', 'hint'); } else if (!car.stuckT) r.stuck = false;
  const lead = car.fr.time - tr.t0 - car.t; if (car.t > 2) { $('h-lead').textContent = `${num(Math.abs(lead))} s ${lead >= 0 ? 'vor' : 'hinter'} dem Song`; $('h-lead').className = lead >= 0 ? 'good' : 'bad'; }
  $('h-combo').textContent = car.combo > 1 ? car.combo : ''; $('h-combot').textContent = car.combo > 1 ? 'Noten in Folge' : ''; 
  drawWave($('h-wave'), car.s / tr.len, [...r.ghosts.map(g => [g.at(car.t)[0] / tr.len, g.col]), [songPos(car.t) / tr.len, css(cur.pal.cap)], [car.s / tr.len, '#ffffff', 1]]);
}
function songPos(t) { const tr = cur.tr, T = tr.t0 + t; let a = 0, b = tr.n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (tr.time[m] <= T) a = m; else b = m; } return Math.min(tr.len, a * DS); }

// ---------- Bildschleife ----------
let last = 0, acc = 0, slow = 0, frames = 0; const lv = new Float32Array(12), beatNow = { pulse: 0, down: 0, kick: 0, snare: 0 };
// Was gerade aus dem Lautsprecher kommt, bestimmt, was leuchtet und wippt. T: Songzeit
function feel(T) {
  const tr = cur.tr, B = tr.beats, D = tr.drums; let i = tr._bi || 0; if (!B[i] || B[i].t > T) i = 0; while (i + 1 < B.length && B[i + 1].t <= T) i++; tr._bi = i; const o = beatNow, d = T - B[i].t; o.pulse = d < 0 ? 0 : Math.exp(-d * 7); let q = i; while (q > 0 && !B[q].down) q--; o.down = T < B[q].t ? 0 : Math.exp(-(T - B[q].t) * 5);
  let j = tr._di || 0; if (!D[j] || D[j].t > T) j = 0; while (j + 1 < D.length && D[j + 1].t <= T) j++; tr._di = j; o.kick = o.snare = 0; for (let k = j; k >= 0 && k > j - 8 && T - D[k].t < 0.5; k--) { if (D[k].t > T) continue; const e = D[k].v * Math.exp(-(T - D[k].t) * 11), n = D[k].k === 1 ? 'kick' : 'snare'; if (e > o[n]) o[n] = e; } return o;
}
function loop(now) {
  requestAnimationFrame(loop); if (!cur?.tr) return; const raw = last ? (now - last) / 1000 : 0.016; last = now; const dt = clamp(raw, 0.001, 0.1); readPad();
  let car, mode, shift = 0; const paused = race?.paused;
  if (race) { car = race.car; if (!paused) raceStep(dt); if (!race) return; mode = race.state === 'end' && race.after ? 'orbit' : 'chase'; for (const g of race.ghosts) { const q = g.at(car.t); world.poseGhost(g.mesh, q, g.at(car.t + 0.08), paused ? 0 : dt); if (Math.abs(q[0] - car.s) < 6 && Math.abs(q[1] - car.x) < 2.2) g.mesh.root.visible = false; if (g.mesh.tag && Math.abs(q[0] - car.s) < 6) g.mesh.tag.visible = false; } }
  else if (attract) { car = attract.car; acc += dt; let n = 0; while (acc >= STEP && n++ < 14) { acc -= STEP; car.step(attract.bot.input(car)); } if (n >= 14) acc = 0; for (const e of car.events) { if (e.type === 'pad') { world.hitPad(e.i); world.burst(car, 'pad'); } if (e.type === 'land') world.burst(car, 'land', 4); } car.events.length = 0; if (car.done && car.s > cur.tr.len + 90) { car.restart(); world.resetRun(); } mode = 'orbit'; } else return;
  if (mode === 'orbit' && innerWidth > 760 && view !== 'load') shift = (view === 'pause' ? 0 : 240);
  const h = race ? snd.heard() : null, now2 = h === null ? car.fr.time : clamp(h - cur.off, cur.tr.t0, cur.tr.t1), ft = feel(now2), sq = cur.tr.secs.findIndex(q => car.s < q.s1), si = sq < 0 ? cur.tr.secs.length - 1 : sq;
  if (si !== cur.sec) { cur.sec = si; world.section?.(si); if (race) { const q = cur.tr.secs[si], e = $('h-sec'); e.textContent = KINDS[q.kind]; e.className = ''; void e.offsetWidth; e.className = 'neu ' + q.kind; } }
  const V = cur.viz, vi = world.vizAt(now2) * 12, e = V.wave[vi / 12] / 255, k = 1 - Math.exp(-14 * dt); for (let i = 0; i < 12; i++) lv[i] += (V.land[vi + i] / 255 - lv[i]) * k;
  world.update({ car, dt: paused ? 0.0001 : dt, alpha: acc, pulse: ft.pulse * (0.35 + 0.65 * e), down: ft.down * (0.35 + 0.65 * e), kick: ft.kick, snare: ft.snare, energy: e, levels: lv, sec: si, brake: race?.inp?.brake, mode, shift }); if (race) hud(dt); world.render();
  // Bildqualität automatisch senken, wenn der Rechner nicht mitkommt
  if (prefs.get('qual', 'auto') === 'auto' && !paused && !document.hidden) { frames++; if (raw > 0.027) slow++; if (frames >= 80) { if (slow > 44 && world.quality > 0) world.setQuality(world.quality - 1); frames = slow = 0; } }
}

// ---------- Eingabe ----------
const MAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'drift', ShiftLeft: 'drift' };
$('keys').innerHTML = [['W oder Pfeil hoch', 'Gas'], ['A, D oder Pfeile', 'Lenken'], ['S oder Pfeil runter', 'Bremsen, im Stand rückwärts'], ['Gas, Lenken und kurz Bremse', 'Driften, solange du lenkst'], ['Bremse im Flug', 'Auto gerade stellen'], ['R', 'Zurück zum letzten Checkpoint'], ['Entf oder Rücktaste', 'Rennen neu starten'], ['C', 'Kamera wechseln'], ['M', 'Musik umschalten'], ['F', 'Vollbild'], ['Esc', 'Pause']].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
addEventListener('keydown', e => {
  if (e.target.matches?.('input:not([type=checkbox],[type=range],[type=file]),select') || $('settings').open) return; const k = MAP[e.code];
  if (view === 'race' && race) { if (k) { keys[k] = 1; e.preventDefault(); return; } if (e.repeat) return; if (e.code === 'KeyR' || e.code === 'Enter') { if (race.state === 'go' && !race.car.done) race.car.respawn(); e.preventDefault(); } else if (e.code === 'Backspace' || e.code === 'Delete') { e.preventDefault(); startRace(); } else if (e.code === 'Escape' || e.code === 'KeyP') pauseRace(true); else if (e.code === 'KeyC') { world.camMode = (world.camMode + 1) % 3; prefs.set('cam', world.camMode); } else if (e.code === 'KeyF') full(); else if (e.code === 'KeyM') pop('h-msg', 'Musik: ' + setMode(MODES[(MODES.findIndex(q => q[0] === snd.mode) + 1) % MODES.length][0])[1], 'hint'); return; }
  if (e.repeat) { if (view === 'end' && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault(); return; } if (view === 'pause' && (e.code === 'Escape' || e.code === 'KeyP')) pauseRace(false); else if (view === 'end' && (e.code === 'Backspace' || e.code === 'Delete')) { e.preventDefault(); startRace(); } else if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) full();
});
addEventListener('keyup', e => { const k = MAP[e.code]; if (k) keys[k] = 0; });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; }); document.addEventListener('visibilitychange', () => { if (document.hidden && view === 'race') pauseRace(true); last = 0; if (!document.hidden) freshen(); }); $('neu').onclick = reload;
const full = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {}); };
const pad = { steer: 0, gas: 0, brake: 0, drift: 0, b: [] };
function readPad() { let g = null; try { g = [...(navigator.getGamepads?.() || [])].find(x => x && x.connected); } catch { /* gesperrt */ } if (!g) { pad.steer = pad.gas = pad.brake = pad.drift = 0; return; } const ax = g.axes[0] || 0, B = i => g.buttons[i]?.pressed; pad.steer = Math.abs(ax) > 0.12 ? Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4 : (B(15) ? 1 : 0) - (B(14) ? 1 : 0); pad.gas = (g.buttons[7]?.value > 0.1 || B(0)) ? 1 : 0; pad.brake = (g.buttons[6]?.value > 0.1 || B(1)) ? 1 : 0; pad.drift = B(5) || B(2) ? 1 : 0; const hit = i => { const n = B(i), o = pad.b[i]; pad.b[i] = n; return n && !o; }; const y = hit(3), st = hit(9), se = hit(8); if (view === 'race' && race) { if (y && race.state === 'go') race.car.respawn(); if (st) pauseRace(true); if (se) startRace(); } else if (view === 'pause' && st) pauseRace(false); }
let touchOn = matchMedia('(pointer:coarse)').matches && 'ontouchstart' in window; if (touchOn) document.body.classList.add('touch');
for (const b of document.querySelectorAll('#touch button')) { const k = b.dataset.k, dn = e => { e.preventDefault(); if (k in keys) keys[k] = 1; else if (race && k === 'respawn' && race.state === 'go') race.car.respawn(); else if (k === 'pause') pauseRace(true); }, up = () => { if (k in keys) keys[k] = 0; }; b.addEventListener('pointerdown', dn); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up); }

// ---------- Menü ----------
const demoIds = new Map(), demoData = {};
function fillDemos(cols) { $('demos').replaceChildren(...DEMOS.map(([k, t, d]) => { const b = el('button'); b.type = 'button'; b.append(el('b', '', t), el('span', '', d)); const c = cols[k] || ['#444', '#fff']; b.style.setProperty('--c', c[0]); b.style.setProperty('--t', c[1]); b.onclick = () => openDemo(k); return b; })); }
let libJob = 0;
async function fillLibrary() {
  const j = ++libJob, { songs, online } = await store.library(); if (j !== libJob) return; $('net').textContent = online ? '' : 'Bestenliste offline'; $('lib').hidden = !songs.length;
  $('songs').replaceChildren(...songs.slice(0, 60).map(s => { const l = el('li'), b = el('button'); b.type = 'button'; b.append(el('b', '', s.title), el('span', 't', s.mine ? fmt(s.mine) : fmt(s.dur / 1000, 0)), el('span', '', s.artist || ' '), el('span', 't', s.rank ? `Platz ${s.rank} von ${s.players}` : s.bestName ? `${s.bestName}: ${fmt(s.best)}` : s.mine ? 'deine Zeit' : s.old ? 'neue Strecke' : 'noch nicht gefahren')); b.onclick = () => { snd.unlock(); openKnown(s.id); }; l.append(b); return l; }));
}
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
let over = 0; addEventListener('dragenter', e => { e.preventDefault(); over++; document.body.classList.add('over'); }); addEventListener('dragleave', () => { if (--over <= 0) { over = 0; document.body.classList.remove('over'); } }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); over = 0; document.body.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) openFile(f); else note('Aus Spotify oder dem Browser lässt sich kein Ton herausziehen. Du brauchst den Song als Datei, zum Beispiel als MP3.'); });
const toMenu = () => { loadJob++; stopRace(); snd.pause(); wantedId = null; note(''); history.replaceState(null, '', location.pathname + location.search); show('menu'); };
$('s-back').onclick = $('p-out').onclick = toMenu; $('e-out').onclick = toMenu; $('s-go').onclick = startRace; $('e-re').onclick = startRace; $('p-re').onclick = startRace; $('p-go').onclick = () => pauseRace(false);
$('s-share').onclick = async () => { const reg = store.registerSong(cur.song), u = location.origin + location.pathname + '#s-' + cur.song.id; try { await navigator.clipboard.writeText(u); $('s-share').textContent = 'Link kopiert'; } catch { $('s-share').textContent = u; } if (!await reg) $('s-share').textContent += '. Er geht erst, wenn die Bestenliste wieder erreichbar ist und du ihn dann noch einmal kopierst.'; setTimeout(() => { $('s-share').textContent = 'Link zu dieser Strecke kopieren'; }, 4000); };

// ---------- Musik beim Fahren ----------
const MODES = [['folgt', 'Folgt dem Auto', 'Fährst du langsamer, läuft auch der Song langsamer. Die Tonhöhe bleibt.'], ['platte', 'Wie ein Plattenspieler', 'Fährst du langsamer, wird der Song langsamer und tiefer.'], ['original', 'Originaltempo', 'Der Song behält sein Tempo. Bleibst du hängen, wartet er im Takt.']];
function setMode(k, save = true) { const m = MODES.find(q => q[0] === k) || MODES[0]; snd.setMode(m[0]); if (save) prefs.set('musik', m[0]); $('o-mode').value = m[0]; $('o-modet').textContent = m[2]; $('s-modet').textContent = m[2] + (touchOn ? '' : ' Beim Fahren wechselst du mit M.'); for (const i of $('s-mode').querySelectorAll('input')) i.checked = i.value === m[0]; return m; }
$('o-mode').replaceChildren(...MODES.map(([k, t]) => new Option(t, k))); $('o-mode').onchange = e => setMode(e.target.value);
$('s-mode').append(...MODES.map(([k, t]) => { const l = el('label'), i = el('input'); i.type = 'radio'; i.name = 'musik'; i.value = k; i.onchange = () => setMode(k); l.append(i, el('span', '', t)); return l; })); setMode(prefs.get('musik', 'folgt'), false);

// ---------- Einstellungen ----------
const openSet = () => { $('o-name').value = me.name; $('o-music').value = prefs.get('vMusic', 90); $('o-fx').value = prefs.get('vFx', 60); $('o-qual').value = String(prefs.get('qual', 'auto')); $('o-code').value = me.secret; $('settings').showModal(); };
$('b-set').onclick = $('p-set').onclick = openSet; $('o-music').oninput = e => { prefs.set('vMusic', +e.target.value); snd.vol.music = e.target.value / 100; snd.applyVol(); }; $('o-fx').oninput = e => { prefs.set('vFx', +e.target.value); snd.vol.fx = e.target.value / 100; snd.applyVol(); };
$('o-qual').onchange = e => { const v = e.target.value; prefs.set('qual', v); world.setQuality(v === 'auto' ? 2 : +v); };
$('o-copy').onclick = async () => { try { await navigator.clipboard.writeText($('o-code').value); $('o-copy').textContent = 'Kopiert'; setTimeout(() => { $('o-copy').textContent = 'Kopieren'; }, 2500); } catch { $('o-code').select(); } };
$('settings').addEventListener('close', async () => { const n = $('o-name').value.trim(), c = $('o-code').value.trim(); if (c && c !== me.secret) { let ok = null; const old = me.id && me.secret; try { ok = await me.adopt(c); } catch { /* offline */ } note(ok ? `Willkommen zurück, ${me.name}.` + (old ? ` Der bisherige Code dieses Geräts war ${old}` : '') : ok === false ? 'Diesen Spieler-Code gibt es nicht. Dein bisheriger bleibt aktiv.' : 'Keine Verbindung zur Bestenliste. Dein bisheriger Code bleibt aktiv, versuch es später noch einmal.'); if (view === 'menu') fillLibrary(); return; } if (n !== me.name) { prefs.set('name', n); if (n) me.save(n).catch(() => {}); } });

// ---------- Start ----------
if (BUILD.am) $('build').textContent = 'Fassung vom ' + new Date(BUILD.am).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
const hashId = () => /^#s-([0-9a-f]{16})$/.exec(location.hash)?.[1];
addEventListener('hashchange', () => {           // Link im offenen Spiel eingefügt oder Zurück-Taste des Browsers
  const id = hashId(); if (id) { if (id !== cur?.song?.id || view === 'menu') openKnown(id); }
  else if (view === 'race') { history.pushState(null, '', '#s-' + cur.song.id); pauseRace(true); } else if (view !== 'menu') toMenu();
});
addEventListener('resize', () => { world.resize(); if (cur?.tr && view === 'song') drawWave($('s-wave'), 1, 0); });
(async () => {
  const q = prefs.get('qual', 'auto'); if (q !== 'auto') world.setQuality(+q); fillDemos({}); show('menu'); requestAnimationFrame(loop); store.flush().catch(() => {}); const want = hashId();
  const l = await Promise.all(DEMOS.map(async ([k]) => { const d = await (await fetch(`songs/${k}.json${V}`)).json(); d.viz.land = b64dec(d.viz.land); d.viz.wave = b64dec(d.viz.wave); demoData[k] = d; demoIds.set(d.id, k); return [k, d]; })).catch(e => { console.warn(e); return []; });
  if (l.length) { const cols = {}; for (const [k, d] of l) { const p = paletteFor(d.bp); cols[k] = [css(p.car), k === 'neonjagd' ? css(p.car2) : css(p.car2)]; } fillDemos(cols); if (want) await openKnown(want); if (!cur?.tr) { const [, d] = l[0]; cur = { off: 0 }; setTrack({ id: d.id, title: d.title, artist: d.artist, dur: d.bp.dur, bp: d.bp, fp: d.fp }, d.viz); } }
  else if (want) await openKnown(want);
})();
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { MT: { auto: null, world, snd, store, get race() { return race; }, get cur() { return cur; }, get view() { return view; }, openFile, startRace, keys, Bot, simulate } });
