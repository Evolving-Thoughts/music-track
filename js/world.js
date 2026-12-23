// Alles, was man sieht: Straße, Tore, Noten, Melodielinie, Lichtpfosten, Autos, Funken, Kamera. Das Stadion ringsum baut stadion.js.
import * as T from '../vendor/three.min.js?v=7fff7fbf';
import { DS, E } from './track.js?v=5844965f';
import { frame, surface } from './physics.js?v=5844965f';
import { makeCar, poseCar, springBody } from './car.js?v=5844965f';
import { roadAt, COLS } from './road.js?v=5844965f';
import { clamp, lerp } from './dmath.js?v=5844965f';
import { Stadion, FOG, HASH, TRUSS, END, col, V3, hotOf, calmOf, ledOf, KIND_NAMES } from './stadion.js?v=5844965f';
export { PALETTES, paletteFor } from './stadion.js?v=5844965f';

const calmUser = matchMedia('(prefers-reduced-motion:reduce)').matches;
// Licht auf allem, was fest steht: Tageslicht plus Flutlicht
const LIT = `uniform vec3 uSun;uniform float uAmb,uLight,uHot;float lit(vec3 n){return uAmb*(.50+.42*max(dot(n,uSun),0.)+.12*n.y)+uLight*(.40+.12*uHot+.10*n.y);}`;

export class World {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.outputColorSpace = T.SRGBColorSpace;
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(65, 1, 0.3, 4200);
    const f = v => ({ value: v }); this.u = { uFog: f(col(0)), uFogUp: f(col(0)), uFogD: f(.0004), uTime: f(0), uPulse: f(0), uDown: f(0), uKick: f(0), uSnare: f(0), uCar: f(0), uSpeed: f(40), uCarP: f(V3()), uLv: f(new Float32Array(12)), uSun: f(V3(.52, .52, -.68).normalize()), uEnergy: f(0), uHot: f(0), uCalm: f(0), uSec: f(col(0xffffff)), uLight: f(0), uAmb: f(1) };
    this.hemi = new T.HemisphereLight(0xffffff, 0x445566, 1.7); this.sun = new T.DirectionalLight(0xffffff, 2.4); this.scene.add(this.hemi, this.sun);
    this.camDir = V3(0, 0, -1); this.camUp = V3(0, 1, 0); this.shake = 0; this.fov = 65; this.camMode = 0; this.quality = 2; this.bloomOn = true; this.title = '';
    this.group = null; this.tmp = { a: V3(), b: V3(), c: V3(), f: {}, g: {} }; this.makeSky(); this.std = new Stadion(this); this.makeSpeedLines(); this.resize();
  }
  // ---------- Bildqualität ----------
  setQuality(q) { this.quality = clamp(q, 0, 2); this.resize(); }
  resize(w = innerWidth, h = innerHeight) {
    const pr = Math.min(devicePixelRatio || 1, [0.8, 1.15, 1.75][this.quality]); this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    if (this.quality > 0 && this.bloomOn) {
      if (!this.comp) { const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }); this.comp = new T.EffectComposer(this.r, rt); this.comp.addPass(new T.RenderPass(this.scene, this.cam)); this.bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), .3, .5, 1); this.comp.addPass(this.bloom); this.comp.addPass(new T.OutputPass()); }
      this.comp.setPixelRatio(pr); this.comp.setSize(w, h);
    }
  }
  render() { if (this.comp && this.quality > 0 && this.bloomOn) this.comp.render(); else this.r.render(this.scene, this.cam); }

  mat(vs, fs, uniforms = {}, o = {}) { return new T.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { ...this.u, ...uniforms }, ...o }); }

  makeSky() {
    const m = this.sky = this.mat(`varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
      `varying vec3 vD;uniform vec3 uTop,uLow,uSunC,uSun,uSec;uniform float uTime,uHot,uNight,uPulse,uDown;${HASH}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(vD);float y=max(d.y,0.);vec3 c=mix(uLow,uTop,pow(smoothstep(0.,.7,y),.55));
      float s=dot(d,uSun);c+=uSunC*(pow(max(s,0.),9.)*.13+pow(max(s,0.),90.)*.3)*(1.-uNight*.85);c=mix(c,uSunC*1.4,smoothstep(.9985,.9992,s)*(1.-uNight*.2));
      if(d.y>.015){vec2 q=d.xz/(d.y+.14);float w=n(q*1.1+uTime*.010)*.56+n(q*2.7-uTime*.008)*.28+n(q*6.3)*.16;vec3 cl=mix(mix(uLow,uSunC,.5)*1.02,uTop,.35*smoothstep(.62,.9,w));c=mix(c,cl,smoothstep(.52,.74,w)*.72*smoothstep(.015,.25,d.y)*(1.-uNight*.86));
      if(uNight>.5){vec2 g=floor(d.xz/(d.y+.4)*150.);float r=h21(g);c+=vec3(.9)*step(.9972,r)*(.4+.6*fract(r*91.+uTime*.3))*smoothstep(.1,.4,d.y);}}
      c+=uSec*uHot*uDown*.035*uNight;gl_FragColor=vec4(c,1.);${END}}`, { uTop: { value: col(0) }, uLow: { value: col(0) }, uSunC: { value: col(0) }, uNight: { value: 0 } }, { side: T.BackSide, depthWrite: false });
    const s = new T.Mesh(new T.SphereGeometry(10, 32, 20), m); s.frustumCulled = false; s.renderOrder = -10; this.scene.add(s);
  }

  // ---------- Welt zum Lied ----------
  build(tr, viz, pal) {
    if (this.group) { this.scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.uniforms?.uT?.value?.dispose?.(); o.material.map?.dispose(); o.material.dispose(); } }); }
    this.group = new T.Group(); this.scene.add(this.group); this.tr = tr; this.viz = viz; this.pal = pal; this.secI = -1; this.punch = 0; this.lastCar = null;
    const s = this.sky.uniforms, u = this.u, L = pal.light; s.uTop.value.set(pal.top); s.uLow.value.set(pal.low); s.uSunC.value.set(pal.sun); s.uNight.value = L > .9 ? 1 : 0; u.uSun.value.set(...pal.sunDir).normalize();
    u.uFog.value.set(pal.low); u.uFogUp.value.set(pal.low).lerp(col(pal.top), .35); u.uFogD.value = .00036; u.uLight.value = L; u.uAmb.value = 1 - .62 * L; this.hemi.color.set(L > .9 ? 0xcfdcff : 0xffffff); this.hemi.groundColor.set(pal.colA); this.hemiI = this.hemi.intensity = pal.hemi; this.sun.color.set(pal.sun); this.sun.intensity = pal.sunI;
    if (this.bloom) { this.bloom.strength = pal.bloom; this.bloom.threshold = .95; this.bloom.radius = .45; }
    this.std.title = this.title; this.std.build(this.group, tr, viz, pal); this.kinds = this.std.kinds;
    this.buildRoad(); this.buildGates(); this.buildLine(); this.buildPosts(); this.buildPads(); this.buildBlocks(); this.buildCar(); this.buildFx();
    this.camDir.set(tr.tx[2], tr.ty[2], tr.tz[2]); this.camUp.set(0, 1, 0); this.section(0, true); u.uHot.value = hotOf(this.kinds[0]); u.uCalm.value = calmOf(this.kinds[0]); u.uSec.value.set(ledOf(this.kinds[0]));
  }
  vizAt(time) { const v = this.viz; return clamp(Math.floor((time + (v.off || 0)) / v.step), 0, v.wave.length - 1); }

  // Das Auto fährt in einen neuen Abschnitt: Licht, Farben, Publikum und Videowände wechseln
  section(i, first = false) { if (i === this.secI || !this.kinds[i]) return; this.secI = i; document.documentElement.style.setProperty('--sec', '#' + col(ledOf(this.kinds[i])).getHexString()); this.std.section(i, this.lastCar, first); if (!first && this.lastCar && this.kinds[i] === 'refrain') this.burst(this.lastCar, 'konfetti'); }

  buildRoad() {
    const tr = this.tr, pal = this.pal, n = tr.n, H = 1.1;
    // Beat-Phase je Streckenpunkt
    const bp = new Float32Array(n), bl = new Float32Array(n); let b = 0; for (let i = 0; i < n; i++) { const s = i * DS; while (b + 2 < tr.beats.length && tr.beats[b + 1].s <= s) b++; const l = tr.beats[b + 1].s - tr.beats[b].s; bp[i] = b + (s - tr.beats[b].s) / l; bl[i] = l; }
    const downOff = tr.beats.findIndex(q => q.down), sk = this.kinds.map(k => [k === 'refrain' ? 1 : 0, calmOf(k), k === 'aufbau' ? 1 : 0]);
    const mat = this.roadMat = this.mat(`attribute vec4 aA,aB;attribute vec3 aC;varying vec4 vA,vB;varying vec3 vN,vW,vC;void main(){vA=aA;vB=aB;vC=aC;vN=normal;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec4 vA,vB;varying vec3 vN,vW,vC;uniform vec3 uRoad,uRail,uAcc,uSec;uniform float uTime,uPulse,uDown,uKick,uCar,uMeter,uOff,uLen,uCalm;${FOG}${HASH}${LIT}
      float ln(float d,float w,float a){return clamp((w-d)/a+.5,0.,1.)*min(1.,2.*w/a);}
      void main(){float x=vA.x,s=vA.y,hw=vA.z,fl=vA.w;vec3 nn=normalize(vN);float li=lit(nn);vec3 c;
      if(fl<.5||fl>1.5){float ax=abs(x),px=fwidth(x)+.001,ps=fwidth(s)+.001,hot=vC.x,cal=vC.y,bld=vC.z,eg=hw-ax;
        // Asphaltplatten: feines Korn, leicht verschiedene Töne, Fugen
        float grain=mix(h21(floor(vec2(x*9.,s*9.)))*.6+h21(floor(vec2(x*3.,s*3.)))*.4,.5,smoothstep(.12,.6,ps));vec2 pn=vec2(floor(x/4.+64.),floor(s/8.));
        c=uRoad*(.88+.22*grain)*(.95+.10*h21(pn))*mix(1.,1.7,hot)*mix(1.,.62,cal);c=mix(c,c*vec3(.86,.94,1.18),cal*.7);
        c*=1.-.20*smoothstep(.75,.0,abs(ax-1.15))*(1.-hot*.5);
        float jt=max(ln(abs(fract(s/8.+.5)-.5)*8.,.05,ps),ln(abs(fract(x/4.+.5)-.5)*4.,.035,px));c*=1.-.42*jt;
        // Schläge als Querlinien, die Eins dick und farbig
        float bt=vB.x,db=abs(fract(bt+.5)-.5)*vB.y,dn=step(mod(floor(bt+.5)-uOff+uMeter*4.,uMeter),.5),near=exp(-abs(s-uCar-24.)/40.);float inn=clamp((eg-1.25)/px,0.,1.);
        float bar=ln(db,.17+.43*dn,ps)*inn;c=mix(c,mix(vec3(.86),mix(vec3(1.),uSec,.8)*1.05,dn),bar*(.34+.46*dn+near*uPulse*.3)*(1.-cal*.45));
        c=mix(c,vec3(.86),ln(ax,.09,px)*step(.55,fract(s/10.))*(1.-hot)*.7);
        // Rand: weiße Linie, in Kurven rot-weiße Randsteine, im Refrain leuchtend
        float cur=smoothstep(4.,6.,abs(vB.w)),kb=mix(step(.5,fract(s/4.)),.5,smoothstep(1.,3.,ps));vec3 edge=mix(uRoad*.62,mix(vec3(.92),uRail,kb),cur);
        vec3 hz=mix(vec3(.05),uAcc,mix(step(.5,fract((s+x*sign(x)*2.)/3.)),.5,smoothstep(.8,2.4,ps)));edge=mix(edge,hz,bld);edge=mix(edge,uSec*(.70+.55*uPulse*uHot+uLight*.35),hot*.92);
        float out1=clamp((.80-eg)/px+.5,0.,1.);c=mix(c,edge,out1);c=mix(c,vec3(.95),ln(abs(eg-1.0),.17,px)*(1.-cal*.35));
        if(fl>1.5){float ch=fract((s-ax*1.25)/8.-uTime*2.);float w=smoothstep(.0,.06+ps*.1,ch)*smoothstep(.52+ps*.1,.46,ch);float mid=clamp((min(hw*.62,6.)-ax)/px+.5,0.,1.),rim=mid-clamp((min(hw*.62,6.)-.34-ax)/px+.5,0.,1.);vec3 tb=mix(vec3(.055,.06,.075),uAcc*1.05,w);tb=mix(tb,uRail*1.1,rim);c=mix(c,tb*(1.+uPulse*.35*w),mid);}
        if(s<21.&&s>12.||abs(s-uLen)<4.){vec2 q=floor(vec2(x/1.5+40.,s/1.5));c=mix(vec3(.93),vec3(.05),mod(q.x+q.y,2.));}
        c*=li;c*=1.+uDown*uHot*hot*.16*exp(-abs(s-uCar)/60.);c+=uSec*near*uPulse*.05*hot;
      }else{float g=step(.82,fract(s/4.));c=mix(vec3(.20,.22,.25),vec3(.34,.36,.40),g)*(.35+.65*li);}
      gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uRoad: { value: col(pal.asph) }, uAcc: { value: col(pal.acc) }, uRail: { value: col(pal.rail) }, uMeter: { value: tr.meter }, uOff: { value: Math.max(0, downOff) }, uLen: { value: tr.len } }, { side: T.DoubleSide });
    const rmat = this.railMat = this.mat(`attribute vec3 aR;attribute float aH;varying vec3 vR,vW;varying float vH;void main(){vR=aR;vH=aH;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec3 vR,vW;varying float vH;uniform vec3 uRail,uSec;uniform float uPulse,uCar;${FOG}${LIT}void main(){float s=vR.x,v=vR.y,ps=fwidth(s);vec3 c=mix(vec3(.66,.68,.72),vec3(.80,.82,.85),v);c*=1.-.35*step(.965,fract(s/8.))*(1.-smoothstep(.3,1.,ps));c=mix(c,uRail,smoothstep(.40,.42,v)*smoothstep(.74,.72,v)*mix(step(.5,fract(s/16.)),.5,smoothstep(2.,8.,ps)));c*=uAmb*(.62+.28*v)+uLight*.5;float n=exp(-abs(s-uCar-30.)/55.);float led=smoothstep(.86,.9,v);c=mix(c,uSec*(.55+.35*uLight+n*uPulse*.9),led*vH);gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uRail: { value: col(pal.rail) } }, { side: T.DoubleSide });
    // Eine einzige Fläche, gezeichnet wird nur der Teil rund ums Auto
    const P = [], N = [], A = [], B = [], C = [], I = [], RP = [], RR = [], RH = [], RI = [], at = this.roadAtI = new Uint32Array(n + 1), rt = this.railAtI = new Uint32Array(n + 1); let si = 0, prev = null, pr = [null, null];
    for (let i = 0; i < n; i++) {
      at[i] = I.length; rt[i] = RI.length; while (si + 1 < tr.secs.length && tr.secs[si + 1].s0 <= i * DS) si++; const k = i * DS > tr.len ? [0, 0, 0] : sk[si];
      if (tr.gap[i] && (i === n - 1 || tr.gap[i + 1])) { prev = null; pr = [null, null]; continue; }
      const hw = tr.w[i] / 2, fl = tr.boost[i] ? 2 : 0, nx = tr.nx[i], ny = tr.ny[i], nz = tr.nz[i], bx = tr.bx[i], by = tr.by[i], bz = tr.bz[i], ib = hw - .9, q = [], en = this.viz.wave[this.vizAt(tr.time[i])] / 255;
      const v = (x, y, ax, ay, az, f) => { P.push(tr.px[i] + bx * x + nx * y, tr.py[i] + by * x + ny * y, tr.pz[i] + bz * x + nz * y); N.push(ax, ay, az); A.push(x, i * DS, hw, f); B.push(bp[i], bl[i], en, tr.a[i]); C.push(k[0], k[1], k[2]); return P.length / 3 - 1; };
      for (let c = 0; c <= COLS; c++) q.push(v(hw * (2 * c / COLS - 1), 0, nx, ny, nz, fl));
      q.push(v(hw, 0, bx, by, bz, 1), v(hw - .5, -H, bx, by, bz, 1), v(ib - .5, -H, -nx, -ny, -nz, 1), v(-ib + .5, -H, -nx, -ny, -nz, 1), v(-hw + .5, -H, -bx, -by, -bz, 1), v(-hw, 0, -bx, -by, -bz, 1));
      if (prev) for (let a = 0; a < COLS + 6; a++) { if (a >= COLS && (a - COLS) % 2 === 0) continue; const b = a + 1; I.push(prev[a], prev[b], q[a], prev[b], q[b], q[a]); } prev = q;
      for (let e = 0; e < 2; e++) {
        if (!(tr.rail[i] & (e ? 2 : 1))) { pr[e] = null; continue; } const sd = e ? 1 : -1, o = RP.length / 3;
        for (const [dx, y, vv] of [[.02, -.35, 0], [.1, .55, .62], [.06, .95, 1], [.34, .95, 1], [.4, -.35, 0]]) { const x = sd * (hw + dx); RP.push(tr.px[i] + bx * x + nx * y, tr.py[i] + by * x + ny * y, tr.pz[i] + bz * x + nz * y); RR.push(i * DS, vv, sd); RH.push(.25 + .75 * Math.max(k[0], k[2])); }
        if (pr[e] !== null) for (let q = 0; q < 4; q++) { const a = pr[e] + q, b = o + q; RI.push(a, a + 1, b, a + 1, b + 1, b); } pr[e] = o;
      }
    }
    at[n] = I.length; rt[n] = RI.length; const F = (a, k) => new T.Float32BufferAttribute(a, k), g = this.roadG = new T.BufferGeometry(), h = this.railG = new T.BufferGeometry();
    g.setAttribute('position', F(P, 3)); g.setAttribute('normal', F(N, 3)); g.setAttribute('aA', F(A, 4)); g.setAttribute('aB', F(B, 4)); g.setAttribute('aC', F(C, 3)); g.setIndex(I); h.setAttribute('position', F(RP, 3)); h.setAttribute('aR', F(RR, 3)); h.setAttribute('aH', F(RH, 1)); h.setIndex(RI);
    for (const [G, M] of [[g, mat], [h, rmat]]) { const m = new T.Mesh(G, M); m.frustumCulled = false; this.group.add(m); }
    // Stützen: Fachwerktürme mit Querträger
    const pil = []; for (let i = 14, last = -99; i < n; i++) { if (i - last < 22 || tr.gap[i] || tr.ny[i] < .6 || tr.stick[i] || tr.py[i] < 2.5) continue; const x = tr.px[i], y = tr.py[i] - 1.1, z = tr.pz[i]; let ok = true; for (let q = 0; q < n; q += 4) if (Math.abs(q - i) > 14) { const dx = tr.px[q] - x, dz = tr.pz[q] - z, r = tr.w[q] / 2 + 2.5; if (dx * dx + dz * dz < r * r && tr.py[q] < y) { ok = false; break; } } if (ok) { const q = Math.hypot(tr.bx[i], tr.bz[i]); pil.push([x, y - .3, z, Math.atan2(tr.bz[i], tr.bx[i]), tr.w[i] * q, tr.by[i] / q]); last = i; } }
    const o = { P: [], N: [], Q: [], I: [] }; this.std.beam(o, [0, 0, 0], [0, 1, 0], 1.25, 0); this.std.beam(o, [-.5, 0, 0], [.5, 0, 0], .6, 1);
    const pm = this.mat(`attribute vec4 aQ;attribute vec4 iP;attribute vec2 iS;varying vec3 vW,vN;varying vec2 vQ;void main(){vec3 l=position;vQ=aQ.xy;if(aQ.z<.5){l.y*=iP.y-1.;vQ.y=l.y/2.5;}else{l.x*=iS.x*.86;l.y+=iP.y-.55+l.x*iS.y;vQ.y=l.x/1.2;}float c=cos(iP.w),s=sin(iP.w);vec3 p=vec3(iP.x+c*l.x-s*l.z,l.y,iP.z+s*l.x+c*l.z);vN=vec3(c*normal.x-s*normal.z,normal.y,s*normal.x+c*normal.z);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vW,vN;varying vec2 vQ;${FOG}${TRUSS}${LIT}void main(){float a=truss(vQ);if(a<.08)discard;gl_FragColor=vec4(fogged(vec3(.50,.53,.58)*lit(normalize(vN))*(.6+.4*smoothstep(-2.,12.,vW.y)),vW),a);${END}}`, {}, { side: T.DoubleSide, alphaToCoverage: true });
    if (pil.length) this.std.inst(this.std.geo(o), { iP: [pil.flatMap(p => p.slice(0, 4)), 4], iS: [pil.flatMap(p => p.slice(4)), 2] }, pil.length, pm);
  }

  // ---------- Tore: Start, Ziel, Checkpoints und der Name jedes Abschnitts ----------
  buildGates() {
    const tr = this.tr, pal = this.pal, f = {}, o = { P: [], N: [], Q: [], I: [] }, C = [], S = this.std; this.gates = []; this.gOn = new Float32Array(64);
    const list = [{ s: 16, k: 2 }, ...tr.cps.map((s, i) => ({ s, k: 0, i })), { s: tr.len, k: 3 }];
    tr.secs.forEach((q, i) => { if (q.s0 > 120 && !list.some(l => Math.abs(l.s - q.s0) < 40)) { const k = Math.round(q.s0 / DS); if (!tr.gap[k] && !tr.stick[k]) list.push({ s: q.s0, k: 1, kind: this.kinds[i] }); } });
    // Schriften als eine Textur
    const rows = ['START', 'ZIEL', 'CHECKPOINT', ...Object.keys(KIND_NAMES)], cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96 * rows.length; const tex = this.gateT = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    const write = () => { const g = cv.getContext('2d'); rows.forEach((r, i) => { const y = i * 96, sec = i > 2, chk = i < 2; g.fillStyle = sec ? '#070a12' : i === 2 ? '#f4f6f8' : '#f4f6f8'; g.fillRect(0, y, 1024, 96); if (chk) for (let a = 0; a < 64; a++) for (let b = 0; b < 6; b++) { if (a > 17 && a < 46) continue; if ((a + b) % 2) { g.fillStyle = '#0b0d12'; g.fillRect(a * 16, y + b * 16, 16, 16); } } else if (i === 2) { g.fillStyle = '#' + col(pal.rail).getHexString(); for (let a = 0; a < 6; a++) for (const d of [0, 1]) { g.beginPath(); const x = d ? 1010 - a * 34 : 14 + a * 34, w = d ? -18 : 18; g.moveTo(x, y + 96); g.lineTo(x + w, y + 96); g.lineTo(x + w * 2.6, y); g.lineTo(x + w * 1.6, y); g.fill(); } } g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 850 82px Saira, "Arial Narrow", sans-serif'; g.fillStyle = sec ? '#' + col(ledOf(r)).getHexString() : '#0b0d12'; g.fillText(sec ? KIND_NAMES[r].toUpperCase() : r, 512, y + 52); }); tex.needsUpdate = true; };
    write(); document.fonts?.load('italic 850 80px Saira').then(write).catch(() => {});
    list.slice(0, 64).forEach((g, gi) => {
      frame(tr, g.s, f); const W = f.w / 2 + 2, big = g.k > 1, H = big ? 9.4 : g.k === 1 ? 8.8 : 8, n0 = o.P.length / 3, r = big ? .75 : .55, row = g.k === 2 ? 0 : g.k === 3 ? 1 : g.k === 0 ? 2 : 3 + Object.keys(KIND_NAMES).indexOf(g.kind), v1 = 1 - row / rows.length, v0 = v1 - 1 / rows.length;
      for (const s of [-1, 1]) { S.beam(o, [s * W, -3, 0], [s * W, H + 1.4, 0], r, 0); S.beam(o, [s * (W + 1.5), -3, .9], [s * W, H * .62, 0], r * .5, 0); }
      S.beam(o, [-W, H - .9, 0], [W, H - .9, 0], .28, 0, [0, 1, 0]); S.beam(o, [-W, H + 1.3, 0], [W, H + 1.3, 0], .28, 0, [0, 1, 0]);
      const bw = Math.min(W - .4, 11.5), bh = 1.02; S.plate(o, [0, H + .2, .5], [bw, 0, 0], [0, bh, 0], 1, [0, v0, 1, v1]); S.plate(o, [0, H + .2, -.1], [-bw, 0, 0], [0, bh, 0], 2); S.plate(o, [0, H + .2, .12], [bw + .12, 0, 0], [0, bh + .12, 0], 2);
      S.plate(o, [0, H - 1.25, .32], [W, 0, 0], [0, .11, 0], 3); for (const s of [-1, 1]) S.plate(o, [s * (W - r - .02), H * .5 - .6, .1], [0, 0, .12], [0, H * .5 - .4, 0], 3);
      if (big || !g.k) for (let a = -2; a <= 2; a++) { const x = a * W / 2; S.beam(o, [x, H + 1.3, 0], [x, H + 4.1, 0], .05, 5); S.plate(o, [x + .95, H + 3.4, 0], [.9, 0, 0], [0, .6, 0], 4, [0, 0, 1, 1], a & 1 ? 1 : 0); }
      const B = [V3(f.bx, f.by, f.bz), V3(f.nx, f.ny, f.nz), V3(-f.tx, -f.ty, -f.tz)], c = col(g.k === 1 ? ledOf(g.kind) : g.k === 0 ? pal.acc : 0xffffff), t = V3();
      for (let i = n0; i < o.P.length / 3; i++) for (const [a, k] of [[o.P, 1], [o.N, 0]]) { t.set(0, 0, 0); for (let q = 0; q < 3; q++) t.addScaledVector(B[q], a[i * 3 + q]); a[i * 3] = t.x + k * f.px; a[i * 3 + 1] = t.y + k * f.py; a[i * 3 + 2] = t.z + k * f.pz; }
      for (let i = n0; i < o.P.length / 3; i++) C.push(c.r, c.g, c.b, gi); this.gates.push({ ...g, gi });
    });
    const geo = S.geo(o); geo.setAttribute('aC', new T.Float32BufferAttribute(C, 4));
    const m = new T.Mesh(geo, this.mat(`attribute vec4 aQ,aC;varying vec3 vN,vW,vC;varying vec4 vQ;varying float vO;uniform float uOn[64];uniform float uTime;void main(){vN=normal;vQ=aQ;vC=aC.rgb;vO=uOn[int(aC.w+.5)];vec3 p=position;if(aQ.z>3.5&&aQ.z<4.5){float k=aQ.x;p+=normal*sin(uTime*7.-k*4.+position.x)*.28*k;p.y-=.12*k;}vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vN,vW,vC;varying vec4 vQ;varying float vO;uniform sampler2D uT;uniform vec3 uRail;uniform float uPulse,uDown;${FOG}${TRUSS}${LIT}void main(){float a=1.,p=vQ.z;vec3 n=normalize(vN),c;float li=lit(n);if(p<.5){a=truss(vQ.xy);c=vec3(.74,.77,.81)*li;}else if(p<1.5){c=texture2D(uT,vQ.xy).rgb;c*=max(li,.62)*1.08;c=mix(c,c+vC*.35,vO);}else if(p<2.5)c=vec3(.09,.10,.12)*(.5+li);else if(p<3.5)c=vC*(.75+.5*uLight+.6*uPulse+vO*1.6);else if(p<4.5){float k=mod(floor(vQ.x*6.)+floor(vQ.y*4.),2.);c=(vQ.w>.5?mix(vec3(.95),vec3(.06),k):mix(uRail,vec3(.95),step(.34,vQ.y)*step(vQ.y,.66)))*(li*.8+.25);}else c=vec3(.6)*li;if(a<.08)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, { uT: { value: tex }, uOn: { value: this.gOn }, uRail: { value: col(pal.rail) } }, { side: T.DoubleSide, alphaToCoverage: true }));
    m.frustumCulled = false; this.group.add(m);
  }
  passGate(i) { const g = i < 0 ? this.gates.find(q => q.k === 3) : this.gates.find(q => q.k === 0 && q.i === i); if (g) this.gOn[g.gi] = 1; if (i < 0 && this.lastCar) { this.std.salute(this.lastCar, 8, .3); this.burst(this.lastCar, 'konfetti'); } }
  resetRun() { this.gOn.fill(0); this.padHit.array.fill(-1); this.padHit.needsUpdate = true; this.skidReset(); this.trailReset = true; }

  // ---------- Die Melodie als leuchtende Linie auf der Straße ----------
  buildLine() {
    const tr = this.tr, n = tr.n; let L = tr.line;
    if (!L) { // aus den Noten zusammensetzen
      L = { x: new Float32Array(n), a: new Float32Array(n) }; const p = tr.pads; for (let i = 0, k = 0; i < n && p.length > 1; i++) { const s = i * DS; while (k + 2 < p.length && p[k + 1].s <= s) k++; const a = p[k], b = p[k + 1], q = clamp((s - a.s) / Math.max(1, b.s - a.s), 0, 1), e = q * q * (3 - 2 * q); L.x[i] = lerp(a.x, b.x, e); L.a[i] = s >= a.s && s <= b.s && b.s - a.s < 130 ? 1 : 0; }
      for (let q = 0; q < 3; q++) for (let i = 1; i < n - 1; i++) L.a[i] = Math.min(L.a[i], (L.a[i - 1] + L.a[i + 1]) / 2 + .12);
    }
    this.line = L; const P = new Float32Array(n * 6), A = new Float32Array(n * 6), I = this.lineI = new Uint32Array(n * 6), W = .95; for (let i = 0; i < n; i++) { const a = tr.gap[i] ? 0 : L.a[i]; for (let e = 0; e < 2; e++) { const x = L.x[i] + (e ? W : -W), o = i * 6 + e * 3; P[o] = tr.px[i] + tr.bx[i] * x + tr.nx[i] * .06; P[o + 1] = tr.py[i] + tr.by[i] * x + tr.ny[i] * .06; P[o + 2] = tr.pz[i] + tr.bz[i] * x + tr.nz[i] * .06; A[o] = i * DS; A[o + 1] = a; A[o + 2] = e ? 1 : -1; } if (i + 1 < n && !(tr.gap[i] || tr.gap[i + 1])) I.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6); }
    const g = this.lineG = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('aL', new T.BufferAttribute(A, 3)); g.setIndex(new T.BufferAttribute(I, 1));
    const m = new T.Mesh(g, this.mat(`attribute vec3 aL;varying vec3 vL,vW;void main(){vL=aL;vW=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, `varying vec3 vL,vW;uniform vec3 uC;uniform float uCar,uPulse,uTime,uLight;${FOG}void main(){float d=vL.x-uCar,x=abs(vL.z)*${W.toFixed(2)},w=fwidth(vL.z)*${W.toFixed(2)}+.002;float core=clamp((.22-x)/w+.5,0.,1.),gl=exp(-x*x*9.)*smoothstep(1.,.75,abs(vL.z));float fade=smoothstep(-3.,2.5,d)*mix(1.,.30,smoothstep(30.,420.,d))*vL.y;float run=.5+.5*sin((vL.x-uTime*60.)*.09);vec3 c=mix(uC,vec3(1.),core*(.10+.35*run*exp(-max(d,0.)/70.)))*(1.+.25*uPulse+uLight*.12);float a=max(core*.95,gl*.42)*fade;if(a<.01)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, { uC: { value: col(this.pal.mel) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }));
    m.frustumCulled = false; this.group.add(m);
  }

  // ---------- Lichtpfosten auf jedem Schlag, Bögen auf der Eins ----------
  buildPosts() {
    const tr = this.tr, f = {}; let L = tr.posts; if (!L) L = tr.beats.filter(b => b.s > 40 && b.s < tr.len - 20).map(b => ({ s: b.s, k: b.down && tr.secs[this.std.secAt(b.s + 1)].level >= 2 ? 1 : 0 }));
    L = L.filter(p => { const i = clamp(Math.round(p.s / DS), 0, tr.n - 1); return !tr.gap[i] && !(tr.air[i] && p.k) && !this.gates.some(g => Math.abs(g.s - p.s) < 6); }); L = L.map(p => { const i = clamp(Math.round(p.s / DS), 0, tr.n - 1); return tr.stick[i] && p.k ? { ...p, k: 0 } : p; });
    const S = this.std, a = { P: [], N: [], Q: [], I: [] }, b = { P: [], N: [], Q: [], I: [] };                     // aQ.w: Seite. x zählt ab dem Straßenrand
    const side = (o, fn) => { for (const s of [-1, 1]) { const n = o.P.length / 3; fn(s); for (let i = n; i < o.P.length / 3; i++) o.Q[i * 4 + 3] = s; } };
    side(a, s => { S.beam(a, [s * 1.0, -.9, 0], [s * 1.0, .9, 0], .17, 2); S.beam(a, [s * 1.0, .9, 0], [s * 1.0, 2.7, 0], .20, 1); });
    side(b, s => { S.beam(b, [s * 1.7, -2, 0], [s * 1.7, 8.4, 0], .5, 0); S.plate(b, [s * 1.7, 3.6, .54], [.17, 0, 0], [0, 4.1, 0], 1); S.beam(b, [0, 7.9, 0], [s * 1.7, 7.9, 0], .42, 3, [0, 1, 0]); S.plate(b, [s * .85, 7.9, .46], [.85, 0, 0], [0, .2, 0], 4); });
    const vs = `attribute vec4 aQ;attribute vec3 iC,iX,iU,iZ;attribute vec2 iS;varying vec3 vW,vN;varying vec4 vQ;varying float vF,vD;uniform float uCar,uSpeed,uPulse;void main(){float s=iS.x,hw=iS.y;vec3 l=position;vQ=aQ;if(aQ.z>2.5){float k=abs(l.x)/1.7;l.x=aQ.w*k*(hw+1.7);if(aQ.z<3.5)vQ.y=l.x/.84;}else l.x+=aQ.w*hw;
      float dt=(uCar-s)/max(uSpeed,15.);vF=smoothstep(-.05,.0,dt)*exp(-max(dt,0.)*7.)*1.6;vD=s-uCar;vF+=uPulse*.55*exp(-max(vD,0.)/85.)*step(0.,vD);vec3 p=iC+iX*l.x+iU*l.y+iZ*l.z;vN=iX*normal.x+iU*normal.y+iZ*normal.z;vW=p;gl_Position=abs(vD)>1100.?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.);}`;
    const fs = `varying vec3 vW,vN;varying vec4 vQ;varying float vF,vD;uniform vec3 uSec;${FOG}${TRUSS}${LIT}void main(){float a=1.,p=vQ.z;vec3 c;float li=lit(normalize(vN));if(p<.5||p>2.5&&p<3.5){a=truss(vQ.xy);c=vec3(.66,.69,.74)*li+uSec*vF*.45;}else if(p>1.5&&p<2.5)c=vec3(.13,.14,.17)*(.4+li);else c=mix(uSec*(.50+.28*uLight),mix(uSec,vec3(1.),.45)*1.18,clamp(vF,0.,1.));if(a<.08)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`;
    for (const [k, o] of [[0, a], [1, b]]) { const l = L.filter(p => (p.k ? 1 : 0) === k); if (!l.length) continue; const at = { iC: [[], 3], iX: [[], 3], iU: [[], 3], iZ: [[], 3], iS: [[], 2] }; for (const p of l) { frame(tr, p.s, f); at.iC[0].push(f.px, f.py, f.pz); at.iX[0].push(f.bx, f.by, f.bz); at.iU[0].push(f.nx, f.ny, f.nz); at.iZ[0].push(-f.tx, -f.ty, -f.tz); at.iS[0].push(p.s, f.w / 2); } S.inst(S.geo(o), at, l.length, this.mat(vs, fs, {}, { side: T.DoubleSide, alphaToCoverage: k === 1 })); }
    this.posts = L;
  }

  quadInst(list, w, l, y, vs, fs, uniforms, o) { // flache Kacheln auf der Straße
    const g = new T.InstancedBufferGeometry(), n = list.length, f = {}; g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
    const c = new Float32Array(n * 3), b = new Float32Array(n * 3), t = new Float32Array(n * 3), u = new Float32Array(n * 3);
    const N = {}; list.forEach((p, i) => { frame(this.tr, p.s, f); surface(this.tr, f, p.x, N); const W = p.w || w, L = (p.l || l) / Math.hypot(N.tx, N.ty, N.tz); c.set([f.px + f.bx * p.x + N.x * y, f.py + f.by * p.x + N.y * y, f.pz + f.bz * p.x + N.z * y], i * 3); b.set([f.bx * W, f.by * W, f.bz * W], i * 3); t.set([N.tx * L, N.ty * L, N.tz * L], i * 3); u.set([N.x, N.y, N.z], i * 3); });
    for (const [k, a] of [['iC', c], ['iX', b], ['iZ', t], ['iU', u]]) g.setAttribute(k, new T.InstancedBufferAttribute(a, 3)); g.instanceCount = n; const m = new T.Mesh(g, this.mat(vs, fs, uniforms, o)); m.frustumCulled = false; this.group.add(m); return g;
  }
  // Notenfelder: Bassdrum = große gelbe Scheibe, Snare = Doppelpfeil, Melodie = Raute auf der Linie
  buildPads() {
    const SZ = { 1: [2.0, 3.6], 2: [1.9, 2.7], 3: [.95, 2.3] }, pads = this.tr.pads.map(p => { const k = p.k || 3, z = SZ[k]; return { s: p.s, x: p.x, k, big: p.big, w: z[0] * (p.big && k === 3 ? 1.25 : 1), l: z[1] * (p.big && k === 3 ? 1.2 : 1) }; });
    const g = this.quadInst(pads, 1, 1, .08, `attribute vec3 iC,iX,iZ,iU;attribute float iH,iK;varying vec2 vP;varying vec3 vW;varying float vH,vK;uniform float uTime;void main(){vP=position.xz;vK=iK;float h=iH<0.?0.:clamp((uTime-iH)*5.,0.,1.);vH=iH<0.?-1.:h;float k=1.+h*.7;vec3 p=iC+iX*position.x*k-iZ*position.z*k+iU*h*1.1;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec2 vP;varying vec3 vW;varying float vH,vK;uniform vec3 uC1,uC2,uC3;uniform float uPulse,uLight;${FOG}
      void main(){vec2 p=vP,w=fwidth(vP)+1e-4;float aw=max(w.x,w.y);vec3 c;float a,rim;
      if(vK<1.5){float r=length(p);a=clamp((.98-r)/aw+.5,0.,1.);rim=clamp((r-.80)/aw+.5,0.,1.);float core=clamp((.44-r)/aw+.5,0.,1.);c=mix(mix(uC1*.55,uC1,rim),vec3(1.,.98,.85),core);a*=max(max(rim,core),.55);rim=max(rim,core);}
      else if(vK<2.5){float y=p.y+abs(p.x)*.62;float s1=clamp((.24-abs(y-.62))/aw+.5,0.,1.),s2=clamp((.24-abs(y+.22))/aw+.5,0.,1.);a=max(s1,s2)*step(abs(p.x),.98)*step(abs(p.y),.99);c=uC2;rim=a;}
      else{float r=abs(p.x)+abs(p.y);a=clamp((.97-r)/aw+.5,0.,1.);rim=clamp((r-.66)/aw+.5,0.,1.);c=mix(vec3(1.),uC3*.85,rim);}
      c*=1.05+.30*uPulse+.12*uLight;if(vH>=0.){a*=(1.-vH);c=mix(c,vec3(1.5),1.-vH);}a*=smoothstep(3.5,8.,distance(vW,cameraPosition));if(a<.01)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, { uC1: { value: col(this.pal.acc) }, uC2: { value: col(0xff4fae) }, uC3: { value: col(this.pal.mel) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5 });
    this.padHit = new T.InstancedBufferAttribute(new Float32Array(pads.length).fill(-1), 1); g.setAttribute('iH', this.padHit); g.setAttribute('iK', new T.InstancedBufferAttribute(new Float32Array(pads.map(p => p.k)), 1)); this.padK = pads;
  }
  hitPad(i) { this.padHit.array[i] = this.u.uTime.value; this.padHit.needsUpdate = true; this.lastPad = this.padK[i]; }
  // Sperren: massiver Betonklotz vom Rand her, rot-weiß, mit Leuchtpfeilen zur freien Seite. Davor warnt eine Markierung auf der Straße.
  buildBlocks() {
    const B = this.tr.blocks, f = {}, F = `
      float arrows(vec2 p,float d,float per){float q=(d*p.x+abs(p.y))/per-uTime*.9;float w=fwidth(q)+1e-4;float t=fract(q);return clamp((t-.45)/w,0.,1.)*clamp((1.-t)/w,0.,1.);}`; if (!B.length) return;
    const g = new T.InstancedBufferGeometry(), b = new T.BoxGeometry(2, 1, 2).translate(0, .5, 0); g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
    const m = new Float32Array(B.length * 16), h = new Float32Array(B.length * 4), M = new T.Matrix4(), N = {}; B.forEach((q, i) => { frame(this.tr, q.s, f); surface(this.tr, f, q.x, N); M.makeBasis(V3(f.bx, f.by, f.bz), V3(f.nx, f.ny, f.nz), V3(-f.tx, -f.ty, -f.tz)).setPosition(f.px + f.bx * q.x, f.py + f.by * q.x, f.pz + f.bz * q.x); M.toArray(m, i * 16); h.set([q.w, q.h + .9, q.d, -q.side], i * 4); });
    const im = new T.InstancedInterleavedBuffer(m, 16); for (let k = 0; k < 4; k++) g.setAttribute('iM' + k, new T.InterleavedBufferAttribute(im, 4, k * 4)); g.setAttribute('iH', new T.InstancedBufferAttribute(h, 4)); g.instanceCount = B.length;
    const mesh = new T.Mesh(g, this.mat(`attribute vec4 iM0,iM1,iM2,iM3;attribute vec4 iH;varying vec3 vW,vN,vL,vK;varying vec4 vH;void main(){vH=iH;vec3 p=vec3(position.x*iH.x,position.y*(iH.y+.5)-.5,position.z*iH.z);vL=p;vK=normal;mat4 m=mat4(iM0,iM1,iM2,iM3);vec4 w=m*vec4(p,1.);vW=w.xyz;vN=mat3(m)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec3 vW,vN,vL,vK;varying vec4 vH;uniform vec3 uC,uA;uniform float uPulse,uSnare,uTime;${FOG}${F}${LIT}
      void main(){float y=vL.y,top=vH.y;float li=lit(normalize(vN));vec3 wh=vec3(.94),c;float ps=max(fwidth(vL.x),fwidth(vL.z));
      float run=abs(vK.x)>.5?vL.z:vL.x;float st=mix(step(.5,fract((run+y*.8)/1.3)),.5,smoothstep(.4,1.2,ps));vec3 rw=mix(wh,uC,st);
      if(abs(vK.z)>.5){vec2 q=vec2(vL.x,y-top*.60);vec2 b=vec2(vH.x-.22,top*.40-.24);float in1=step(abs(q.x),b.x)*step(abs(q.y),b.y);float a=arrows(vec2(vL.x,q.y*1.2),vH.w,1.8);
        c=rw*li;c=mix(c,mix(vec3(.02,.022,.03),uA*(1.2+.9*uSnare+.3*uLight),a),in1);}
      else c=rw*li*(vK.y>.5?1.:.9);
      if(y>top-.12&&abs(vK.y)<.5)c=mix(uA,vec3(1.),.3)*(1.+uSnare*1.4);if(y<.08)c=vec3(.03);gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uC: { value: col(this.pal.rail) }, uA: { value: col(this.pal.acc) } })); mesh.frustumCulled = false; this.group.add(mesh);
    const warn = []; for (const q of B) for (let k = 0; k < 8; k++) warn.push({ s: q.s - 5 - k * 7, x: q.x, w: q.w, d: -q.side, k: 1 - k / 11 });
    const wg = this.quadInst(warn, 1, 2.6, .05, `attribute vec3 iC,iX,iZ,iU;attribute vec3 iK;varying vec2 vP;varying vec3 vW,vK;void main(){vK=iK;vP=position.xz*vec2(iK.z,2.6);vec3 p=iC+iX*position.x-iZ*position.z;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec2 vP;varying vec3 vW,vK;uniform vec3 uC;uniform float uTime;${FOG}${F}void main(){float a=arrows(vec2(vP.x,vP.y*.62),vK.x,2.4);vec3 c=mix(uC*.95,vec3(.97),a);gl_FragColor=vec4(fogged(c,vW),vK.y*mix(.62,.95,a));${END}}`, { uC: { value: col(this.pal.rail) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    wg.setAttribute('iK', new T.InstancedBufferAttribute(new Float32Array(warn.flatMap(q => [q.d, q.k, q.w])), 3));
  }

  buildCar() {
    this.car = makeCar(this.pal.car, this.pal.car2, false, String(Math.round(this.tr.bpm))); this.group.add(this.car.root); this.wheelA = 0; this.ghosts = [];
    const sg = this.shg = new T.PlaneGeometry(1, 1, 6, 10); this.shadow = new T.Mesh(sg, new T.ShaderMaterial({ uniforms: { uA: { value: .5 } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float uA;void main(){vec2 q=abs(u);float d=length(pow(q,vec2(3.)));gl_FragColor=vec4(0.,0.,0.,uA*smoothstep(1.,.25,d));}', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })); this.shadow.frustumCulled = false; this.shadow.renderOrder = 2; this.group.add(this.shadow);
    // Reifenspuren: zwei Bänder, die auf der Straße liegen bleiben
    const L = this.skN = 700, I = []; this.skP = new Float32Array(L * 12); this.skA = new Float32Array(L * 4); for (let i = 0; i < L; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    const g = this.skg = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(this.skP, 3)); g.setAttribute('aA', new T.BufferAttribute(this.skA, 1)); g.setIndex(I);
    const sm = new T.Mesh(g, this.mat(`attribute float aA;varying float a;varying vec3 vW;void main(){a=aA;vW=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, `varying float a;varying vec3 vW;void main(){if(a<.01)discard;gl_FragColor=vec4(vec3(.015),a*exp(-distance(vW,cameraPosition)*.004));${END}}`, {}, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })); sm.frustumCulled = false; sm.renderOrder = 1; this.group.add(sm); this.skI = 0; this.skL = [null, null];
  }
  skidReset() { this.skA.fill(0); this.skg.attributes.aA.needsUpdate = true; this.skL = [null, null]; }
  // hängt je Hinterrad ein Stück Spur an
  skid(car, on, power) {
    if (!on) { this.skL = [null, null]; return; } const R = this.tmp.r ||= {}, X = V3(1, 0, 0).applyQuaternion(this.car.root.quaternion);
    this.car.wheels.slice(2).forEach((w, k) => {
      const c = this.car.root.localToWorld(V3(w.x, 0, w.z)); roadAt(this.tr, c.x, c.y, c.z, car.s, R); if (!R.ok || Math.abs(R.h) > .5) { this.skL[k] = null; return; }
      const a = [R.x - X.x * .2 + R.nx * .03, R.y - X.y * .2 + R.ny * .03, R.z - X.z * .2 + R.nz * .03, R.x + X.x * .2 + R.nx * .03, R.y + X.y * .2 + R.ny * .03, R.z + X.z * .2 + R.nz * .03], o = this.skL[k];
      if (o) { const d = Math.hypot(a[0] - o.a[0], a[1] - o.a[1], a[2] - o.a[2]); if (d < .7) return; if (d < 9) { const i = this.skI = (this.skI + 1) % this.skN; this.skP.set(o.a, i * 12); this.skP.set(a, i * 12 + 6); this.skA.set([o.p, o.p, power, power], i * 4); this.skg.attributes.position.needsUpdate = this.skg.attributes.aA.needsUpdate = true; } }
      this.skL[k] = { a, p: o ? power : 0 };
    });
  }
  addGhost(color, name) { const g = makeCar(color, color, true); g.root.visible = false; this.group.add(g.root); this.ghosts.push(g); if (name) { g.tag = this.nameTag(name, color); this.group.add(g.tag); } return g; }
  clearGhosts() { for (const g of this.ghosts) { this.group?.remove(g.root); if (g.tag) { this.group?.remove(g.tag); g.tag.material.map.dispose(); g.tag.material.dispose(); } } this.ghosts = []; }
  // Namensschild über dem Geist, damit man sieht, gegen wen man fährt
  nameTag(name, color) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), font = '750 44px Saira, sans-serif'; g.font = font; const w = Math.ceil(g.measureText(name).width) + 44; c.width = w; c.height = 68; g.font = font; g.fillStyle = '#' + this.pal.road.toString(16).padStart(6, '0'); g.globalAlpha = .82; g.fillRect(0, 0, w, 62); g.globalAlpha = 1; g.fillStyle = '#' + color.toString(16).padStart(6, '0'); g.fillRect(0, 62, w, 6); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(name, 22, 33);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })); s.userData.r = w / 68; s.visible = false; return s;
  }
  // Ort und der Ort gleich darauf: Daraus ergibt sich, wohin der Geist schaut
  poseGhost(g, [s, x, h], [s1, x1, h1], dt) {
    const f = this.tmp.g, N = this.tmp.n ||= {}; frame(this.tr, s, f); surface(this.tr, f, x, N); g.root.visible = Math.abs(s - this.u.uCar.value) < 900; const ds = s1 - s, k = ds > .4 ? clamp((x1 - x) / ds, -.6, .6) : 0, u = ds > .4 ? clamp((h1 - h) / ds, -.6, .6) : 0;
    poseCar(g, this.tr, this.tmp.a.set(f.px + f.bx * x + f.nx * h, f.py + f.by * x + f.ny * h, f.pz + f.bz * x + f.nz * h), this.tmp.b.set(f.tx + f.bx * k + f.nx * u, f.ty + f.by * k + f.ny * u, f.tz + f.bz * k + f.nz * u), this.tmp.c.set(N.x, N.y, N.z), s, h < .04, dt); g.roll = (g.roll || 0) - Math.max(0, ds) / .08 * dt / .41; for (const w of g.wheels) w.sp.rotation.x = g.roll;
    if (g.tag) { const t = g.tag, d = this.cam.position.distanceTo(this.tmp.a), k = .62 * Math.max(1, d / 16); t.visible = g.root.visible && d > 5 && d < 420; t.position.copy(this.tmp.a).addScaledVector(this.tmp.c, 1.5 + k); t.scale.set(k * t.userData.r, k, 1); } }

  // ---------- Funken, Lichtspuren, Tempo-Striche ----------
  buildFx() {
    const N = this.pn = 500, g = this.pg = new T.BufferGeometry(); this.pi = 0; this.pp = new Float32Array(N * 3); this.pc = new Float32Array(N * 3); this.ps = new Float32Array(N); this.pv = new Float32Array(N * 3); this.pl = new Float32Array(N); this.pm = new Float32Array(N).fill(1); this.pz = new Float32Array(N); this.pgr = new Float32Array(N); this.po = new Float32Array(N); this.pop = new Float32Array(N).fill(1); this.pw = new Float32Array(N);
    g.setAttribute('position', new T.BufferAttribute(this.pp, 3)); g.setAttribute('aC', new T.BufferAttribute(this.pc, 3)); g.setAttribute('aS', new T.BufferAttribute(this.ps, 1)); g.setAttribute('aO', new T.BufferAttribute(this.po, 1));
    const m = new T.Points(g, new T.ShaderMaterial({ uniforms: { uH: { value: 800 } }, vertexShader: 'attribute vec3 aC;attribute float aS,aO;varying vec3 c;varying float a,e;uniform float uH;void main(){c=aC;a=aO;e=aO<.5?0.:.2;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(240.,aS*uH/max(1.,-p.z));gl_Position=projectionMatrix*p;}', fragmentShader: `varying vec3 c;varying float a,e;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;gl_FragColor=vec4(c,smoothstep(.5,e,d)*a);${END}}`, transparent: true, depthWrite: false })); m.frustumCulled = false; this.group.add(m); this.points = m;
    // zwei Lichtspuren an den Hinterrädern
    const L = this.tl = 46; this.trails = [-1, 1].map(side => { const g = new T.BufferGeometry(), p = new Float32Array(L * 6), a = new Float32Array(L * 2), I = []; for (let i = 0; i + 1 < L; i++) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aA', new T.BufferAttribute(a, 1)); g.setIndex(I); const m = new T.Mesh(g, this.mat('attribute float aA;varying float a;void main(){a=aA;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', `varying float a;uniform vec3 uC;void main(){gl_FragColor=vec4(uC*1.3,a);${END}}`, { uC: { value: col(this.pal.mel) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending })); m.frustumCulled = false; this.group.add(m); return { g, p, a, side, m }; }); this.trailReset = true;
  }
  spawn(x, y, z, vx, vy, vz, life, size, color, grav = 12, op = 1, grow = 0) { const i = this.pi = (this.pi + 1) % this.pn; this.pp.set([x, y, z], i * 3); this.pv.set([vx, vy, vz], i * 3); this.pl[i] = life; this.pm[i] = life; this.pz[i] = size; this.pgr[i] = grav; this.pop[i] = op; this.pw[i] = grow; const c = this._c ||= new T.Color(); c.set(color); this.pc.set([c.r, c.g, c.b], i * 3); }
  burst(car, kind, amt = 1) {
    const R = Math.random, f = car.fr, v = .82, c = this.pal, at = (x, y, z) => [car.px + f.bx * x + f.nx * y + f.tx * z, car.py + f.by * x + f.ny * y + f.ty * z, car.pz + f.bz * x + f.nz * y + f.tz * z];
    const go = (n, off, sp, color, life, size, gr, inh = v, op, grow) => { for (let i = 0; i < n; i++) { const p = at(...off()), a = [R() - .5, R() * .9, R() - .5]; this.spawn(...p, car.ux * inh + (f.bx * a[0] + f.nx * a[1] + f.tx * a[2]) * sp, car.uy * inh + (f.by * a[0] + f.ny * a[1] + f.ty * a[2]) * sp, car.uz * inh + (f.bz * a[0] + f.nz * a[1] + f.tz * a[2]) * sp, life * (.5 + R()), size, color, gr, op, grow); } };
    if (kind === 'rail') go(Math.ceil(4 + amt), () => [(car.scrape || car.wallS || 1) * 1.1, .4, R() * 3 - 1.5], 16, R() < .5 ? 0xffe9a0 : 0xffb040, .35, .22, 20);
    if (kind === 'land') go(Math.ceil(6 + amt), () => [(R() - .5) * 2.4, .1, R() * 3 - 1.5], 12, 0xcfd3d8, .5, .5, 6, .6);
    if (kind === 'pad') { const k = this.lastPad?.k || 3; go(k === 1 ? 10 : 6, () => [(R() - .5) * 2, .3, 0], k === 1 ? 15 : 11, [0, c.acc, 0xff4fae, c.mel][k], .5, k === 1 ? .38 : .28, 4); }
    if (kind === 'konfetti') { const K = [c.acc, c.rail, 0xffffff, c.mel, 0xff4fae]; for (let i = 0; i < 110; i++) { const p = at((R() - .5) * 26, 5 + R() * 9, 22 + R() * 60); this.spawn(...p, (R() - .5) * 9, 5 + R() * 8, (R() - .5) * 9, 1.6 + R() * 1.4, .34, K[i % 5], 7); } }
    if (kind === 'block') go(Math.ceil(10 + amt * .5), () => [(R() - .5) * 2, .2 + R(), 2.5], 12 + amt * .25, R() < .5 ? c.rail : c.line, .7, .4, 18, .1);
    if (kind === 'boost') go(16, () => [(R() - .5), .4, -2], 14, c.acc, .5, .4, 0, .7);
    if (kind === 'drift') go(1, () => [(R() < .5 ? .95 : -.95), .3, -1.5], 4, 0xe9e6e4, .7, .9, -2, .3, .22, 2.6);
  }
  makeSpeedLines() { const n = 70, p = new Float32Array(n * 6); this.sl = Array.from({ length: n }, () => ({ a: Math.random() * 6.283, r: 4.5 + Math.random() * 6, z: -Math.random() * 26 })); const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); this.slm = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false }); this.slo = new T.LineSegments(g, this.slm); this.slo.frustumCulled = false; this.cam.add(this.slo); this.scene.add(this.cam); }

  // ---------- jedes Bild ----------
  // st: { car, alpha, pulse, down, energy, levels, dt, mode }
  // Bild nach rechts schieben, damit das Auto neben der Menütafel steht
  offset(px) { const c = this.cam, w = innerWidth, h = innerHeight; px = w > 720 ? Math.round(px) : 0; const k = px * 1e5 + w + h * 7; if (k === this.offK) return; this.offK = k; if (px) c.setViewOffset(w, h, -px, 0, w, h); else c.clearViewOffset(); }
  update(st) {
    const { car, dt } = st, u = this.u, t = this.tmp, tr = this.tr, pulse = st.pulse || 0, down = st.down || 0, kick = st.kick ?? pulse * .7, snare = st.snare ?? 0; u.uTime.value += dt; u.uPulse.value = pulse; u.uDown.value = down; u.uKick.value = kick; u.uSnare.value = snare; u.uEnergy.value = st.energy ?? .5; u.uCar.value = car.s; u.uSpeed.value = car.speed; u.uCarP.value.set(car.px, car.py, car.pz); if (st.levels) u.uLv.value.set(st.levels);
    // Abschnitt: Licht und Farben ziehen in rund 0,3 s nach
    this.lastCar = car; this.section(clamp(st.sec ?? this.std.secAt(car.s), 0, this.kinds.length - 1)); { const kd = this.kinds[this.secI], q = 1 - Math.exp(-9 * dt); let hot = hotOf(kd); if (kd === 'aufbau') { const S = tr.secs[this.secI]; hot = lerp(.15, .8, clamp((car.s - S.s0) / Math.max(1, S.s1 - S.s0), 0, 1)); } u.uHot.value = lerp(u.uHot.value, hot, q); u.uCalm.value = lerp(u.uCalm.value, calmOf(kd), q); u.uSec.value.lerp((this._s ||= col(0)).set(ledOf(kd)), q); }
    const hotNow = u.uHot.value; this.hemi.intensity = this.hemiI * (1 + (.10 + .28 * this.pal.light) * down * hotNow);
    // Die Bassdrum lässt die Karosserie wippen
    if (kick > .55 && (this.kickO ?? 1) < .4 && car.ground && !calmUser) this.kick = Math.max(this.kick || 0, .22 + .3 * hotNow); this.kickO = kick; this.punch = calmUser ? 0 : lerp(this.punch || 0, down * hotNow, 1 - Math.exp(-(down * hotNow > this.punch ? 40 : 9) * dt));
    const f = car.fr, sp = car.speed, a = st.alpha || 0, p = t.a.set(car.px + car.ux * a, car.py + car.uy * a, car.pz + car.uz * a); this.pos = (this.pos || V3()).copy(p);
    const nn = t.c.set(car.nx, car.ny, car.nz), ff = t.b.set(car.fx, car.fy, car.fz); poseCar(this.car, tr, p, ff, nn, car.s + sp * a, car.ground, dt); const nose = V3(0, 0, -1).applyQuaternion(this.car.root.quaternion), up = V3(0, 1, 0).applyQuaternion(this.car.root.quaternion);
    // Karosserie federt getrennt von den Rädern: nickt beim Bremsen und Beschleunigen, legt sich in Kurven nach außen
    const acc = clamp((sp - (this.spO ?? sp)) / Math.max(dt, .004), -60, 60); this.spO = sp; this.accS = lerp(this.accS || 0, acc, 1 - Math.exp(-10 * dt)); const side = car.ground ? car.steer * Math.min(1, sp / 40) : 0;
    springBody(this.car, { kick: this.kick, nod: this.nod, lift: car.ground ? 0 : .07, pitch: car.ground ? this.accS * .0009 : 0, roll: side * .045 + clamp((car.slip || 0) * -.004, -.05, .05) }, dt); this.kick = this.nod = 0;
    this.wheelA -= sp * dt / .41; for (const w of this.car.wheels) { w.sp.rotation.x = this.wheelA; if (w.front) { const want = car.drifting && sp > 5 ? clamp(-Math.atan2(car.slip, sp), -.6, .6) : -car.steer * .38 / (1 + sp * .012); this.frontA = lerp(this.frontA || 0, want, 1 - Math.exp(-16 * dt)); w.st.rotation.y = this.frontA; } }
    this.car.brake.material.color.setHex(st.brake ? 0xff5040 : 0x7a1010); const fl = clamp((car.boostV || 0) / 9, 0, 1) * .9 + (car.onStrip ? 1 : 0) + .12; for (const q of this.car.flames) { q.scale.set(1 + fl * .5, 1 + fl * .5, (.35 + fl * 2.3) * (.8 + Math.random() * .4)); q.material.color.set(this.pal.acc).lerp(this._w ||= col(0xffffff), .45); }
    // Schatten auf der Straße
    { const R = t.r ||= {}, k = clamp(1 - car.h / 38, 0, 1), g = this.shg.attributes.position, z = 1 + Math.max(0, car.h) * .05, n = V3(f.nx, f.ny, f.nz), F = nose.clone().addScaledVector(n, -nose.dot(n)).normalize(), X = V3().crossVectors(F, n); let on = car.h > -.5 && Math.abs(car.x) < f.w / 2 + 1 && !car.lost;
      if (on) { on = false; for (let i = 0; i < g.count; i++) { const u = (i % 7) / 6 * 2 - 1, v = Math.floor(i / 7) / 10 * 2 - 1; const q = t.d ||= V3(); q.copy(p).addScaledVector(X, u * 1.45 * z).addScaledVector(F, -v * 2.95 * z); roadAt(tr, q.x, q.y, q.z, car.s - v * 2.95 * z, R); if (R.ok) on = true; g.setXYZ(i, R.x + R.nx * .04, R.y + R.ny * .04, R.z + R.nz * .04); } g.needsUpdate = true; }
      this.shadow.visible = on; this.shadow.material.uniforms.uA.value = .5 * k; }
    const hot = car.ground && !st.still && (car.drifting || (st.brake && sp > 14)); this.skid(car, hot, car.drifting ? clamp(Math.abs(car.slip) / 16, .25, .8) : .4); if (hot && car.drifting && Math.random() < dt * 90) this.burst(car, 'drift');
    this.fx(car, dt, p, nn, ff); this.camera(st, p, nn, ff, sp, dt);
    // nur Nahes zeichnen
    const far = [1100, 1900, 2600][this.quality], i0 = st.all ? 0 : clamp(Math.floor((car.s - 700) / DS), 0, tr.n), i1 = st.all ? tr.n : clamp(Math.ceil((car.s + far) / DS), 0, tr.n);
    this.roadG.setDrawRange(this.roadAtI[i0], this.roadAtI[i1] - this.roadAtI[i0]); this.railG.setDrawRange(this.railAtI[i0], this.railAtI[i1] - this.railAtI[i0]); const l0 = Math.min(tr.n - 1, Math.max(i0, Math.floor(car.s / DS) - 12)), l1 = Math.min(i1, l0 + 300); this.lineG.setDrawRange(l0 * 6, (l1 - l0) * 6); this.std.update(car, st);
    this.sun.position.copy(p).addScaledVector(u.uSun.value, 50); this.sun.target.position.copy(p); this.sun.target.updateMatrixWorld(); this.points.material.uniforms.uH.value = this.r.domElement.height * .9;
  }
  fx(car, dt, p, nn, ff) {
    for (let i = 0; i < this.pn; i++) { if (this.pl[i] <= 0) { this.ps[i] = 0; continue; } this.pl[i] -= dt; const k = Math.max(0, this.pl[i] / this.pm[i]); this.ps[i] = this.pw[i] ? this.pz[i] * (1 + (1 - k) * this.pw[i]) : this.pz[i] * k; this.po[i] = this.pop[i] * (this.pw[i] ? k : Math.min(1, this.ps[i] * 3)); this.pv[i * 3 + 1] -= this.pgr[i] * dt; const d = Math.exp(-1.2 * dt); for (let q = 0; q < 3; q++) { this.pv[i * 3 + q] *= d; this.pp[i * 3 + q] += this.pv[i * 3 + q] * dt; } }
    for (const k of ['position', 'aC', 'aS', 'aO']) this.pg.attributes[k].needsUpdate = true;
    const X = V3().crossVectors(ff, nn), str = clamp((car.boostV || 0) / 10 + (car.onStrip ? .7 : 0), 0, 1) * (car.drifting ? 0 : 1);
    for (const T0 of this.trails) { const c = V3().copy(p).addScaledVector(X, T0.side * .95).addScaledVector(ff, -1.7).addScaledVector(nn, .3), P = T0.p, A = T0.a; if (this.trailReset) for (let i = 0; i < this.tl; i++) { P.set([c.x, c.y, c.z, c.x, c.y, c.z], i * 6); A[i * 2] = A[i * 2 + 1] = 0; } P.copyWithin(6, 0, (this.tl - 1) * 6); A.copyWithin(2, 0, (this.tl - 1) * 2); P.set([c.x - nn.x * .1, c.y - nn.y * .1, c.z - nn.z * .1, c.x + nn.x * .1, c.y + nn.y * .1, c.z + nn.z * .1], 0); A[0] = A[1] = str * .75; for (let i = 0; i < this.tl * 2; i++) A[i] *= Math.exp(-2.4 * dt); T0.g.attributes.position.needsUpdate = T0.g.attributes.aA.needsUpdate = true; } this.trailReset = false;
  }
  camera(st, p, nn, ff, sp, dt) {
    const c = this.cam, car = st.car, m = st.mode || 'chase'; this.shake *= Math.exp(-6 * dt);
    if (m === 'orbit') { // Auto von allen Seiten, fürs Menü
      const a = u => this.u.uTime.value * u, d = 8.5 + Math.sin(a(.13)) * 2.5, q = a(.16), X = V3().crossVectors(ff, nn); c.position.copy(p).addScaledVector(X, Math.sin(q) * d).addScaledVector(ff, -Math.cos(q) * d).addScaledVector(nn, 2.3 + Math.sin(a(.21)) * 1.1); this.camUp.lerp(nn, 1 - Math.exp(-6 * dt)).normalize(); c.up.copy(this.camUp); c.lookAt(this.tmp.b.copy(p).addScaledVector(nn, .8)); this.offset(st.shift || 0); c.fov = 58; c.updateProjectionMatrix(); this.slm.opacity = 0; return;
    }
    this.offset(0);
    if (m === 'free') { this.slm.opacity = 0; return; }
    const f = car.fr, v = V3(car.ux, car.uy, car.uz).divideScalar(sp || 1), want = V3().copy(ff).multiplyScalar(.45).addScaledVector(sp > 6 ? v : ff, .4).addScaledVector(V3(f.tx, f.ty, f.tz), .35).normalize(), onE = this.tr.stick[f.k ?? 0];
    const qd = 1 - Math.exp(-(onE ? 13 : 7.5) * dt), qu = 1 - Math.exp(-(onE ? 11 : 5) * dt); this.camDir.lerp(want, qd).normalize(); this.camUp.lerp(nn, qu).normalize();
    const [D, H, L] = [[6.6, 2.35, 9], [9.4, 3.6, 10], [-.35, 1.32, 20]][this.camMode], zoom = 1 + clamp((car.boostV || 0) * .012, 0, .16), portrait = this.cam.aspect < 1 ? 1.25 : 1;
    c.position.copy(p).addScaledVector(this.camDir, -D * zoom * portrait).addScaledVector(this.camUp, H * portrait); if (this.shake > .01) c.position.add(V3(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(this.shake * .35));
    this.car.root.visible = this.camMode !== 2; c.up.copy(this.camUp); c.lookAt(this.tmp.b.copy(p).addScaledVector(this.camDir, L).addScaledVector(this.camUp, .9));
    const fv = clamp(60 + sp * .2 + (car.boostV || 0) * .55, 60, 92); this.fov = lerp(this.fov, fv, 1 - Math.exp(-4 * dt)); c.fov = this.fov + (this.cam.aspect < 1 ? 12 : 0) - (this.punch || 0) * 1.5; c.updateProjectionMatrix();
    // Tempo-Striche am Bildrand
    const o = clamp((sp - 62) / 45, 0, 1) * .5; this.slm.opacity = o; if (o > 0) { const P = this.slo.geometry.attributes.position; this.sl.forEach((l, i) => { l.z += sp * dt * 1.1; if (l.z > 2) { l.z = -20 - Math.random() * 10; l.a = Math.random() * 6.283; l.r = 4.5 + Math.random() * 6; } const x = Math.cos(l.a) * l.r, y = Math.sin(l.a) * l.r; P.setXYZ(i * 2, x, y, l.z); P.setXYZ(i * 2 + 1, x, y, l.z - 1 - sp * .025); }); P.needsUpdate = true; }
  }
}
