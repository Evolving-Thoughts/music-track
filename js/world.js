// Alles, was man sieht: Straße, Equalizer-Stadt, Himmel, Tore, Noten, Funken, Kamera.
import * as T from '../vendor/three.min.js?v=7fff7fbf';
import { DS, E } from './track.js?v=97a1be14';
import { frame, surface } from './physics.js?v=97a1be14';
import { makeCar, poseCar, springBody } from './car.js?v=97a1be14';
import { roadAt, COLS } from './road.js?v=97a1be14';
import { clamp, lerp, smooth, rng } from './dmath.js?v=97a1be14';

// Jede Tonart bekommt ihre eigene Tageszeit
export const PALETTES = [
  { name: 'Mittag', top: 0x1379d8, low: 0xc4ecff, sun: 0xfff6d2, colA: 0x9fd0ee, colB: 0xffffff, cap: 0xff4d2e, road: 0x2a303c, line: 0xffffff, rail: 0xff4d2e, acc: 0xffd21a, car: 0xff4d2e, car2: 0xffffff },
  { name: 'Abendglut', top: 0xe8452f, low: 0xffd08a, sun: 0xfff1c0, colA: 0x7e1f33, colB: 0xff8a5c, cap: 0xfff0c9, road: 0x33202a, line: 0xffe9d0, rail: 0x12b5a6, acc: 0x1ff0d0, car: 0x0fa99b, car2: 0xfff0c9 },
  { name: 'Eismeer', top: 0x0b4a63, low: 0xb4f0ee, sun: 0xffffff, colA: 0x126a80, colB: 0xe6fffd, cap: 0xff3f77, road: 0x1d2c36, line: 0xe8ffff, rail: 0xff3f77, acc: 0xff3f77, car: 0xf4fbff, car2: 0xff3f77 },
  { name: 'Canyon', top: 0x2f7fc4, low: 0xffe3b0, sun: 0xfffbe6, colA: 0xa33a18, colB: 0xffb765, cap: 0xfff3dc, road: 0x3a2a28, line: 0xfff3dc, rail: 0x1f6bff, acc: 0x23c4ff, car: 0x1f6bff, car2: 0xfff3dc },
  { name: 'Mitternacht', top: 0x04060f, low: 0x2b3a68, sun: 0xdfe8ff, colA: 0x0d1430, colB: 0x3553a8, cap: 0xff3150, road: 0x181b26, line: 0xcfdcff, rail: 0xff3150, acc: 0x7dff6a, car: 0xff3150, car2: 0xf2f5ff },
  { name: 'Dschungel', top: 0x057a6d, low: 0xe2f7b8, sun: 0xffffe0, colA: 0x0a4a40, colB: 0x7fe06a, cap: 0xffe14a, road: 0x20302c, line: 0xf5ffe0, rail: 0xffe14a, acc: 0xff5aa0, car: 0xffd21a, car2: 0x10332c },
  { name: 'Kirschblüte', top: 0xf0567f, low: 0xffe6e0, sun: 0xffffff, colA: 0xb01e4e, colB: 0xffc2d1, cap: 0x1a2cff, road: 0x35222e, line: 0xffffff, rail: 0x1a2cff, acc: 0x2ad4ff, car: 0x1a2cff, car2: 0xffffff },
];
export const paletteFor = tr => PALETTES[(tr.key * 6 + (tr.mode ? 0 : 4) + (tr.drive > 140 ? 1 : 0)) % PALETTES.length];
const col = h => new T.Color(h), V3 = (x, y, z) => new T.Vector3(x, y, z);

const FOG = `uniform vec3 uFog;uniform vec3 uFogUp;uniform float uFogD;
vec3 fogged(vec3 c,vec3 wp){float d=distance(wp,cameraPosition);float f=1.-exp(-pow(d*uFogD,1.7));float g=exp(-max(wp.y+30.,0.)*.022)*smoothstep(30.,240.,d)*.75;vec3 dir=normalize(wp-cameraPosition);return mix(c,mix(uFog,uFogUp,smoothstep(.0,.5,dir.y)),clamp(max(f,g),0.,1.));}`;
const END = '\n#include <colorspace_fragment>\n';

export class World {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.outputColorSpace = T.SRGBColorSpace;
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(65, 1, 0.3, 4200);
    this.u = { uFog: { value: col(0) }, uFogUp: { value: col(0) }, uFogD: { value: .00092 }, uTime: { value: 0 }, uPulse: { value: 0 }, uDown: { value: 0 }, uCar: { value: 0 }, uLv: { value: new Float32Array(12) }, uSun: { value: V3(.52, .52, -.68).normalize() }, uEnergy: { value: 0 } };
    this.hemi = new T.HemisphereLight(0xffffff, 0x445566, 1.7); this.sun = new T.DirectionalLight(0xffffff, 2.4); this.scene.add(this.hemi, this.sun);
    this.camDir = V3(0, 0, -1); this.camUp = V3(0, 1, 0); this.shake = 0; this.fov = 65; this.camMode = 0; this.quality = 2; this.bloomOn = true;
    this.group = null; this.tmp = { a: V3(), b: V3(), c: V3(), f: {}, g: {} }; this.makeSky(); this.makeSpeedLines(); this.resize();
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
      `varying vec3 vD;uniform vec3 uTop,uLow,uSunC,uSun;uniform float uTime,uEnergy,uNight,uPulse;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(vD);float y=max(d.y,0.);vec3 c=mix(uLow,uTop,pow(smoothstep(0.,.75,y),.62));
      float s=dot(d,normalize(uSun));c+=uSunC*(pow(max(s,0.),7.)*.12+pow(max(s,0.),60.)*.25);c=mix(c,uSunC,smoothstep(.9925,.9935,s));
      if(d.y>.015){vec2 q=d.xz/(d.y+.12);float w=n(q*1.3+uTime*.012)*.6+n(q*3.1-uTime*.01)*.3+n(q*7.)*.1;c=mix(c,mix(uLow,vec3(1.),.45),smoothstep(.55,.72,w)*.5*smoothstep(.015,.2,d.y)*(1.-uNight*.8));
      if(uNight>.5){vec2 g=floor(d.xz/(d.y+.4)*130.);float r=h(g);c+=vec3(1.)*step(.9965,r)*(.4+.6*fract(r*91.+uTime*.3));}}
      c*=1.+uPulse*uEnergy*.05;gl_FragColor=vec4(c,1.);${END}}`, { uTop: { value: col(0) }, uLow: { value: col(0) }, uSunC: { value: col(0) }, uNight: { value: 0 } }, { side: T.BackSide, depthWrite: false });
    const s = new T.Mesh(new T.SphereGeometry(10, 32, 20), m); s.frustumCulled = false; s.renderOrder = -10; this.scene.add(s);
  }

  // ---------- Welt zum Lied ----------
  build(tr, viz, pal) {
    if (this.group) { this.scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose(); if (o.material && !o.material.keep) o.material.dispose(); }); }
    this.group = new T.Group(); this.scene.add(this.group); this.tr = tr; this.viz = viz; this.pal = pal;
    const u = this.sky.uniforms; u.uTop.value.set(pal.top); u.uLow.value.set(pal.low); u.uSunC.value.set(pal.sun); const night = pal.name === 'Mitternacht'; u.uNight.value = night ? 1 : 0;
    this.u.uFog.value.set(pal.low); this.u.uFogUp.value.set(pal.low).lerp(col(pal.top), .35); this.u.uFogD.value = night ? .0011 : .00088; this.hemi.color.set(night ? 0x9fb4ff : 0xffffff); this.hemi.groundColor.set(pal.colA); this.sun.color.set(pal.sun);
    if (this.bloom) { this.bloom.strength = night ? .5 : .28; this.bloom.threshold = night ? .75 : 1; }
    this.buildGrid(); this.buildRoad(); this.buildCity(); this.buildGates(); this.buildPads(); this.buildBlocks(); this.buildGround(); this.buildCar(); this.buildFx();
    this.camDir.set(tr.tx[2], tr.ty[2], tr.tz[2]); this.camUp.set(0, 1, 0);
  }
  vizAt(time) { const v = this.viz; return clamp(Math.floor((time + (v.off || 0)) / v.step), 0, v.wave.length - 1); }

  buildGrid() { // grobes Bodenraster: Wie tief hängt die Strecke hier?
    const c = this.cell = 20, g = this.grid = new Map(), tr = this.tr;
    for (let i = 0; i < tr.n; i += 3) { const k = Math.floor(tr.px[i] / c) * 73856093 ^ Math.floor(tr.pz[i] / c) * 19349663, y = tr.py[i], o = g.get(k); if (o === undefined || y < o) g.set(k, y); }
  }
  lowest(x, z, rad) { const c = this.cell, X = Math.floor(x / c), Z = Math.floor(z / c); let m = 1e9; for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) { const y = this.grid.get((X + a) * 73856093 ^ (Z + b) * 19349663); if (y !== undefined && y < m) m = y; } return m; }

  buildRoad() {
    const tr = this.tr, pal = this.pal, n = tr.n, H = 1.1, CH = 48;
    // Beat-Phase je Streckenpunkt
    const bp = new Float32Array(n), bl = new Float32Array(n); let b = 0; for (let i = 0; i < n; i++) { const s = i * DS; while (b + 2 < tr.beats.length && tr.beats[b + 1].s <= s) b++; const l = tr.beats[b + 1].s - tr.beats[b].s; bp[i] = b + (s - tr.beats[b].s) / l; bl[i] = l; }
    const downOff = tr.beats.findIndex(q => q.down);
    const mat = this.roadMat = this.mat(`attribute vec4 aA;attribute vec4 aB;varying vec4 vA,vB;varying vec3 vN,vW;void main(){vA=aA;vB=aB;vN=normal;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec4 vA,vB;varying vec3 vN,vW;uniform vec3 uRoad,uLine,uAcc,uRail,uSun;uniform float uTime,uPulse,uDown,uCar,uMeter,uOff,uLen;${FOG}
      float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.2)))*43758.5);}
      void main(){float x=vA.x,s=vA.y,hw=vA.z,fl=vA.w;vec3 nn=normalize(vN);float li=.52+.4*max(dot(nn,uSun),0.)+.1*nn.y;vec3 c;
      if(fl<.5||fl>1.5){float ax=abs(x),px=fwidth(x)+.001,ps=fwidth(s)+.001;c=uRoad*(1.+.10*(h(floor(vec2(x*3.,s*3.)))-.5));
        c=mix(c,uRoad*1.55,smoothstep(.12,-.12,ax-vB.z*hw*.8)*.55);
        c=mix(c,uRoad*.7,(smoothstep(.55,.0,abs(ax-hw*.36))*.35));
        float bt=vB.x,fb=fract(bt+.5)-.5,db=abs(fb)*vB.y,dn=step(mod(floor(bt+.5)-uOff+uMeter*4.,uMeter),.5);
        float bar=smoothstep(.34+.3*dn+ps,.28+.3*dn,db)*step(ax,hw-1.);float near=exp(-abs(s-uCar-26.)/46.);
        c=mix(c,mix(uLine*.8,uAcc,dn*.65),bar*(.16+.3*dn+near*uPulse*.5));
        float cd=smoothstep(.13+px,.1,ax)*step(.5,fract(s/9.));c=mix(c,uLine*.8,cd*.55);
        float eg=hw-ax,cur=clamp(abs(vB.w)/16.,0.,1.);vec3 kerb=mix(uLine,uRail,step(.5,fract(s/5.)));
        c=mix(c,mix(uLine,kerb,step(.3,cur)),smoothstep(.85+px,.85,eg));
        if(fl>1.5){float ch=fract((s-ax*1.15)/7.-uTime*2.2);c=mix(c,uAcc*(1.25+uPulse*.8),smoothstep(.5,.56,ch)*step(ax,hw-1.2)*.9);}
        if(s<20.&&s>12.||abs(s-uLen)<3.){vec2 q=floor(vec2(x/1.6+40.,s/1.5));c=mix(uLine,vec3(.06),mod(q.x+q.y,2.));}
        c*=li;c+=uAcc*near*uPulse*.05;
      }else{c=mix(uRoad*.55,uRoad*.9,.5+.5*nn.y)*li;c=mix(c,uRail,smoothstep(.0,.1,vB.z)*.0);}
      gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uRoad: { value: col(pal.road) }, uLine: { value: col(pal.line) }, uAcc: { value: col(pal.acc) }, uRail: { value: col(pal.rail) }, uMeter: { value: tr.meter }, uOff: { value: Math.max(0, downOff) }, uLen: { value: tr.len } }, { side: T.DoubleSide });
    const rmat = this.railMat = this.mat(`attribute vec3 aR;varying vec3 vR,vW;void main(){vR=aR;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec3 vR,vW;uniform vec3 uRail,uLine,uAcc;uniform float uPulse,uCar;${FOG}void main(){float s=vR.x,v=vR.y;vec3 c=mix(uRail,uLine,step(.62,v)*step(.5,fract(s/6.+v*.3)));c*=.62+.3*v;float n=exp(-abs(s-uCar-30.)/50.);c+=uAcc*smoothstep(.86,.9,v)*(.12+n*uPulse*.7);gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uRail: { value: col(pal.rail) }, uLine: { value: col(pal.line) }, uAcc: { value: col(pal.acc) } }, { side: T.DoubleSide });
    this.chunks = [];
    for (let c0 = 0; c0 < n - 1; c0 += CH) {
      const c1 = Math.min(n - 1, c0 + CH), P = [], N = [], A = [], B = [], I = [], RP = [], RR = [], RI = [];
      const v = (i, x, y, nx, ny, nz, fl) => { P.push(tr.px[i] + tr.bx[i] * x + tr.nx[i] * y, tr.py[i] + tr.by[i] * x + tr.ny[i] * y, tr.pz[i] + tr.bz[i] * x + tr.nz[i] * y); N.push(nx, ny, nz); A.push(x, i * DS, tr.w[i] / 2, fl); B.push(bp[i], bl[i], this.viz.wave[this.vizAt(tr.time[i])] / 255, tr.a[i]); return P.length / 3 - 1; };
      let prev = null, pr = [null, null];
      for (let i = c0; i <= c1; i++) {
        const hw = tr.w[i] / 2, fl = tr.boost[i] ? 2 : 0;
        if (tr.gap[i] && (i === c1 || tr.gap[i + 1])) { prev = null; pr = [null, null]; continue; }
        const nx = tr.nx[i], ny = tr.ny[i], nz = tr.nz[i], bx = tr.bx[i], by = tr.by[i], bz = tr.bz[i], ib = hw - .9, q = []; for (let c = 0; c <= COLS; c++) q.push(v(i, hw * (2 * c / COLS - 1), 0, nx, ny, nz, fl));
        q.push(v(i, hw, 0, bx, by, bz, 1), v(i, hw - .5, -H, bx, by, bz, 1), v(i, ib - .5, -H, -nx, -ny, -nz, 1), v(i, -ib + .5, -H, -nx, -ny, -nz, 1), v(i, -hw + .5, -H, -bx, -by, -bz, 1), v(i, -hw, 0, -bx, -by, -bz, 1));
        if (prev) for (let a = 0; a < COLS + 6; a++) { if (a >= COLS && (a - COLS) % 2 === 0) continue; const b = a + 1; I.push(prev[a], prev[b], q[a], prev[b], q[b], q[a]); }
        prev = q;
        for (let k = 0; k < 2; k++) {
          if (!(tr.rail[i] & (k ? 2 : 1))) { pr[k] = null; continue; } const sd = k ? 1 : -1, o = RP.length / 3;
          for (const [dx, y, vv] of [[.02, -.35, 0], [.1, .55, .62], [.06, .95, 1], [.34, .95, 1], [.4, -.35, 0]]) { const x = sd * (hw + dx); RP.push(tr.px[i] + bx * x + nx * y, tr.py[i] + by * x + ny * y, tr.pz[i] + bz * x + nz * y); RR.push(i * DS, vv, sd); }
          if (pr[k] !== null) for (let e = 0; e < 4; e++) { const a = pr[k] + e, b = o + e; RI.push(a, a + 1, b, a + 1, b + 1, b); } pr[k] = o;
        }
      }
      if (I.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('aA', new T.Float32BufferAttribute(A, 4)); g.setAttribute('aB', new T.Float32BufferAttribute(B, 4)); g.setIndex(I); const m = new T.Mesh(g, mat); this.group.add(m); this.chunks.push({ m, s: (c0 + c1) / 2 * DS }); }
      if (RI.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(RP, 3)); g.setAttribute('aR', new T.Float32BufferAttribute(RR, 3)); g.setIndex(RI); const m = new T.Mesh(g, rmat); this.group.add(m); this.chunks.push({ m, s: (c0 + c1) / 2 * DS }); }
    }
    // Stützpfeiler
    const pil = []; for (let i = 20; i < n; i += 28) { if (tr.gap[i] || tr.ny[i] < .55 || tr.stick[i]) continue; const y = tr.py[i] - 1; let ok = true; for (let q = 0; q < n; q += 5) if (Math.abs(q - i) > 14 && Math.hypot(tr.px[q] - tr.px[i], tr.pz[q] - tr.pz[i]) < 13 && tr.py[q] < y) { ok = false; break; } if (ok) pil.push([tr.px[i], y, tr.pz[i]]); }
    const pg = new T.CylinderGeometry(.9, 1.7, 1, 8, 1, true); pg.translate(0, -.5, 0); const pm = new T.InstancedMesh(pg, this.mat(`varying vec3 vW,vN;void main(){vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);vW=w.xyz;vN=normal;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec3 vW,vN;uniform vec3 uRoad,uSun;${FOG}void main(){vec3 c=uRoad*(1.+.7*max(dot(normalize(vN),uSun),0.));gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uRoad: { value: col(pal.road).lerp(col(pal.colA), .35) } }), pil.length);
    const M = new T.Matrix4(); pil.forEach((p, i) => pm.setMatrixAt(i, M.makeScale(1, p[1] + 60, 1).setPosition(p[0], p[1], p[2]))); pm.frustumCulled = false; this.group.add(pm);
  }

  // Die Stadt ist das Spektrum des Songs: nah an der Straße der Bass, weiter draußen die Höhen
  buildCity() {
    const tr = this.tr, v = this.viz, used = new Set(), R = rng(7), sz = 17, pal = this.pal;
    const mat = this.cityMat = this.mat(`attribute vec4 iP;attribute vec3 iS;varying vec3 vN,vW;varying vec3 vL;varying float vB;uniform float uLv[12];void main(){float lv=uLv[int(iS.y+.5)];float hh=iP.w*(1.+lv*.16);vec3 p=vec3(position.x*iS.x,position.y*hh,position.z*iS.x)+iP.xyz;vN=normal;vL=vec3(position.y*hh,hh,iS.z);vB=lv;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vN,vW,vL;varying float vB;uniform vec3 uA,uB,uCap,uSun;${FOG}void main(){float y=vL.x,h=vL.y,t=y/h;vec3 c=mix(uA,uB,smoothstep(.25,1.,t)*(.75+.25*vL.z));float sg=fract((h-y)/3.4);float d=distance(vW,cameraPosition);c*=1.-.32*smoothstep(.16,.1,sg)*(1.-smoothstep(200.,520.,d));float top=smoothstep(3.5,3.3,h-y);c=mix(c,uCap,top*(.55+.45*vB));vec3 n=normalize(vN);c*=.5+.36*max(dot(n,uSun),0.)+.12*n.y;c+=uCap*top*vB*.16;gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uA: { value: col(pal.colA) }, uB: { value: col(pal.colB) }, uCap: { value: col(pal.cap) } });
    const box = new T.BoxGeometry(1, 1, 1).toNonIndexed(); box.translate(0, .5, 0); { const p = box.attributes.position, n = box.attributes.normal, P = [], N = []; for (let i = 0; i < p.count; i += 3) { if (n.getY(i) < -.5) continue; for (let k = 0; k < 3; k++) { P.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k)); N.push(n.getX(i + k), n.getY(i + k), n.getZ(i + k)); } } box.setAttribute('position', new T.Float32BufferAttribute(P, 3)); box.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); }
    this.cityChunks = []; let P = [], S = [], bb = new T.Box3(), s0 = 0; const stepI = 8, per = 24;
    const flush = s1 => { if (!P.length) return; const g = new T.InstancedBufferGeometry(); g.setAttribute('position', box.attributes.position); g.setAttribute('normal', box.attributes.normal); g.setAttribute('iP', new T.InstancedBufferAttribute(new Float32Array(P), 4)); g.setAttribute('iS', new T.InstancedBufferAttribute(new Float32Array(S), 3)); g.instanceCount = P.length / 4; g.boundingSphere = bb.getBoundingSphere(new T.Sphere()); g.boundingSphere.radius += 30; const m = new T.Mesh(g, mat); this.group.add(m); this.cityChunks.push({ m, s: (s0 + s1) / 2 }); P = []; S = []; bb = new T.Box3(); s0 = s1; };
    for (let i = 0, q = 0; i < tr.n; i += stepI, q++) {
      let hx = tr.bx[i], hz = tr.bz[i], l = Math.hypot(hx, hz); if (tr.stick[i] || l < .3) continue; hx /= l; hz /= l; const vi = this.vizAt(tr.time[i]);
      for (let b = 0; b < 12; b++) for (const sd of [-1, 1]) {
        const off = 34 + b * (17 + b * 1.9) + R() * 9, x = tr.px[i] + hx * sd * off, z = tr.pz[i] + hz * sd * off, gx = Math.round(x / sz), gz = Math.round(z / sz), key = gx * 100003 + gz; if (used.has(key)) continue; used.add(key);
        const X = gx * sz, Z = gz * sz, e = v.land[vi * 12 + b] / 255, lim = Math.min(this.lowest(X, Z, 1), this.lowest(X, Z, 2) + 20), base = -60, want = Math.max(6, tr.py[i] * .5 - 6) + (e ** 1.7) * (34 + b * 9) - base; let h = want; if (lim < 1e8) { h = Math.min(h, lim - 9 - base); if (h < 45) continue; }
        P.push(X, base, Z, h); S.push(sz * (.62 + .3 * R()), b, R()); bb.expandByPoint(V3(X, base, Z)); bb.expandByPoint(V3(X, base + h, Z));
      }
      if (q % per === per - 1) flush(i * DS);
    }
    flush(tr.total);
  }

  buildGround() {
    const m = this.mat(`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec3 vW;uniform vec3 uA;${FOG}void main(){vec2 g=abs(fract(vW.xz/17.)-.5);float l=smoothstep(.47,.5,max(g.x,g.y));gl_FragColor=vec4(fogged(mix(uA*.8,uFog,.35+l*.2),vW),1.);${END}}`, { uA: { value: col(this.pal.colA) } });
    this.ground = new T.Mesh(new T.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), m); this.ground.position.y = -42; this.group.add(this.ground);
  }

  buildGates() {
    const tr = this.tr, pal = this.pal, f = {}; this.gates = [];
    const list = [{ s: 14, k: 2 }, ...tr.cps.map((s, i) => ({ s, k: 0, i })), { s: tr.len, k: 3 }];
    for (const S of tr.secs) if (S.s0 > 120 && !list.some(l => Math.abs(l.s - S.s0) < 90)) { const i = Math.round(S.s0 / DS); if (!tr.gap[i] && !tr.stick[i]) list.push({ s: S.s0, k: 1, lv: S.level }); }
    for (const e of tr.elems) if (e.type === E.CORK || e.type === E.LOOP) list.push({ s: e.s0 + 1, k: 4 });
    const bx = (w, h, d, x, y, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
    for (const g of list) {
      frame(tr, g.s, f); const W = f.w / 2 + 1.3, H = g.k === 3 || g.k === 2 ? 9 : g.k === 4 ? 0 : 7.6, parts = []; if (!H) continue;
      const bars = 9; for (const s of [-1, 1]) { parts.push(bx(.9, H + 3, 1.2, s * W, (H - 3) / 2)); for (let b = 0; b < 4; b++) parts.push(bx(.55, H * (.75 - b * .16), .6, s * (W + 1 + b * .85), H * (.75 - b * .16) / 2 - .6)); }
      parts.push(bx(W * 2 + .9, 1.1, 1.2, 0, H)); for (let b = 0; b < bars * 2 - 1; b++) { const q = Math.abs(b - bars + 1) / bars, hh = (1 - q) * (g.k ? 2.6 : 1.7) + .3; parts.push(bx(W * 2 / (bars * 2) * .62, hh, .5, (b - bars + 1) * W * 2 / (bars * 2), H + .55 + hh / 2)); }
      const c = { value: col(g.k === 1 ? pal.cap : g.k === 0 ? pal.acc : pal.line) }, on = { value: g.k === 1 ? .35 : .6 };
      const m = new T.Mesh(T.mergeGeometries(parts), this.mat(`varying vec3 vN,vW,vL;void main(){vN=normalize(mat3(modelMatrix)*normal);vL=position;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec3 vN,vW,vL;uniform vec3 uC,uSun;uniform float uOn,uPulse;${FOG}void main(){vec3 c=uC*(.6+.45*max(dot(vN,uSun),0.));c+=uC*uOn*(.15+.4*uPulse)*step(6.,vL.y);gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uC: c, uOn: on }));
      m.matrixAutoUpdate = false; m.matrix.makeBasis(V3(f.bx, f.by, f.bz), V3(f.nx, f.ny, f.nz), V3(-f.tx, -f.ty, -f.tz)).setPosition(f.px, f.py, f.pz); m.geometry.computeBoundingSphere(); m.matrixWorldNeedsUpdate = true; this.group.add(m); this.gates.push({ ...g, m, c, on });
    }
  }
  passGate(i) { const g = this.gates.find(q => q.k === 0 && q.i === i); if (g) { g.c.value.set(this.pal.line); g.on.value = 2; } }
  resetRun() { for (const g of this.gates) if (g.k === 0) { g.c.value.set(this.pal.acc); g.on.value = .6; } this.padHit.array.fill(-1); this.padHit.needsUpdate = true; this.skidReset(); this.trailReset = true; }

  quadInst(list, w, l, y, vs, fs, uniforms, o) { // flache Kacheln auf der Straße
    const g = new T.InstancedBufferGeometry(), n = list.length, f = {}; g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
    const c = new Float32Array(n * 3), b = new Float32Array(n * 3), t = new Float32Array(n * 3), u = new Float32Array(n * 3);
    const N = {}; list.forEach((p, i) => { frame(this.tr, p.s, f); surface(this.tr, f, p.x, N); const W = p.w || w, L = l / Math.hypot(N.tx, N.ty, N.tz); c.set([f.px + f.bx * p.x + N.x * y, f.py + f.by * p.x + N.y * y, f.pz + f.bz * p.x + N.z * y], i * 3); b.set([f.bx * W, f.by * W, f.bz * W], i * 3); t.set([N.tx * L, N.ty * L, N.tz * L], i * 3); u.set([N.x, N.y, N.z], i * 3); });
    for (const [k, a] of [['iC', c], ['iX', b], ['iZ', t], ['iU', u]]) g.setAttribute(k, new T.InstancedBufferAttribute(a, 3)); g.instanceCount = n; const m = new T.Mesh(g, this.mat(vs, fs, uniforms, o)); m.frustumCulled = false; this.group.add(m); return g;
  }
  buildPads() {
    const pads = this.tr.pads, g = this.quadInst(pads, 1.65, 2.5, .09, `attribute vec3 iC,iX,iZ,iU;attribute float iH,iB;varying vec2 vP;varying vec3 vW;varying float vH,vB;uniform float uTime;void main(){vP=position.xz;vB=iB;float h=iH<0.?0.:clamp((uTime-iH)*5.5,0.,1.);vH=iH<0.?-1.:h;float k=1.+h*.5;vec3 p=iC+iX*position.x*k-iZ*position.z*k+iU*h*.9;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec2 vP;varying vec3 vW;varying float vH,vB;uniform vec3 uAcc,uLine;uniform float uPulse;${FOG}
      float bx(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
      void main(){vec2 p=vP*vec2(1.65,2.5);float d=bx(p,vec2(1.5,2.3),.55);float ring=smoothstep(.0,-.06,d)*smoothstep(-.34,-.26,d);float fill=smoothstep(.0,-.06,d);
      float hd=length((p-vec2(-.28,1.0))*vec2(1.,1.35)*mat2(.94,.34,-.34,.94))-.62;float st=max(abs(p.x-.26)-.13,abs(p.y+.35)-1.35);float fg=max(abs(p.x-.62-.15*(p.y+1.7))-.42,abs(p.y+1.35-.45*(p.x-.26))-.24);float note=smoothstep(.05,-.03,min(hd,min(st,fg)));
      vec3 c=mix(uAcc,uLine,vB*.0+note*.9);float a=max(max(ring,note),fill*(.34+.22*uPulse));c*=1.+.35*uPulse;if(vH>=0.){a*=(1.-vH)*.8;c=mix(c,vec3(1.15),1.-vH);}a*=smoothstep(4.5,10.,distance(vW,cameraPosition));if(a<.01)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, { uAcc: { value: col(this.pal.acc) }, uLine: { value: col(0xffffff) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    this.padHit = new T.InstancedBufferAttribute(new Float32Array(pads.length).fill(-1), 1); g.setAttribute('iH', this.padHit); g.setAttribute('iB', new T.InstancedBufferAttribute(new Float32Array(pads.map(p => p.big)), 1));
  }
  hitPad(i) { this.padHit.array[i] = this.u.uTime.value; this.padHit.needsUpdate = true; }
  // Sperren: fester Klotz vom Rand her. Pfeile zeigen auf die freie Seite, davor warnt eine Markierung auf der Straße.
  buildBlocks() {
    const B = this.tr.blocks, f = {}, F = `
      float arrows(vec2 p,float d,float per){return smoothstep(.46,.5,fract((d*p.x+abs(p.y))/per-uTime*.7));}`; if (!B.length) return;
    const g = new T.InstancedBufferGeometry(), b = new T.BoxGeometry(2, 1, 2).translate(0, .5, 0); g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
    const m = new Float32Array(B.length * 16), h = new Float32Array(B.length * 4), M = new T.Matrix4(), N = {}; B.forEach((q, i) => { frame(this.tr, q.s, f); surface(this.tr, f, q.x, N); M.makeBasis(V3(f.bx, f.by, f.bz), V3(f.nx, f.ny, f.nz), V3(-f.tx, -f.ty, -f.tz)).setPosition(f.px + f.bx * q.x, f.py + f.by * q.x, f.pz + f.bz * q.x); M.toArray(m, i * 16); h.set([q.w, q.h, q.d, -q.side], i * 4); });
    const im = new T.InstancedInterleavedBuffer(m, 16); for (let k = 0; k < 4; k++) g.setAttribute('iM' + k, new T.InterleavedBufferAttribute(im, 4, k * 4)); g.setAttribute('iH', new T.InstancedBufferAttribute(h, 4)); g.instanceCount = B.length;
    const mesh = new T.Mesh(g, this.mat(`attribute vec4 iM0,iM1,iM2,iM3;attribute vec4 iH;varying vec3 vW,vN,vL,vK;varying vec4 vH;void main(){vH=iH;vec3 p=vec3(position.x*iH.x,position.y*(iH.y+.5)-.5,position.z*iH.z);vL=p;vK=normal;mat4 m=mat4(iM0,iM1,iM2,iM3);vec4 w=m*vec4(p,1.);vW=w.xyz;vN=mat3(m)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`,
      `varying vec3 vW,vN,vL,vK;varying vec4 vH;uniform vec3 uC,uL,uD,uSun;uniform float uPulse,uTime;${FOG}${F}
      void main(){float y=vL.y,top=vH.y;vec3 c=uD;if(abs(vK.z)>.5){float a=arrows(vec2(vL.x,(y-top*.5)*1.1),vH.w,1.9);c=mix(uD,uC*1.25,a);c=mix(c,uL,step(top-.16,y));c=mix(c,uL,step(y,.12));c=mix(c,uL,step(vH.x-.14,abs(vL.x)));}else if(vK.y>.5)c=uL;else c=mix(uD,uC,step(.5,fract((y+vL.z)/.9)));
      c*=.66+.42*max(dot(normalize(vN),uSun),0.);c+=uC*uPulse*.12;gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uC: { value: col(this.pal.rail) }, uL: { value: col(0xffffff) }, uD: { value: col(0x14161d) } })); mesh.frustumCulled = false; this.group.add(mesh);
    const warn = []; for (const q of B) for (let k = 0; k < 15; k++) warn.push({ s: q.s - 4 - k * 5, x: q.x, w: q.w, d: -q.side, k: 1 - k / 16 });
    const wg = this.quadInst(warn, 1, 2.5, .05, `attribute vec3 iC,iX,iZ,iU;attribute vec3 iK;varying vec2 vP;varying vec3 vW,vK;void main(){vK=iK;vP=position.xz*vec2(iK.z,2.5);vec3 p=iC+iX*position.x-iZ*position.z;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec2 vP;varying vec3 vW,vK;uniform vec3 uC;uniform float uTime;${FOG}${F}void main(){float a=arrows(vec2(vP.x,vP.y*.8),vK.x,2.6)*vK.y*.62;gl_FragColor=vec4(fogged(uC*1.15,vW),a);${END}}`, { uC: { value: col(this.pal.rail) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    wg.setAttribute('iK', new T.InstancedBufferAttribute(new Float32Array(warn.flatMap(q => [q.d, q.k, q.w])), 3));
  }

  buildCar() {
    this.car = makeCar(this.pal.car, this.pal.car2); this.group.add(this.car.root); this.wheelA = 0; this.ghosts = [];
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
    const L = this.tl = 46; this.trails = [-1, 1].map(side => { const g = new T.BufferGeometry(), p = new Float32Array(L * 6), a = new Float32Array(L * 2), I = []; for (let i = 0; i + 1 < L; i++) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aA', new T.BufferAttribute(a, 1)); g.setIndex(I); const m = new T.Mesh(g, this.mat('attribute float aA;varying float a;void main(){a=aA;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', `varying float a;uniform vec3 uC;void main(){gl_FragColor=vec4(uC*1.3,a);${END}}`, { uC: { value: col(this.pal.acc) } }, { transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending })); m.frustumCulled = false; this.group.add(m); return { g, p, a, side, m }; }); this.trailReset = true;
  }
  spawn(x, y, z, vx, vy, vz, life, size, color, grav = 12, op = 1, grow = 0) { const i = this.pi = (this.pi + 1) % this.pn; this.pp.set([x, y, z], i * 3); this.pv.set([vx, vy, vz], i * 3); this.pl[i] = life; this.pm[i] = life; this.pz[i] = size; this.pgr[i] = grav; this.pop[i] = op; this.pw[i] = grow; const c = this._c ||= new T.Color(); c.set(color); this.pc.set([c.r, c.g, c.b], i * 3); }
  burst(car, kind, amt = 1) {
    const R = Math.random, f = car.fr, v = .82, c = this.pal, at = (x, y, z) => [car.px + f.bx * x + f.nx * y + f.tx * z, car.py + f.by * x + f.ny * y + f.ty * z, car.pz + f.bz * x + f.nz * y + f.tz * z];
    const go = (n, off, sp, color, life, size, gr, inh = v, op, grow) => { for (let i = 0; i < n; i++) { const p = at(...off()), a = [R() - .5, R() * .9, R() - .5]; this.spawn(...p, car.ux * inh + (f.bx * a[0] + f.nx * a[1] + f.tx * a[2]) * sp, car.uy * inh + (f.by * a[0] + f.ny * a[1] + f.ty * a[2]) * sp, car.uz * inh + (f.bz * a[0] + f.nz * a[1] + f.tz * a[2]) * sp, life * (.5 + R()), size, color, gr, op, grow); } };
    if (kind === 'rail') go(Math.ceil(4 + amt), () => [(car.scrape || car.wallS || 1) * 1.1, .4, R() * 3 - 1.5], 16, R() < .5 ? 0xffe9a0 : 0xffb040, .35, .22, 20);
    if (kind === 'land') go(Math.ceil(6 + amt), () => [(R() - .5) * 2.4, .1, R() * 3 - 1.5], 12, c.line, .5, .5, 6, .6);
    if (kind === 'pad') go(7, () => [(R() - .5) * 2, .3, 0], 13, c.acc, .5, .32, 4);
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
    const { car, dt } = st, u = this.u, t = this.tmp, tr = this.tr; u.uTime.value += dt; u.uPulse.value = st.pulse; u.uDown.value = st.down; u.uEnergy.value = st.energy; u.uCar.value = car.s; if (st.levels) u.uLv.value.set(st.levels);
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
    const far = this.quality ? 2300 : 1300; for (const c of this.chunks) c.m.visible = c.s > car.s - 900 && c.s < car.s + far || !!st.all; const cf = [900, 1400, 2000][this.quality]; for (const c of this.cityChunks) c.m.visible = c.s > car.s - 700 && c.s < car.s + cf || !!st.all; this.ground.position.x = p.x; this.ground.position.z = p.z;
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
    const fv = clamp(60 + sp * .2 + (car.boostV || 0) * .55, 60, 92); this.fov = lerp(this.fov, fv, 1 - Math.exp(-4 * dt)); c.fov = this.fov + (this.cam.aspect < 1 ? 12 : 0); c.updateProjectionMatrix();
    // Tempo-Striche am Bildrand
    const o = clamp((sp - 62) / 45, 0, 1) * .5; this.slm.opacity = o; if (o > 0) { const P = this.slo.geometry.attributes.position; this.sl.forEach((l, i) => { l.z += sp * dt * 1.1; if (l.z > 2) { l.z = -20 - Math.random() * 10; l.a = Math.random() * 6.283; l.r = 4.5 + Math.random() * 6; } const x = Math.cos(l.a) * l.r, y = Math.sin(l.a) * l.r; P.setXYZ(i * 2, x, y, l.z); P.setXYZ(i * 2 + 1, x, y, l.z - 1 - sp * .025); }); P.needsUpdate = true; }
  }
}
