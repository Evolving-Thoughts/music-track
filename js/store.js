// Speicher: Bestzeiten liegen sofort im Browser und wandern dann in die gemeinsame Bestenliste (Supabase).
// Fällt das Netz aus, spielt sich alles lokal ab, und offene Zeiten werden später nachgereicht.
import { compareFp, songId } from './analysis.js';

const URL_ = 'https://sndupxzmskgpkbrmknpx.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_3Evp21F30UNlD1uqaHS8qA_d6rmNJyO';    // öffentlicher Schlüssel, darf im Code stehen
const SAME = 0.3;                                                  // darunter gilt: dieselbe Aufnahme

export async function rpc(fn, args = {}, ms = 9000) {
  const r = await fetch(URL_ + fn, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(fn + ' ' + r.status); return r.json();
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
  set(k, v) { this.data[k] = v; try { localStorage.setItem('mt.prefs', JSON.stringify(this.data)); } catch { /* egal */ } },
};

// ---- Spieler ----
export const me = {
  get secret() { let s = prefs.get('secret'); if (!s) { const b = crypto.getRandomValues(new Uint8Array(15)); s = 'mt-' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('').match(/.{5}/g).join('-'); prefs.set('secret', s); } return s; },
  get name() { return prefs.get('name', ''); }, id: prefs.get('pid', null), known: false,
  async save(name) { if (name !== undefined) prefs.set('name', name.trim().slice(0, 20)); this.id = await rpc('save_player', { p_secret: this.secret, p_name: this.name || 'Gast' }); prefs.set('pid', this.id); this.known = true; return this.id; },
  async ensure() { if (!this.known) await this.save(); return this.id; },
  // Auf einem anderen Rechner weiterspielen: Spieler-Code eingeben
  async adopt(code) { code = code.trim(); const r = await rpc('whoami', { p_secret: code }); if (!r.length) return false; prefs.set('secret', code); prefs.set('name', r[0].name); prefs.set('pid', r[0].id); this.id = r[0].id; this.known = true; return true; },
};

// ---- Songs: Gibt es diese Aufnahme schon? ----
export async function resolveSong(a) {       // a: Analyse der eigenen Datei
  const near = (l, dur) => { let b = null; for (const s of l) { if (Math.abs(s.dur - dur) > 9000) continue; if (s.id === a.id) return { s, ber: 0, shift: 0 }; const c = compareFp(s.fp, a.fp); if (c.ber < SAME && (!b || c.ber < b.ber)) b = { s, ...c }; } return b; };
  const locals = (await Promise.all((await keys('song:')).map(get))).filter(Boolean); let online = false;
  try {
    const list = (await rpc('find_songs', { p_id: a.id, p_dur: a.bp.dur })).map(s => ({ ...s, dur: s.dur_ms })); online = true; const m = near(list, a.bp.dur);
    if (m) { let s = locals.find(l => l.id === m.s.id); if (!s) { const r = (await rpc('get_song', { p_id: m.s.id }))[0]; if (r && songId(r.bp) === r.id) s = { id: r.id, title: r.title, artist: r.artist, dur: r.dur_ms, par: r.par_ms, bp: r.bp, fp: r.fp }; } if (s) { await set('song:' + s.id, { ...s, shared: true }); return { song: s, shift: m.shift, found: true, online }; } }
  } catch (e) { console.warn('Bestenliste nicht erreichbar:', e.message); }
  const m = near(locals, a.bp.dur); if (m) return { song: m.s, shift: m.shift, found: true, online };
  return { song: { id: a.id, title: a.title, artist: a.artist, dur: a.bp.dur, bp: a.bp, fp: a.fp }, shift: 0, found: false, online };
}
export const saveSong = s => set('song:' + s.id, s);        // nur auf diesem Rechner
export async function registerSong(s) {                      // für alle: erst wenn eine Zeit gefahren oder der Link geteilt wird
  await saveSong(s); if (s.shared) return;
  try { await me.ensure(); await rpc('add_song', { p_secret: me.secret, p_id: s.id, p_title: s.title, p_artist: s.artist || '', p_dur: s.dur, p_par: s.par, p_bp: s.bp, p_fp: s.fp }); s.shared = true; await set('song:' + s.id, s); } catch (e) { console.warn('Song nicht geteilt:', e.message); }
}

// ---- Bestzeiten ----
export const best = id => get('best:' + id);
export async function submit(song, run) {      // run: { time, splits, hits, falls, ghost }
  const old = await best(song.id), better = !old || run.time < old.time; if (better) await set('best:' + song.id, { ...run, date: Date.now(), pending: true });
  const out = { better, old: old?.time, online: false };
  try { await registerSong(song); Object.assign(out, await push(song.id, better ? run : old), { online: true }); } catch (e) { console.warn('Zeit wartet auf Netz:', e.message); }
  return out;
}
async function push(id, r) {
  await me.ensure(); const q = (await rpc('submit_score', { p_secret: me.secret, p_song: id, p_time: Math.round(r.time * 1000), p_splits: r.splits.map(x => Math.round(x * 1000)), p_hits: r.hits, p_falls: r.falls, p_ghost: r.ghost }))[0];
  const b = await best(id); if (b && b.time === r.time) await set('best:' + id, { ...b, pending: false }); return { rank: q?.rank, total: q?.total };
}
export async function flush() { for (const k of await keys('best:')) { const b = await get(k), id = k.slice(5); if (b?.pending) { try { const s = await get('song:' + id); if (s) await registerSong(s); await push(id, b); } catch { return; } } } }
export const leaderboard = id => rpc('leaderboard', { p_song: id });
export const ghostOf = async (id, player) => (await rpc('get_ghost', { p_song: id, p_player: player }))[0];

export async function library() {              // eigene Songs plus alles, was Freunde gefahren sind
  const out = new Map(); for (const k of await keys('song:')) { const s = await get(k); if (!s) continue; const b = await best(s.id); out.set(s.id, { id: s.id, title: s.title, artist: s.artist, dur: s.dur, par: s.par, mine: b?.time, last: b?.date || s.added || 0 }); }
  let online = true; try { for (const r of await rpc('song_list', { p_secret: me.secret })) { const o = out.get(r.id) || { id: r.id, title: r.title, artist: r.artist, dur: r.dur_ms, par: r.par_ms, last: 0 }; o.players = r.players; o.best = r.best_ms / 1000; o.bestName = r.best_name; o.rank = r.my_rank; if (r.my_ms && !(o.mine < r.my_ms / 1000)) o.mine = r.my_ms / 1000; o.last = Math.max(o.last, Date.parse(r.last_at)); out.set(r.id, o); } } catch { online = false; }
  return { songs: [...out.values()].sort((a, b) => b.last - a.last), online };
}

// ---- Tondateien bleiben auf diesem Rechner, damit man nicht jedes Mal neu suchen muss ----
export async function keepAudio(id, file) { await set('audio:' + id, file); const l = (await get('audiolist') || []).filter(x => x !== id); l.push(id); while (l.length > 40) await del('audio:' + l.shift()); await set('audiolist', l); }
export const audioOf = id => get('audio:' + id);
export const audioIds = async () => new Set(await get('audiolist') || []);
