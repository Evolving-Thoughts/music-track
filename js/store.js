// Speicher: Bestzeiten liegen sofort im Browser und wandern dann in die gemeinsame Bestenliste (Supabase).
// Fällt das Netz aus, spielt sich alles lokal ab, und offene Zeiten werden später nachgereicht.
import { compareFp, songId, ANALYSIS_VERSION } from './analysis.js?v=97a1be14';
import { buildTrack } from './track.js?v=97a1be14';

const URL_ = 'https://sndupxzmskgpkbrmknpx.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_3Evp21F30UNlD1uqaHS8qA_d6rmNJyO';    // öffentlicher Schlüssel, darf im Code stehen
const SAME = 0.3;                                                  // darunter gilt: dieselbe Aufnahme

export async function rpc(fn, args = {}, ms = 9000) {
  const r = await fetch(URL_ + fn, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(ms) });
  if (!r.ok) { const why = (await r.json().catch(() => ({}))).message; throw Object.assign(new Error(fn + ' ' + r.status + ' ' + (why || '')), { status: r.status, why }); } return r.json();
}

// ---- kleiner IndexedDB-Schrank mit localStorage als Ersatz ----
let dbp; const mem = new Map();
const idb = () => dbp ||= new Promise((ok, no) => { const q = indexedDB.open('music-track', 1); q.onupgradeneeded = () => { q.result.createObjectStore('kv'); }; q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const tx = async (mode, fn) => { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
export async function get(k) { try { const v = await tx('readonly', s => s.get(k)); return v === undefined ? mem.get(k) : v; } catch { return mem.get(k); } }
export async function set(k, v) { mem.set(k, v); try { await tx('readwrite', s => s.put(v, k)); } catch { /* nur im Arbeitsspeicher */ } }
export async function del(k) { mem.delete(k); try { await tx('readwrite', s => s.delete(k)); } catch { /* egal */ } }
export async function keys(prefix) { let a = []; try { a = await tx('readonly', s => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))); } catch { /* leer */ } return [...new Set([...a, ...[...mem.keys()].filter(k => k.startsWith(prefix))])]; }

export const prefs = {
  data: (() => { try { return JSON.parse(localStorage.getItem('mt.prefs')) || {}; } catch { return {}; } })(),
  get(k, d) { return this.data[k] ?? d; },
  set(k, v) { try { Object.assign(this.data, JSON.parse(localStorage.getItem('mt.prefs'))); } catch { /* egal */ } this.data[k] = v; try { localStorage.setItem('mt.prefs', JSON.stringify(this.data)); } catch { /* egal */ } },
};

// ---- Spieler ----
export const me = {
  get secret() { let s = prefs.get('secret'); if (!s) { const b = crypto.getRandomValues(new Uint8Array(15)); s = 'mt-' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('').match(/.{5}/g).join('-'); prefs.set('secret', s); } return s; },
  get name() { return prefs.get('name', ''); }, id: prefs.get('pid', null), known: false,
  async save(name) { if (name !== undefined) { prefs.set('name', name.trim().slice(0, 20)); prefs.set('renamed', true); } this.id = await rpc('save_player', { p_secret: this.secret, p_name: this.name || 'Gast' }); prefs.set('renamed', false); prefs.set('pid', this.id); this.known = true; return this.id; },
  async ensure() { if (this.known) return this.id; if (!prefs.get('renamed')) { const r = (await rpc('whoami', { p_secret: this.secret }))[0]; if (r && (r.name !== 'Gast' || !this.name)) { if (r.name !== 'Gast') prefs.set('name', r.name); prefs.set('pid', this.id = r.id); this.known = true; return this.id; } } return this.save(); },
  // Auf einem anderen Rechner weiterspielen: Spieler-Code eingeben
  async adopt(code) { code = code.trim(); const r = await rpc('whoami', { p_secret: code }); if (!r.length) return false; prefs.set('oldSecret', this.secret); prefs.set('secret', code); prefs.set('name', r[0].name); prefs.set('pid', r[0].id); this.id = r[0].id; this.known = true; return true; },
};

// ---- Songs: Gibt es diese Aufnahme schon? ----
const same = (s, a) => { if (s.id === a.id) return { ber: 0, shift: 0 }; if (Math.abs(s.dur - a.bp.dur) > 9000) return null; try { const c = compareFp(s.fp, a.fp); return c.ber < SAME ? c : null; } catch { return null; } };
export const usable = s => { try { if (s.bp.v !== ANALYSIS_VERSION || songId(s.bp) !== s.id || s.bp.dur !== s.dur) return false; const tr = buildTrack(s.bp); return tr.len > 100 && tr.pads.length > 0; } catch { return false; } };      // kaputte Einträge überspringen
export async function resolveSong(a, want) {       // a: Analyse der eigenen Datei
  const own = { id: a.id, title: a.title, artist: a.artist, dur: a.bp.dur, bp: a.bp, fp: a.fp }; let online = false;
  const pick = async (l, full) => { for (const s of l) { const c = same(s, a); if (!c) continue; const x = s.id === a.id ? { ...own, title: s.title, artist: s.artist } : await full(s); if (x && (x.id === a.id || usable(x))) return { song: x, shift: c.shift, found: true }; } return null; };
  try {
    // Der Server liefert die ältesten Einträge zuerst. So treffen sich alle auf derselben Strecke, nur ein geteilter Link geht vor.
    const list = (await rpc('find_songs', { p_id: a.id, p_dur: a.bp.dur })).map(s => ({ ...s, dur: s.dur_ms })).sort((x, y) => (y.id === want) - (x.id === want)); online = true;
    const m = await pick(list, async s => { const r = (await rpc('get_song', { p_id: s.id }))[0]; return r && { id: r.id, title: r.title, artist: r.artist, dur: r.dur_ms, par: r.par_ms, bp: r.bp, fp: r.fp }; });
    if (m) { m.song.shared = true; await set('song:' + m.song.id, m.song); return { ...m, online }; }
  } catch (e) { console.warn('Bestenliste nicht erreichbar:', e.message); }
  const locals = (await Promise.all((await keys('song:')).map(get))).filter(Boolean); if (online) for (const l of locals) l.shared = false;
  const m = await pick(locals.sort((x, y) => (y.id === a.id) - (x.id === a.id)), async s => s); return m ? { ...m, online } : { song: own, shift: 0, found: false, online };
}
export const saveSong = s => set('song:' + s.id, s);        // nur auf diesem Rechner
export async function registerSong(s) {                      // für alle: erst beim Losfahren oder wenn der Link geteilt wird
  await saveSong(s); if (s.shared) return true;
  try { await me.ensure(); await rpc('add_song', { p_secret: me.secret, p_id: s.id, p_title: s.title, p_artist: s.artist || '', p_dur: s.dur, p_par: s.par, p_bp: s.bp, p_fp: s.fp }); s.shared = true; await set('song:' + s.id, s); return true; } catch (e) { console.warn('Song nicht geteilt:', e.message); return false; }
}

// ---- Bestzeiten ----
export const best = id => get('best:' + id);
export async function submit(song, run) {      // run: { time, splits, hits, falls, ghost }
  const old = await best(song.id), better = !old || run.time < old.time; if (better) await set('best:' + song.id, { ...run, date: Date.now(), pending: true });
  const out = { better, old: old?.time, online: false, refused: false };
  try { Object.assign(out, await send(song, better ? run : old), { online: true }); } catch (e) { out.refused = e.status >= 400 && e.status < 500; console.warn('Zeit nicht eingetragen:', e.message); }
  return out;
}
async function send(s, r) {                       // Song eintragen, falls der Server ihn nicht (mehr) kennt
  await registerSong(s); try { return await push(s.id, r); } catch (e) { if (e.why !== 'song' || !s.shared) throw e; s.shared = false; await registerSong(s); return push(s.id, r); }
}
async function push(id, r) {
  await me.ensure(); const q = (await rpc('submit_score', { p_secret: me.secret, p_song: id, p_time: Math.round(r.time * 1000), p_splits: r.splits.map(x => Math.round(x * 1000)), p_hits: r.hits, p_falls: r.falls, p_ghost: r.ghost }))[0];
  const b = await best(id); if (b && b.time === r.time) await set('best:' + id, { ...b, pending: false }); return { rank: q?.rank, total: q?.total };
}
export async function flush() { for (const k of await keys('best:')) { const b = await get(k), id = k.slice(5); if (b?.pending) { try { const s = await get('song:' + id); if (s?.bp?.v === ANALYSIS_VERSION) await send(s, b); } catch (e) { if (!(e.status >= 400 && e.status < 500)) return; } } } }
export const leaderboard = id => rpc('leaderboard', { p_song: id });
export const ghostOf = async (id, player) => (await rpc('get_ghost', { p_song: id, p_player: player }))[0];

// Stammt eine Strecke vom Server noch aus einer früheren Fassung des Streckenbauers? Die Antwort ändert sich nie, einmal fragen reicht
async function current(id) { let v = await get('v:' + id); if (v === undefined) { const s = (await rpc('get_song', { p_id: id }))[0]; v = s?.bp?.v; if (v === undefined) return false; await set('v:' + id, v); } return v === ANALYSIS_VERSION; }
export async function library() {              // eigene Songs plus alles, was Freunde gefahren sind
  const out = new Map(); for (const k of await keys('song:')) { const s = await get(k); if (!s) continue;
    if (s.bp?.v !== ANALYSIS_VERSION) { if ((await audioIds()).has(s.id)) out.set(s.id, { id: s.id, title: s.title, artist: s.artist, dur: s.dur, last: s.added || 0, old: true }); continue; }      // Strecke aus einer früheren Fassung: aus der Tondatei neu bauen
    const b = await best(s.id); out.set(s.id, { id: s.id, title: s.title, artist: s.artist, dur: s.dur, par: s.par, mine: b?.time, last: b?.date || s.added || 0 }); }
  let online = true; try { const list = await rpc('song_list', { p_secret: me.secret }), now = await Promise.all(list.map(r => out.has(r.id) ? !out.get(r.id).old : current(r.id))); for (const [i, r] of list.entries()) { if (!now[i]) continue; const o = out.get(r.id) || { id: r.id, title: r.title, artist: r.artist, dur: r.dur_ms, par: r.par_ms, last: 0 }; o.players = r.players; o.best = r.best_ms / 1000; o.bestName = r.best_name; o.rank = r.my_rank; if (r.my_ms && !(o.mine < r.my_ms / 1000)) o.mine = r.my_ms / 1000; o.last = Math.max(o.last, Date.parse(r.last_at)); out.set(r.id, o); } } catch { online = false; }
  return { songs: [...out.values()].sort((a, b) => b.last - a.last), online };
}

// ---- Tondateien bleiben auf diesem Rechner, damit man nicht jedes Mal neu suchen muss ----
export async function keepAudio(id, file) { await set('audio:' + id, file); const l = (await get('audiolist') || []).filter(x => x !== id); l.push(id); while (l.length > 40) await del('audio:' + l.shift()); await set('audiolist', l); }
export async function outdated(title, dur) { const o = []; for (const k of await keys('song:')) { const s = await get(k); if (s && s.bp?.v !== ANALYSIS_VERSION && s.title === title && s.dur === dur) o.push(s.id); } return o; }      // dieselbe Datei aus einer früheren Fassung
export const forget = async id => { await del('song:' + id); await del('audio:' + id); };
export const audioOf = id => get('audio:' + id);
export const audioIds = async () => new Set(await get('audiolist') || []);
