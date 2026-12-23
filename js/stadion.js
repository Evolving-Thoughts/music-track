// Das Stadion: Rasen, Ränge, Flutlicht, Videowände, Feuerwerk. Alles hängt am Lied.
// Links neben der Straße stehen die Ränge so hoch, wie der Bass laut ist, rechts folgen sie den Höhen.
// Dahinter zeigen Lichtsäulen das Spektrum genau der Stelle, an der man gerade fährt.
import * as T from '../vendor/three.min.js?v=7fff7fbf';
import { clamp, lerp, rng } from './dmath.js?v=97a1be14';

export const col = h => new T.Color(h), V3 = (x, y, z) => new T.Vector3(x, y, z);
export const END = '\n#include <colorspace_fragment>\n';
// Dunst: weit weg geht alles in die Farbe des Horizonts über
export const FOG = `uniform vec3 uFog;uniform vec3 uFogUp;uniform float uFogD;
vec3 fogged(vec3 c,vec3 wp){float d=distance(wp,cameraPosition);float f=1.-exp(-pow(d*uFogD,1.6));vec3 dir=normalize(wp-cameraPosition);return mix(c,mix(uFog,uFogUp,smoothstep(.0,.5,dir.y)),clamp(f,0.,1.));}`;
export const HASH = 'float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}';
// Fachwerk: x quer 0..1, y in Trägerbreiten. Liefert die Deckung
export const TRUSS = `float truss(vec2 q){vec2 w=fwidth(q)+1e-4;float e=.5-abs(q.x-.5);float a=clamp((.13-e)/w.x+.5,0.,1.);float f=fract(q.y);float z=mod(floor(q.y),2.)<.5?f:1.-f;
float d=abs(z-q.x)*.707;a=max(a,clamp((.055-d)/max(w.x,w.y)+.5,0.,1.));a=max(a,clamp((.07-min(f,1.-f))/w.y+.5,0.,1.));return mix(a,.5,smoothstep(.35,1.1,max(w.x,w.y)));}`;

// ---------- Tageszeiten ----------
// road, line, rail, acc, car, car2 färben auch Menü und Anzeige. asph ist der Belag in der 3D-Welt, mel die Melodielinie.
export const PALETTES = [
  { name: 'Morgen', top: 0x5f9fdc, low: 0xffe6c8, sun: 0xffe9c4, sunDir: [.75, .3, -.6], colA: 0x6f8f5a, colB: 0xe9eef2, cap: 0xffffff, road: 0x1f2a3a, line: 0xffffff, rail: 0xe23a2e, acc: 0xffd21a, car: 0x1557d6, car2: 0xffffff, asph: 0x6a6d74, grassA: 0x5d9c3a, grassB: 0x74b04a, mel: 0x1fe0ff, light: .25, hemi: 1.75, sunI: 2.1, bloom: .22 },
  { name: 'Tag', top: 0x1f6fd0, low: 0xc6e6fa, sun: 0xfff6e0, sunDir: [.45, .72, -.5], colA: 0x5f8a45, colB: 0xeef2f5, cap: 0xffffff, road: 0x20252d, line: 0xffffff, rail: 0xd9262c, acc: 0xffd21a, car: 0xd9262c, car2: 0xffffff, asph: 0x64676d, grassA: 0x4b9427, grassB: 0x62ac35, mel: 0x18d8ff, light: 0, hemi: 1.8, sunI: 2.5, bloom: .2 },
  { name: 'Abend', top: 0x33447f, low: 0xff9f5e, sun: 0xffc98a, sunDir: [-.55, .2, -.8], colA: 0x5c4a3c, colB: 0xf0d8c4, cap: 0xffe2a8, road: 0x2a2230, line: 0xffffff, rail: 0xe6392b, acc: 0xffc21a, car: 0xffb81f, car2: 0x1a1420, asph: 0x5a5560, grassA: 0x3f7a2b, grassB: 0x568f35, mel: 0x35f0d8, light: .7, hemi: 2.1, sunI: 2.4, bloom: .26 },
  { name: 'Nacht', top: 0x050b22, low: 0x24407c, sun: 0xdfe9ff, sunDir: [.3, .85, -.4], colA: 0x1c3324, colB: 0xb8c6e0, cap: 0xffffff, road: 0x141a28, line: 0xffffff, rail: 0xf0322f, acc: 0xffe14a, car: 0x35e07a, car2: 0x0b1322, asph: 0x4e525c, grassA: 0x276b22, grassB: 0x36832b, mel: 0x2affc0, light: 1, hemi: 1.7, sunI: 2.0, bloom: .3 },
];
// Ruhige Songs fahren am Morgen (Dur) oder am Abend (Moll). Bei lebhaften entscheidet die Tonart: C, E und G sind Tag, D und F Abend, A und Es Nacht
const DUR = [1, 3, 2, 3, 1, 2, 3, 1, 2, 3, 0, 1], MOLL = [2, 3, 3, 2, 2, 3, 1, 3, 2, 3, 2, 1];
export const paletteFor = tr => PALETTES[tr.drive < 95 ? (tr.mode ? 0 : 2) : (tr.mode ? DUR : MOLL)[tr.key % 12]];

// Was für ein Abschnitt ist das? Fehlt die Angabe, entscheidet die Lautstärke.
export const KIND_NAMES = { intro: 'Intro', strophe: 'Strophe', aufbau: 'Aufbau', refrain: 'Refrain', pause: 'Pause', outro: 'Outro' };
export function secKinds(tr) {
  const S = tr.secs, mx = Math.max(...S.map(s => s.level));
  return S.map((s, i) => s.kind || (s.level === mx && mx > 0 ? 'refrain' : i === 0 ? 'intro' : i === S.length - 1 && s.level < 2 ? 'outro' : S[i + 1]?.drop ? 'aufbau' : s.level === 0 ? 'pause' : 'strophe'));
}
const HOT = { intro: 0, strophe: .15, aufbau: .5, refrain: 1, pause: 0, outro: .1 }, CALM = { intro: .4, strophe: 0, aufbau: 0, refrain: 0, pause: 1, outro: .4 };
export const hotOf = k => HOT[k] ?? 0, calmOf = k => CALM[k] ?? 0;
const LED = { intro: 0x6fd0ff, strophe: 0x3aa0ff, aufbau: 0xff8a1f, refrain: 0xffd21a, pause: 0x9a78ff, outro: 0x6fd0ff };
export const ledOf = k => LED[k] ?? 0xffffff;

export class Stadion {
  constructor(world) { this.w = world; this.makeRing(); }

  // Das große Rund am Horizont. Es wandert mit der Kamera mit, wie der Himmel.
  makeRing() {
    const w = this.w, g = new T.CylinderGeometry(10, 10, 7, 72, 1, true); g.translate(0, 2.2, 0);
    this.ringMat = w.mat(`varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
      `varying vec3 vD;uniform vec3 uFog,uSec,uGrass,uSunC,uSun;uniform float uTime,uPulse,uDown,uHot,uLight;uniform float uLv[12];${HASH}
      void main(){float R=length(vD.xz),e=vD.y/R,a=atan(vD.z,vD.x);float H=.098+.026*cos(a*2.+.6)+.006*cos(a*5.);float pe=fwidth(e)+1e-5,pa=min(fwidth(a),.01)+1e-5;
      float sunF=.55+.45*dot(normalize(vec3(-vD.x,0.,-vD.z)),normalize(vec3(uSun.x,0.,uSun.z)));float day=1.-uLight;
      vec3 c=uGrass;float al=1.;
      if(e<H){float t=e/H;c=vec3(.42,.44,.48);
        float tier=t*3.,ti=floor(tier),tf=fract(tier);vec2 g=vec2(a*420.,e*620.);float lod=smoothstep(.5,1.6,max(pa*420.,pe*620.));float n=mix(h21(floor(g)),.5,lod);float n2=h21(floor(vec2(a*42.,tier*3.)));
        vec3 seat=mix(vec3(.20,.22,.28),mix(vec3(.62,.16,.15),vec3(.66,.68,.74),step(.5,h21(vec2(floor(a*9.),ti)))),.25+.40*n2);seat*=.45+.95*n;
        float ais=abs(fract(a*18./3.14159)-.5);seat*=mix(1.,.55,smoothstep(.47,.49,ais));
        c=seat*(.55+.5*sunF*day+.75*uLight*(.5+.5*uHot)+uPulse*uHot*.22);
        c+=vec3(1.)*step(.9975,h21(floor(g*.5)+floor(uTime*7.)))*(.15+uHot*.9)*(1.-lod)*uLight;
        float led=smoothstep(.80-pe/H*3.,.80,tf);float k=floor(a*36.),lv=uLv[int(mod(k,12.))];float br=step(fract(a*36.),.86)*step((tf-.8)*5.,.12+lv);
        c=mix(c,vec3(.03,.035,.05)+uSec*br*(.8+.9*uLight+uDown*uHot),led*step(ti,1.5));
        if(ti>1.5&&tf>.86)c=vec3(.05,.055,.07);
      }else{float y=e-H;
        if(y<.017){float l=step(.55,fract(a*90.))*step(.004,y)*step(y,.010);c=mix(vec3(.66,.69,.74)*(.45+.6*sunF*day+.25*uLight),vec3(.09,.1,.12),smoothstep(.0045,.0035,y));c=mix(c,vec3(1.5,1.55,1.7),l*(.25+uLight*.9));}
        else{ // Flutlichtmasten
          float m=a*9./3.14159,id=floor(m),x=(fract(m)-.5)*3.14159/9.;float hh=.075+.02*h21(vec2(id,3.));al=0.;c=vec3(.3,.32,.36);float yy=y-.017;
          al=max(al,clamp((.0016-abs(x))/pa+.5,0.,1.)*step(yy,hh));vec2 q=vec2(x,yy-hh-.012);vec2 b=vec2(.021,.013);
          float pn=clamp((b.x-abs(q.x))/pa+.5,0.,1.)*clamp((b.y-abs(q.y))/pe+.5,0.,1.);if(pn>0.){vec2 z=fract(vec2((q.x+b.x)/(2.*b.x)*6.,(q.y+b.y)/(2.*b.y)*4.))-.5;float lp=smoothstep(.42,.28,length(z));c=mix(vec3(.16,.17,.2),vec3(1.,.98,.92)*(.75+uLight*(.75+uDown*uHot*1.6)),max(lp,smoothstep(.25,.6,pa*90.)*.6));al=max(al,pn);}
          float gl=exp(-length(q*vec2(1.,1.1))*38.)*uLight*(.42+.5*uHot*uDown);if(al<.5&&gl>.012){c=vec3(.80,.90,1.);al=max(al,gl*.8-.0096);}
        }
      }
      c=mix(c,uFog,mix(.38,.16,uLight)*step(-1.,al));if(e<0.)c=mix(uGrass,uFog,.45);
      if(al<.01)discard;gl_FragColor=vec4(c,al);${END}}`, { uGrass: { value: col(0) }, uSunC: { value: col(0) }, uLight: w.u.uLight }, { side: T.BackSide, depthWrite: false, transparent: true });
    const m = this.ring = new T.Mesh(g, this.ringMat); m.frustumCulled = false; m.renderOrder = -9; w.scene.add(m);
  }

  build(group, tr, viz, pal) {
    this.g = group; this.tr = tr; this.viz = viz; this.pal = pal; this.kinds = secKinds(tr); this.chunks = []; this.R = rng(11);
    this.ringMat.uniforms.uGrass.value.set(pal.grassA); this.ringMat.uniforms.uSunC.value.set(pal.sun);
    this.grid(); this.ground(); this.beats(); this.stands(); this.towers(); this.masts(); this.trees(); this.screens(); this.beams(); this.fireworks();
  }
  secAt(s) { const S = this.tr.secs; let i = 0; while (i + 1 < S.length && S[i + 1].s0 <= s) i++; return i; }
  kindAt(s) { return this.kinds[this.secAt(s)]; }

  // Wo ist noch Platz? Raster über alle Streckenpunkte
  grid() {
    const c = 24, G = this.gr = new Map(), tr = this.tr; for (let i = 0; i < tr.n; i += 2) { const k = Math.floor(tr.px[i] / c) * 100003 + Math.floor(tr.pz[i] / c); let l = G.get(k); if (!l) G.set(k, l = []); l.push(i); }
    this.used = new Map();
  }
  // Ist der Platz (x, z) im Umkreis r bis zur Höhe top frei von Fahrbahn?
  free(x, z, r, top) {
    const c = 24, G = this.gr, tr = this.tr, X = Math.floor(x / c), Z = Math.floor(z / c), n = Math.ceil((r + 12) / c);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const l = G.get((X + a) * 100003 + Z + b); if (l) for (const i of l) if (tr.py[i] - 3.5 < top) { const q = r + tr.w[i] / 2, dx = tr.px[i] - x, dz = tr.pz[i] - z; if (dx * dx + dz * dz < q * q) return false; } }
    return true;
  }
  // Belegt eine Zelle. Nachbarn derselben Reihe dürfen sich berühren
  take(x, z, id, c = 11) { const k = Math.round(x / c) * 100003 + Math.round(z / c), o = this.used.get(k); if (o !== undefined && Math.abs(o - id) > 3) return false; this.used.set(k, id); return true; }
  busy(x, z, c = 11) { return this.used.has(Math.round(x / c) * 100003 + Math.round(z / c)); }

  inst(geo, attrs, n, mat, s = null) {
    const g = new T.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); for (const k in attrs) g.setAttribute(k, new T.InstancedBufferAttribute(new Float32Array(attrs[k][0]), attrs[k][1])); g.instanceCount = n;
    const m = new T.Mesh(g, mat); m.frustumCulled = false; this.g.add(m); if (s !== null) this.chunks.push({ m, s }); return m;
  }

  ground() {
    const m = this.w.mat(`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec3 vW;uniform vec3 uA,uB,uSec,uCarP;uniform float uKick,uHot,uCalm,uLight,uPulse;${FOG}${HASH}
      float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
      void main(){vec2 p=vW.xz;float d=distance(vW,cameraPosition);float w=fwidth(p.x)/16.+1e-3;float sx=sin(p.x*3.14159/16.),st=clamp(sx/(w*3.14159*1.2+.06)+.5,0.,1.);st=mix(st,.5,smoothstep(.2,.7,w));
      float sz=smoothstep(-.1,.1,sin(p.y*3.14159/64.));vec3 c=mix(uA,uB,st*.8+sz*.2);float f=mix(n2(p*2.6),.5,smoothstep(40.,120.,d)),q=n2(p*.05);c*=.80+.22*f+.2*q;
      c*=mix(1.,.78,uCalm*.5);float l=exp(-distance(p,uCarP.xz)/70.);c*=1.+l*uKick*(.15+.5*uHot)+uLight*.18*uHot;c+=uSec*l*uPulse*uHot*.05;
      vec3 o=fogged(c,vW);gl_FragColor=vec4(mix(o,c,.35),1.);${END}}`, { uA: { value: col(this.pal.grassA) }, uB: { value: col(this.pal.grassB) } });
    this.plane = new T.Mesh(new T.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), m); this.plane.frustumCulled = false; this.plane.renderOrder = -8; this.g.add(this.plane);
  }

  // Raster in halben Schlägen: Ort, Richtung, Spektrum
  beats() {
    const tr = this.tr, v = this.viz, B = tr.beats, out = this.bt = []; const at = s => clamp(Math.round(s / 2), 0, tr.n - 1);
    const push = (s0, s1, b, h) => { const i = at((s0 + s1) / 2), l = Math.hypot(tr.tx[i], tr.tz[i]); const vi = this.w.vizAt(tr.time[i]) * 12, e = Array.from(v.land.subarray(vi, vi + 12), q => q / 255), sec = this.secAt((s0 + s1) / 2); out.push({ s0, s1, s: (s0 + s1) / 2, i, i0: at(s0), i1: at(s1), b, h, e, bad: l < .75 || tr.ny[i] < .3 || !!tr.stick[i] || Math.abs(tr.ty[i]) > .6, sec, kind: this.kinds[sec], fx: tr.tx[i] / (l || 1), fz: tr.tz[i] / (l || 1) }); };
    for (let b = 0; b + 1 < B.length; b++) { const a = B[b].s, c = B[b + 1].s, n = c - a > 26 ? 2 : 1; for (let h = 0; h < n; h++) push(lerp(a, c, h / n), lerp(a, c, (h + 1) / n), b, h); }
    // Auslauf hinter dem Ziel
    for (let s = tr.len; s < tr.total - 30; s += 28) push(s, s + 28, B.length, 0);
  }

  // Tribünen: ein Block je halbem Schlag. Oberkante = Lautstärke, gemessen an der Höhe der Straße
  stands() {
    const P = [], Y = [], I = []; const quad = (part, ...v) => { const o = P.length / 3; for (const [x, z, a, b, c] of v) { P.push(x, b, z); Y.push(a, c, part); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    // Punkt: x -0,5..0,5 entlang der Straße, z 0..1 nach außen, a Anteil Oberkante, b Meter dazu, c Anteil Unterkante der Sitze
    const L = -.5, H = .5;
    quad(1, [H, 0, 0, 0, 0], [L, 0, 0, 0, 0], [L, 0, 0, 1.6, 1], [H, 0, 0, 1.6, 1]);                                 // Bande vorn
    quad(0, [H, 0, 0, .4, 1], [L, 0, 0, .4, 1], [L, 1, 1, 0, 0], [H, 1, 1, 0, 0]);                                     // Sitze
    quad(2, [L, 1, 0, 0, 0], [H, 1, 0, 0, 0], [H, 1, 1, 1.2, 0], [L, 1, 1, 1.2, 0]);                                   // Rückwand
    for (const x of [L, H]) quad(3, [x, 0, 0, 0, 0], [x, 1, 0, 0, 0], [x, 1, 1, 0, 0], [x, 0, 0, .4, 1]);              // Seiten
    quad(4, [L, .28, 1, 9.4, 0], [L, 1.04, 1, 8, 0], [H, 1.04, 1, 8, 0], [H, .28, 1, 9.4, 0]);                         // Dach oben
    quad(5, [H, .28, 1, 8.7, 0], [H, 1.04, 1, 7.4, 0], [L, 1.04, 1, 7.4, 0], [L, .28, 1, 8.7, 0]);                     // Dach unten
    quad(6, [H, .28, 1, 8.2, 0], [L, .28, 1, 8.2, 0], [L, .28, 1, 9.8, 0], [H, .28, 1, 9.8, 0]);                       // Lichtkante
    for (const x of [-.46, .46]) quad(7, [x - .02, .97, 1, 0, 0], [x + .02, .97, 1, 0, 0], [x + .02, .97, 1, 8, 0], [x - .02, .97, 1, 8, 0]);
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(P, 3)); geo.setAttribute('aY', new T.Float32BufferAttribute(Y, 3)); geo.setIndex(I);
    const mat = this.standMat = this.w.mat(`attribute vec3 aY;attribute vec4 iP,iS,iE;varying vec3 vW,vL;varying vec4 vE;varying float vT,vU;void main(){float roof=step(3.5,aY.z);float rf=iE.x;float y=aY.x*iS.z+aY.y*iS.w+position.y*mix(1.,rf,roof);
      vec3 l=vec3(position.x*iS.x,y,position.z*iS.y*mix(1.,mix(1.,1.,rf),roof));vL=vec3(l.x+iP.w*0.,aY.z<.5?length(vec2(l.z,y-iS.w)):y,l.z);vT=aY.z;vE=iE;vU=position.x+.5;vec2 f=vec2(cos(iP.w),sin(iP.w));vec3 p=iP.xyz+vec3(f.x*l.x-f.y*l.z,y,f.y*l.x+f.x*l.z);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);if(roof>.5&&rf<.5)gl_Position=vec4(2.,2.,2.,1.);}`,
      `varying vec3 vW,vL;varying vec4 vE;varying float vT,vU;uniform vec3 uSec,uSun,uSunC,uRail,uCarC;uniform float uTime,uPulse,uDown,uKick,uSnare,uHot,uCalm,uLight,uCar,uAmb;uniform float uLv[12];${FOG}${HASH}
      vec3 shirt(float r){return r<.30?vec3(.80,.81,.84):r<.42?uCarC*.85:r<.58?vec3(.09,.18,.50):r<.68?vec3(.85,.62,.07):r<.76?vec3(.58,.07,.07):r<.88?vec3(.07,.08,.10):vec3(.35,.38,.42);}
      void main(){float d=distance(vW,cameraPosition);vec3 c;float hot=vE.y,seed=vE.z;float lit=uAmb*(.62+.38*uSun.y)+uLight*(.26+.30*hot);
      if(vT<.5){ // Publikum
        vec2 cs=vec2(.74,1.02),g=vec2(vL.x+seed*7.,vL.y)/cs,id=floor(g),f=fract(g);float lod=smoothstep(.28,.85,max(fwidth(g.x),fwidth(g.y)*.8));float fill=mix(.42,.97,hot);
        float r=h21(id+seed*31.),on=step(r,fill),r2=h21(id.yx*1.7+seed*11.);float hop=(uPulse*(.10+.32*hot*uHot))*(.4+.6*r2);
        float sq=h21(vec2(floor(id.x/18.),floor(id.y/9.)+seed));vec3 seat=sq<.4?vec3(.24,.26,.31):sq<.75?vec3(.10,.17,.42):uRail*.55;vec3 near=seat*(.55+.45*f.y);
        vec3 sh=shirt(h21(id*1.31+4.));float bd=step(abs(f.x-.5),.34-.10*f.y)*step(f.y-hop,.56)*step(.02,f.y);float hd=1.-smoothstep(.13,.19,length((f-vec2(.5,.68+hop))*vec2(.8,1.)));
        float arm=step(abs(abs(f.x-.5)-.31),.06)*step(f.y,.86+hop)*step(.4,f.y)*step(.55,r2)*hot*uHot;
        near=mix(near,sh,max(bd,arm)*on);near=mix(near,vec3(.62,.42,.31),hd*on);
        float n=h21(floor(g/vec2(2.,1.)))*.7+h21(floor(g/vec2(5.,3.))+9.)*.3;vec3 far=mix(seat*.75,mix(vec3(.42,.36,.36),shirt(h21(floor(g/vec2(2.,1.))+3.)),.5),fill*.75)*(.6+.75*n);far*=1.+uPulse*hot*uHot*.35*step(.5,fract(id.x*.11+id.y*.13));
        c=mix(near,far,lod);float ai=abs(vU-.5);c=mix(c,vec3(.5,.52,.56),smoothstep(.478,.484,ai));c*=lit;
        c+=vec3(1.6)*step(.9985,h21(id+floor(uTime*9.)*1.7))*uHot*hot*(1.-lod*.6);
      }else if(vT<1.5){ // Bande mit Lauflicht
        float top=vL.y;float w=fwidth(vL.x)+.001;float bar=floor((vL.x+seed*64.)/1.5);float lv=uLv[int(mod(bar,12.))];float up=vE.w;float in01=clamp((top-(up-.1))/1.5,0.,1.);
        if(top<up-.1){float lo=smoothstep(.3,1.4,max(w,fwidth(top)));c=vec3(.50,.52,.56)*.84;c*=mix(1.,.62,max(step(.90,fract(vL.x/5.)),step(.93,fract(top/5.)))*(1.-lo));c*=mix(1.,.55,smoothstep(up-1.6,up,top));c*=mix(.62,1.,smoothstep(0.,14.,top));c*=lit*.95;}
        else{float on=step(in01,.12+lv*.95)*step(.12,fract((vL.x+seed*64.)/1.5));on=mix(on,.45,smoothstep(.3,1.2,w));c=vec3(.025,.03,.045)+uSec*on*(.75+.55*uLight+.7*uPulse*uHot);}
      }else if(vT<2.5){float w=fwidth(vL.x)+fwidth(vL.y);float x=fract(vL.x/6.),y=vE.w+21.-vL.y;float rib=max(step(.84,x),step(.88,fract(y/7.)));float gl=step(.10,x)*step(x,.74)*step(.2,fract(y/7.))*step(fract(y/7.),.72);c=mix(vec3(.40,.42,.47),vec3(.62,.65,.70),rib);c=mix(c,mix(vec3(.10,.14,.20),vec3(1.,.86,.55)*1.1/max(lit,.3)*.55,uLight*step(.45,h21(floor(vec2(vL.x/6.,y/7.))+seed))),gl);c=mix(c,vec3(.40,.43,.48),smoothstep(1.2,4.,w));c*=lit*.85*mix(.55,1.,smoothstep(0.,16.,vL.y));}
      else if(vT<3.5){c=vec3(.46,.48,.53)*lit*(.72+.16*mix(step(.5,fract(vL.y/7.)),.5,smoothstep(1.,3.,fwidth(vL.y))));}
      else if(vT<4.5){c=vec3(.74,.77,.82)*(.16+.86*uAmb)*(1.-.12*step(.94,fract(vL.x/4.)));}
      else if(vT<5.5){float g=max(step(.9,fract(vL.x/3.)),step(.92,fract(vL.z/3.)));c=mix(vec3(.22,.24,.28),vec3(.42,.45,.50),g)*(.42+.55*uAmb+.10*uLight+uLight*uDown*uHot*.25);}
      else if(vT<6.5){float q=vL.x/2.2,z=vE.x>0.?fract(q)-.5:0.;float l=smoothstep(.30,.22,abs(z));l=mix(l,.35,smoothstep(.4,1.2,fwidth(q)));c=mix(vec3(.60,.63,.68)*(.35+.5*uAmb),vec3(1.,.97,.9)*(.9+uLight*.45)*(1.+uDown*uHot*.8),l);}
      else c=vec3(.42,.44,.48)*lit;
      gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uSunC: { value: col(this.pal.sun) }, uRail: { value: col(this.pal.rail) }, uCarC: { value: col(this.pal.car) } }, { side: T.DoubleSide });
    const tr = this.tr, bt = this.bt; let A = { iP: [], iS: [], iE: [] }, n = 0, sA = 0; const flush = s => { if (n) this.inst(geo, { iP: [A.iP, 4], iS: [A.iS, 4], iE: [A.iE, 4] }, n, mat, (sA + s) / 2); A = { iP: [], iS: [], iE: [] }; n = 0; sA = s; };
    this.nStands = 0; let run = 0, sideNow = 1;
    bt.forEach((b, q) => {
      if (q % 96 === 95) flush(b.s); if (b.bad) return; const S = tr.secs[b.sec], hot = b.kind === 'refrain' ? 1 : b.kind === 'aufbau' ? .35 + .5 * clamp((b.s - S.s0) / (S.s1 - S.s0), 0, 1) : b.kind === 'strophe' ? .4 : .15, ends = b.s < 190 || b.s > tr.len - 260;
      // In Strophen wechselt die Tribüne alle zwei Takte die Straßenseite, in Pausen bleibt der Rasen leer
      const block = Math.floor(b.b / (tr.meter * 2 || 8)); if (block !== run) { run = block; sideNow = -sideNow; }
      for (const sd of [-1, 1]) {
        if (!ends && (b.kind === 'pause' || b.kind === 'intro' || b.kind === 'outro')) continue; if (!ends && b.kind === 'strophe' && (sd !== sideNow || block % 3 === 2)) continue;
        const near = hot > .8 || ends ? 9 : lerp(20, 10, hot), y = tr.py[b.i], hw = tr.w[b.i] / 2, off = hw + near, o = sd < 0 ? 0 : 6; let e = 0; for (const [d, g] of [[-1, .25], [0, .5], [1, .25]]) { const c = bt[clamp(q + d, 0, bt.length - 1)].e; let m = 0; for (let k = 0; k < 6; k++) m = Math.max(m, c[o + k] * (k < 4 ? 1 : .8)); e += m * g; }
        const top = Math.max(9, Math.round((y + lerp(-7, 13, clamp(e * 1.15, 0, 1) ** 1.6) * (.6 + .4 * hot)) / 2) * 2), y1 = Math.max(1.5, top - 21), dep = (top - y1) * 1.05, nx = -b.fz * sd, nz = b.fx * sd;          // nx, nz: von der Straße weg
        const hx = i => { const l = Math.hypot(tr.tx[i], tr.tz[i]) || 1, ax = -tr.tz[i] / l * sd, az = tr.tx[i] / l * sd; return [tr.px[i] + ax * off, tr.pz[i] + az * off]; }, [ax, az] = hx(b.i0), [cx, cz] = hx(b.i1), W = Math.hypot(cx - ax, cz - az); if (W < 5 || W > 60) continue;
        const X = (ax + cx) / 2, Z = (az + cz) / 2; let ok = true; for (const [u, v] of [[0, 0], [0, .5], [0, 1], [-.5, .1], [.5, .1], [-.5, 1], [.5, 1]]) if (!this.free(X + b.fx * u * W + nx * v * dep, Z + b.fz * u * W + nz * v * dep, 5, top + (hot > .8 ? 11 : 3))) { ok = false; break; } if (!ok) continue;
        for (const v of [.15, .55, 1]) if (!this.take(X + nx * v * dep, Z + nz * v * dep, q)) { ok = false; break; } if (!ok) continue;
        // lokales x läuft entlang der Straße, z zeigt nach außen
        const yaw = Math.atan2(-nx, nz); A.iP.push(X, 0, Z, yaw); A.iS.push(W * 1.005, dep, top, y1); A.iE.push(hot > .8 || (ends && top > 16) ? 1 : 0, ends ? Math.max(.8, hot) : hot, (q % 64) / 64, y1); n++; this.nStands++;
      }
    });
    flush(tr.total);
  }

  // Equalizer-Wände: auf der Eins stehen zwölf Lichtsäulen nebeneinander quer zur Straße, innen der Bass, außen die Höhen.
  // Ihre Höhe ist das Spektrum an dieser Stelle, die leuchtenden Stufen zeigen, was gerade klingt.
  towers() {
    const box = new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), mat = this.w.mat(`attribute vec4 iP;attribute vec4 iS;varying vec3 vN,vW;varying vec4 vL;void main(){float c=cos(iS.w),s=sin(iS.w);vec3 l=vec3(position.x*iS.x,position.y*iP.w,position.z*1.3);vec3 p=iP.xyz+vec3(c*l.x-s*l.z,l.y,s*l.x+c*l.z);vN=vec3(c*normal.x-s*normal.z,normal.y,s*normal.x+c*normal.z);vL=vec4(iP.w-l.y,iS.z,iS.y,abs(normal.z)>.5?position.x:9.);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vN,vW;varying vec4 vL;uniform vec3 uSec,uSun;uniform float uLight,uHot,uAmb,uPulse;uniform float uLv[12];${FOG}void main(){float dn=vL.x,h=vL.y,y=h-dn,lv=uLv[int(vL.z+.5)];vec3 n=normalize(vN);vec3 body=vec3(.16,.175,.21)*(.55*uAmb+.40*max(dot(n,uSun),0.)*uAmb+.20*uLight);vec3 c=body;
      if(vL.w>1.){if(n.y>.5)c=body*2.2;}else if(y>0.){float w=fwidth(y)/1.6,cell=step(.22,fract(y/1.6))*step(abs(vL.w),.42);cell=mix(cell,.7,smoothstep(.3,.9,w));float on=step(y,h*(.10+.90*lv));vec3 led=mix(uSec,vec3(1.,.13,.08),step(.80,y/h));c=mix(vec3(.018,.02,.03),led*.10,cell);c+=led*on*cell*(.80+.35*uLight+.35*uPulse*uHot);}
      else{float x=vL.w;float k=max(step(.40,abs(x)),step(.90,fract(y/6.)));c=body*mix(.8,1.9,k);}
      gl_FragColor=vec4(fogged(c,vW),1.);${END}}`);
    const tr = this.tr; let P = [], S = [], sA = 0; const flush = s => { if (P.length) this.inst(box, { iP: [P, 4], iS: [S, 4] }, P.length / 4, mat, (sA + s) / 2); P = []; S = []; sA = s; }; let bar = 0;
    this.bt.forEach((b, q) => {
      if (q % 160 === 159) flush(b.s); if (b.h || b.s > tr.len || !tr.beats[b.b]?.down) return; bar++; if (b.bad || b.s0 < 60) return; const y = tr.py[b.i0], yaw = Math.atan2(b.fx, -b.fz), hw = tr.w[b.i0] / 2;
      for (const sd of [-1, 1]) { // ganz oder gar nicht: eine halbe Wand liest sich nicht als Equalizer
        const W = []; for (let k = 0; k < 12; k++) { const e = b.e[k], off = hw + 13 + k * 4.6, x = tr.px[b.i0] - b.fz * sd * off, z = tr.pz[b.i0] + b.fx * sd * off, led = 5 + e ** 1.4 * 21, h = Math.max(led, y - 3 + e ** 1.4 * 17); if (this.busy(x, z) || !this.free(x, z, 4, h)) break; W.push([x, z, h, k, Math.min(led, h)]); }
        if (W.length < 12) continue; for (const [x, z, h, k, l] of W) { this.take(x, z, 1e6 + q * 40); P.push(x, 0, z, h); S.push(4.1, k, l, yaw); }
      }
    });
    flush(tr.total);
  }

  // Träger aus Fachwerk: vier Seiten eines Balkens von a nach b
  beam(o, a, b, r, part = 0, ups = [0, 0, 1]) {
    const A = V3(...a), B = V3(...b), d = B.clone().sub(A), l = d.length(); d.divideScalar(l); const u = V3().crossVectors(d, V3(...ups)); if (u.lengthSq() < .01) u.crossVectors(d, V3(1, 0, 0)); u.normalize(); const v = V3().crossVectors(d, u);
    for (const [p, q] of [[u, v], [v, u.clone().negate()], [u.clone().negate(), v.clone().negate()], [v.clone().negate(), u]]) { const i = o.P.length / 3; for (const [t, s] of [[0, -1], [0, 1], [1, 1], [1, -1]]) { const c = A.clone().addScaledVector(d, l * t).addScaledVector(p, r).addScaledVector(q, r * s); o.P.push(c.x, c.y, c.z); o.N.push(p.x, p.y, p.z); o.Q.push(s * .5 + .5, l * t / (2 * r), part, 0); } o.I.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  }
  plate(o, c, u, v, part, uv = [0, 0, 1, 1], k = 0) { const i = o.P.length / 3, n = V3(...u).cross(V3(...v)).normalize(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { o.P.push(c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b, c[2] + u[2] * a + v[2] * b); o.N.push(n.x, n.y, n.z); o.Q.push(a < 0 ? uv[0] : uv[2], b < 0 ? uv[1] : uv[3], part, k); } o.I.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  geo(o) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(o.P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(o.N, 3)); g.setAttribute('aQ', new T.Float32BufferAttribute(o.Q, 4)); g.setIndex(o.I); return g; }

  // Flutlichtmasten: in lauten Teilen dicht, sonst weit auseinander
  masts() {
    const o = { P: [], N: [], Q: [], I: [] }; this.beam(o, [0, 0, 0], [0, 1, 0], .9, 0); this.plate(o, [0, 1, -1], [5.4, 0, 0], [0, 3.4, .9], 1); this.plate(o, [0, 1, -.7], [-5.4, 0, 0], [0, 3.4, .9], 2);
    const mat = this.w.mat(`attribute vec4 aQ;attribute vec4 iP;attribute vec2 iS;varying vec3 vW,vN;varying vec4 vQ;void main(){vec3 l=position;float h=iS.x;if(aQ.z<.5){l.y*=h;vQ=vec4(aQ.x,l.y/1.8,aQ.zw);}else{l.y+=h-1.;vQ=aQ;}float c=cos(iP.w),s=sin(iP.w);vec3 p=iP.xyz+vec3(c*l.x-s*l.z,l.y,s*l.x+c*l.z);vN=vec3(c*normal.x-s*normal.z,normal.y,s*normal.x+c*normal.z);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vW,vN;varying vec4 vQ;uniform float uLight,uAmb,uDown,uHot;uniform vec3 uSun;${FOG}${TRUSS}void main(){vec3 c=vec3(.55,.58,.62)*(.35*uAmb+.5*uAmb*max(dot(normalize(vN),uSun),0.)+.2*uLight);float a=1.;if(vQ.z<.5)a=truss(vQ.xy);else if(vQ.z<1.5){vec2 q=vQ.xy*vec2(6.,4.);float l=smoothstep(.42,.30,length(fract(q)-.5));l=mix(l,.5,smoothstep(.3,.9,fwidth(q.x)));c=mix(vec3(.10,.11,.13),vec3(1.,.98,.92)*(.9+.75*uLight)*(1.+uDown*uHot*.8),l);}else c*=.5;if(a<.08)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, {}, { side: T.DoubleSide, alphaToCoverage: true });
    const P = [], S = [], tr = this.tr; this.mastAt = []; let last = -1e9, sd = 1;
    for (const b of this.bt) { const gap = b.kind === 'refrain' ? 130 : b.kind === 'aufbau' ? 200 : b.kind === 'strophe' ? 270 : 420; if (b.s - last < gap || b.bad) continue; const y = tr.py[b.i], h = y + 27;
      for (const [q, off] of [[sd, 15], [-sd, 15], [sd, 34], [-sd, 34]]) { const O = off + tr.w[b.i] / 2, x = tr.px[b.i] - b.fz * q * O, z = tr.pz[b.i] + b.fx * q * O; if (this.busy(x, z) || !this.free(x, z, 6, h + 5)) continue; this.take(x, z, 2e6 + P.length); const tx = tr.px[b.i] - b.fx * 40 - x, tz = tr.pz[b.i] - b.fz * 40 - z; P.push(x, 0, z, Math.atan2(tx, -tz)); S.push(h, 0); this.mastAt.push({ x, y: h, z, s: b.s }); last = b.s; sd = -q; break; } }
    if (P.length) this.inst(this.geo(o), { iP: [P, 4], iS: [S, 2] }, P.length / 4, mat);
  }

  // Bäume und Hecken stehen dort, wo das Lied leise ist
  trees() {
    const parts = []; const trunk = new T.CylinderGeometry(.35, .5, 3, 5, 1, true).translate(0, 1.5, 0), k1 = new T.IcosahedronGeometry(2.9, 1).scale(1, 1.15, 1).translate(0, 5.4, 0), k2 = new T.IcosahedronGeometry(2, 0).translate(1.3, 3.9, .7); for (const [g, c] of [[trunk, 0], [k1, 1], [k2, 1]]) { const q = g.index ? g.toNonIndexed() : g; q.setAttribute('aK', new T.Float32BufferAttribute(new Float32Array(q.attributes.position.count).fill(c), 1)); q.deleteAttribute('uv'); parts.push(q); } const geo = T.mergeGeometries(parts);
    const mat = this.w.mat(`attribute float aK;attribute vec4 iP;varying vec3 vW,vN;varying float vK;uniform float uTime;void main(){vec3 l=position*iP.w;l.x+=sin(uTime*1.3+iP.x)*.02*l.y*aK;vec3 p=iP.xyz+l;vK=aK*(.8+.4*fract(iP.x*.37));vN=normal;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`, `varying vec3 vW,vN;varying float vK;uniform vec3 uA,uSun;uniform float uAmb,uLight;${FOG}void main(){vec3 n=normalize(vN);vec3 c=vK<.1?vec3(.16,.10,.06):uA*vK*.62;c*=uAmb*(.55+.55*max(dot(n,uSun),0.)+.25*n.y)+.2*uLight;gl_FragColor=vec4(fogged(c,vW),1.);${END}}`, { uA: { value: col(this.pal.grassA) } });
    const P = [], R = this.R, tr = this.tr; for (const b of this.bt) { if (b.bad) continue; const calm = b.kind === 'pause' || b.kind === 'intro' || b.kind === 'outro'; if (R() > (calm ? .8 : b.kind === 'strophe' ? .3 : .06)) continue; for (let k = 0; k < (calm ? 3 : 1); k++) { const sd = R() < .5 ? -1 : 1, off = 20 + R() * R() * 150, x = tr.px[b.i] - b.fz * sd * off + R() * 14, z = tr.pz[b.i] + b.fx * sd * off + R() * 14, h = 1.1 + R() * 1.5; if (this.busy(x, z) || !this.free(x, z, 4, h * 9)) continue; P.push(x, 0, z, h); } }
    if (P.length) this.inst(geo, { iP: [P, 4] }, P.length / 4, mat); this.nTrees = P.length / 4;
  }

  // Videowände: Equalizer, Songtitel und der Abschnitt, der gerade läuft
  screens() {
    const c = this.cv = document.createElement('canvas'); c.width = 768; c.height = 192; this.tex = new T.CanvasTexture(c); this.tex.colorSpace = T.SRGBColorSpace; this.tex.anisotropy = 4; this.write(this.kinds[0]); document.fonts?.load('italic 850 40px Saira').then(() => this.write(this.curKind)).catch(() => {});
    const o = { P: [], N: [], Q: [], I: [] }, W = 12, H = 6.6; this.plate(o, [0, 0, 0], [W, 0, 0], [0, H, 0], 1); this.plate(o, [0, 0, -.9], [-W - .5, 0, 0], [0, H + .5, 0], 2); this.plate(o, [0, 0, -.5], [W + .5, 0, 0], [0, H + .5, 0], 2); for (const s of [-1, 1]) this.beam(o, [s * 7, -1, -1.4], [s * 7, 0, -1.4], .8, 0);
    const mat = this.w.mat(`attribute vec4 aQ;attribute vec4 iP;varying vec3 vW;varying vec4 vQ;void main(){vec3 l=position;vQ=aQ;if(aQ.z<.5){float t=-l.y;l.y=-t*(iP.y+0.)+(1.-t)*6.;vQ.y=l.y/1.6;}float c=cos(iP.w),s=sin(iP.w);vec3 p=iP.xyz+vec3(c*l.x+s*l.z,l.y,-s*l.x+c*l.z);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying vec3 vW;varying vec4 vQ;uniform sampler2D uT;uniform vec3 uSec;uniform float uAmb,uLight,uPulse,uDown,uHot;uniform float uLv[12];${FOG}${TRUSS}void main(){vec3 c=vec3(.16,.17,.2)*(.5*uAmb+.3*uLight);float a=1.;if(vQ.z<.5){a=truss(vQ.xy);c=vec3(.5,.53,.57)*(.6*uAmb+.2*uLight);}else if(vQ.z<1.5){vec2 q=vQ.xy;c=vec3(.012,.016,.03);if(q.y>.52)c+=texture2D(uT,vec2(q.x,(q.y-.52)/.48)).rgb*1.35;else{float x=q.x*24.,i=floor(x);float m=i<12.?11.-i:i-12.;float lv=uLv[int(m+.5)];float y=(q.y-.04)/.46;float seg=step(.18,fract(y*9.))*step(.14,fract(x));vec3 l=mix(uSec,vec3(1.,.2,.12),smoothstep(.7,.9,y));c+=l*seg*step(y,.08+lv*.92)*step(0.,y)*1.25;}c+=uSec*uDown*uHot*.22;}
      if(a<.08)discard;gl_FragColor=vec4(fogged(c,vW),a);${END}}`, { uT: { value: this.tex } }, { side: T.DoubleSide, alphaToCoverage: true });
    const P = [], tr = this.tr, want = [...tr.secs.map(s => s.s0 + 95), ...[]]; for (let s = 420; s < tr.len; s += 520) if (!want.some(q => Math.abs(q - s) < 260)) want.push(s); want.push(150, tr.len + 60); let sd = 1; this.screenAt = [];
    for (const s0 of want.sort((a, b) => a - b)) for (const d of [0, 14, 28, 42, 60, 80, 100]) { const i = clamp(Math.round((s0 + d) / 2), 0, tr.n - 1), l = Math.hypot(tr.tx[i], tr.tz[i]); if (l < .8 || tr.stick[i] || tr.ny[i] < .6) continue; const fx = tr.tx[i] / l, fz = tr.tz[i] / l; let done = false;
      for (const q of [sd, -sd]) { const off = tr.w[i] / 2 + 17, x = tr.px[i] - fz * q * off, z = tr.pz[i] + fx * q * off, y = tr.py[i] + 8.5; let ok = true; for (const u of [-10, 0, 10]) if (!this.free(x - fz * u, z + fx * u, 5, y + 8)) ok = false; if (!ok) continue; const a = q * -.34; P.push(x, y, z, Math.atan2(-fx, -fz) + a); this.screenAt.push(i * 2); sd = -q; done = true; break; } if (done) break; }
    if (P.length) this.inst(this.geo(o), { iP: [P, 4] }, P.length / 4, mat);
  }
  write(kind) {
    this.curKind = kind; if (!this.cv) return; const c = this.cv, g = c.getContext('2d'), led = '#' + col(ledOf(kind)).getHexString(), fit = (t, f, w) => { let s = f; do { g.font = `italic 850 ${s}px Saira, "Arial Narrow", sans-serif`; s -= 4; } while (s > 20 && g.measureText(t).width > w); };
    g.fillStyle = '#03050b'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = led; g.textAlign = 'center'; g.textBaseline = 'middle'; const t = (KIND_NAMES[kind] || '').toUpperCase(); fit(t, 118, 720); g.fillText(t, c.width / 2, 66); if (this.title) { g.fillStyle = '#fff'; fit(this.title, 52, 730); g.fillText(this.title, c.width / 2, 156); } this.tex.needsUpdate = true;
  }

  // Scheinwerfer, die in Refrains über den Himmel schwenken
  beams() {
    const g = new T.CylinderGeometry(7, .7, 1, 10, 1, true).translate(0, .5, 0); const mat = this.w.mat(`attribute vec4 iP;varying float vY,vE;varying vec3 vW;uniform float uTime,uHot,uPulse;void main(){float t=uTime*.7+iP.w*6.283;vec3 l=vec3(position.x,position.y*150.,position.z);float a=sin(t)*.55,b=cos(t*.8)*.4;l=vec3(l.x+a*l.y,l.y,l.z+b*l.y);vY=position.y;vec3 p=iP.xyz+l;vec3 n=normalize(vec3(normal.x,0.,normal.z));vec3 v=normalize(cameraPosition-p);vE=abs(dot(n,normalize(vec3(v.x,.001,v.z))));vW=p;gl_Position=uHot<.05?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `varying float vY,vE;varying vec3 vW;uniform vec3 uSec;uniform float uHot,uLight,uPulse;void main(){float d=distance(vW,cameraPosition);float a=pow(1.-vY,1.4)*vE*vE*.30*uHot*(.10+.90*uLight)*(.55+.6*uPulse)*smoothstep(1500.,600.,d)*smoothstep(12.,60.,d);gl_FragColor=vec4(mix(uSec,vec3(1.),.45)*1.1,a);${END}}`, {}, { transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
    const P = [], tr = this.tr; let last = -1e9, sd = 1; for (const b of this.bt) { if (b.kind !== 'refrain' || b.bad || b.s - last < 110) continue; const off = 62, x = tr.px[b.i] - b.fz * sd * off, z = tr.pz[b.i] + b.fx * sd * off; P.push(x, Math.max(2, tr.py[b.i] - 6), z, this.R()); last = b.s; sd = -sd; }
    this.beamN = P.length / 4; if (P.length) { this.beamM = this.inst(g, { iP: [P, 4] }, P.length / 4, mat); this.beamM.renderOrder = 5; }
  }

  // Feuerwerk rechnet die Grafikkarte: 8 Raketen mit je 130 Funken
  fireworks() {
    const K = this.fwK = 8, N = 130, D = [], A = [], R = rng(5); for (let k = 0; k < K; k++) for (let i = 0; i < N; i++) { const z = R() * 2 - 1, a = R() * 6.283, r = Math.sqrt(1 - z * z), s = .75 + .25 * R(); D.push(r * Math.cos(a) * s, z * s, r * Math.sin(a) * s); A.push(k, R()); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(D, 3)); g.setAttribute('aK', new T.Float32BufferAttribute(A, 2)); this.fwP = Array.from({ length: K }, () => new T.Vector4(0, 0, 0, -99)); this.fwC = Array.from({ length: K }, () => col(0xffffff)); this.fwI = 0;
    const m = this.fw = new T.Points(g, this.w.mat(`attribute vec2 aK;uniform vec4 uB[${K}];uniform vec3 uBC[${K}];uniform float uTime,uH;varying vec3 vC;varying float vA;void main(){int k=int(aK.x+.5);vec4 b=uB[k];float t=uTime-b.w;float up=.55;vec3 p=b.xyz;vC=uBC[k];vA=0.;float s=0.;if(t>0.&&t<up){float q=t/up;p.y-=70.*(1.-q)*(1.-q);p+=position*.5;p.y-=aK.y*6.*(1.-q);vA=step(.8,aK.y)*.9;s=1.1;vC=vec3(1.,.85,.6);}else if(t>=up&&t<up+2.3){float q=t-up;p+=position*46.*(1.-exp(-2.3*q));p.y-=5.5*q*q;float l=q/2.3;vA=(1.-l*l)*(l>.5?.55+.45*step(.4,fract(aK.y*9.+uTime*7.)):1.);s=2.1*(1.-.5*l);vC=mix(vec3(1.),uBC[k],smoothstep(0.,.14,l))*1.6;}
      vec4 v=viewMatrix*vec4(p,1.);gl_PointSize=vA>0.?clamp(s*uH/max(1.,-v.z),1.5,26.):0.;gl_Position=vA>0.?projectionMatrix*v:vec4(2.,2.,2.,1.);}`, `varying vec3 vC;varying float vA;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;gl_FragColor=vec4(vC,vA*smoothstep(.5,.1,d));${END}}`, { uB: { value: this.fwP }, uBC: { value: this.fwC }, uH: { value: 800 } }, { transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    m.frustumCulled = false; m.renderOrder = 6; this.g.add(m); this.queue = [];
  }
  // n Raketen, die auf den nächsten Schlägen links und rechts vor dem Auto platzen
  salute(car, n = 6, gap = .24) { for (let i = 0; i < n; i++) this.queue.push({ t: this.w.u.uTime.value + i * gap, i }); this.saluteN = (this.saluteN || 0) + 1; }
  shoot(car, i) {
    const tr = this.tr, k = clamp(Math.round((car.s + 230 + (i % 3) * 60 + car.speed * .5) / 2), 0, tr.n - 1), sd = i % 2 ? 1 : -1, l = Math.hypot(tr.tx[k], tr.tz[k]) || 1, off = 52 + (i * 37 % 50), q = this.fwI = (this.fwI + 1) % this.fwK, C = [this.pal.acc, 0xffffff, this.pal.mel, 0xff3b30, this.pal.car, 0xffa01f];
    this.fwP[q].set(tr.px[k] - tr.tz[k] / l * sd * off, tr.py[k] + 46 + (i * 23 % 26), tr.pz[k] + tr.tx[k] / l * sd * off, this.w.u.uTime.value); this.fwC[q].set(C[i % C.length]);
  }

  section(i, car, first) {
    const k = this.kinds[i] || 'strophe'; this.kind = k; this.write(k); if (k === 'refrain' && !first && car && this.w.quality > 0) this.salute(car, this.tr.secs[i].drop ? 8 : 6);
  }
  update(car, st) {
    const u = this.w.u, now = u.uTime.value; for (const q of this.queue) if (q.t <= now) { this.shoot(car, q.i); q.done = 1; } this.queue = this.queue.filter(q => !q.done);
    this.plane.position.set(car.px, 0, car.pz); this.fw.material.uniforms.uH.value = this.w.r.domElement.height * .9; if (this.beamM) this.beamM.visible = this.w.quality > 0 && u.uHot.value > .05 && u.uLight.value > .5;
    const cf = [900, 1500, 2100][this.w.quality]; for (const c of this.chunks) c.m.visible = c.s > car.s - 1500 && c.s < car.s + cf || !!st.all;
  }
}
