// Everything drawn in 3D: arena, cars, ball, effects and the camera.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// AI-made car bodies (FLUX picture -> TRELLIS 3D model). yaw turns the model so its nose points along +z.
// A car without an entry here, or whose file fails to load, keeps the hand-built body.
// wheels: where the model's wheels sit once it is scaled to car size (z along the car, r radius, x0 inner face).
// Cut-out head pictures (assets/heads): fans in the stands and giant heads drifting round the sky.
const HEADS = []; for (const who of ['dan', 'me']) for (let i = 1; i <= 6; i++) HEADS.push('assets/heads/' + who + i + '.png');
const CAR_MODELS = [{ url: 'assets/car_teal.glb', yaw: 0, wheels: { z: [1.19, -1.19], r: 0.56, x0: 0.74 } }, null];
import { A, CAR, PADS } from './sim.js';

export const TEAM = [0x19e3c2, 0xff3d8b];
const HW = A.W / 2, HL = A.L / 2;
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

function roundRectPath(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r);
  g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r); g.lineTo(x + r, y + h);
  g.arcTo(x, y + h, x, y + h - r, r); g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath();
}

// Pitch markings. Canvas top = z -45 (team 0's goal), bottom = z +45.
function drawPitch(g, w, h, linesOnly) {
  const s = w / A.W;
  g.fillStyle = linesOnly ? '#000' : '#04060c'; g.fillRect(0, 0, w, h);
  g.save();
  roundRectPath(g, 0, 0, w, h, A.R * s); g.clip();
  if (!linesOnly) {
    const bands = 12;
    for (let i = 0; i < bands; i++) {
      g.fillStyle = i % 2 ? '#0a3f47' : '#0f5a62';
      g.fillRect(0, (i * h) / bands, w, h / bands + 1);
    }
    let gr = g.createLinearGradient(0, 0, 0, h * 0.42);
    gr.addColorStop(0, 'rgba(25,227,194,0.34)'); gr.addColorStop(1, 'rgba(25,227,194,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.42);
    gr = g.createLinearGradient(0, h, 0, h * 0.58);
    gr.addColorStop(0, 'rgba(255,61,139,0.34)'); gr.addColorStop(1, 'rgba(255,61,139,0)');
    g.fillStyle = gr; g.fillRect(0, h * 0.58, w, h * 0.42);
    // fine speckle so the turf is not flat
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  }
  g.strokeStyle = linesOnly ? '#9ff' : '#e8ffff'; g.lineWidth = 0.35 * s;
  g.shadowColor = '#7ff'; g.shadowBlur = linesOnly ? 18 : 10;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.beginPath(); g.arc(w / 2, h / 2, 9 * s, 0, 7); g.stroke();
  g.beginPath(); g.arc(w / 2, h / 2, 0.8 * s, 0, 7); g.fillStyle = g.strokeStyle; g.fill();
  for (const top of [true, false]) {
    g.strokeStyle = top ? '#7fffe6' : '#ff8fbd'; g.shadowColor = g.strokeStyle;
    const bw = 30 * s, bd = 13 * s;
    g.strokeRect(w / 2 - bw / 2, top ? -5 : h - bd, bw, bd + 5);
    const sw = (A.GW + 4) * s, sd = 5 * s;
    g.strokeRect(w / 2 - sw / 2, top ? -5 : h - sd, sw, sd + 5);
  }
  g.restore();
}

// Points going round the walls as [x, z], pulled in from the wall by "inset".
function perimeter(n, inset) {
  const cx = HW - A.R, cz = HL - A.R, pts = [], rad = A.R - (inset || 0);
  const corners = [[cx, cz, 0], [-cx, cz, Math.PI / 2], [-cx, -cz, Math.PI], [cx, -cz, Math.PI * 1.5]];
  for (const [ox, oz, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * Math.PI / 2;
      pts.push([ox + Math.cos(a) * rad, oz + Math.sin(a) * rad]);
    }
  }
  return pts;
}
// The wall's side profile from the floor up: [inset from the wall, height] along the curved ramp, then straight up.
function wallProfile(top) {
  const p = [], N = 8;
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; p.push([A.F * (1 - Math.sin(a)), A.F * (1 - Math.cos(a))]); }
  if (top) p.push([0, A.H]);
  return p;
}

class WallBuilder {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; }
  // A sheet through several rows of points; rows[k] is a list of [x, y, z] the same length.
  sheet(rows) {
    const base = this.pos.length / 3, n = rows[0].length;
    const c0 = new THREE.Color(TEAM[0]), c1 = new THREE.Color(TEAM[1]), wh = new THREE.Color(0x66aaff), c = new THREE.Color();
    let v = 0;
    for (let k = 0; k < rows.length; k++) {
      if (k) v += Math.hypot(rows[k][0][0] - rows[k - 1][0][0], rows[k][0][1] - rows[k - 1][0][1], rows[k][0][2] - rows[k - 1][0][2]);
      let u = 0;
      for (let i = 0; i < n; i++) {
        const [x, y, z] = rows[k][i];
        if (i) u += Math.hypot(rows[0][i][0] - rows[0][i - 1][0], rows[0][i][2] - rows[0][i - 1][2]);
        const t = z / HL;
        c.copy(wh).lerp(t < 0 ? c0 : c1, Math.min(1, Math.abs(t) * 1.1));
        this.pos.push(x, y, z); this.uv.push(u / 4, v / 4); this.col.push(c.r, c.g, c.b);
        if (k && i) { const a = base + (k - 1) * n + i - 1, b = a + n; this.idx.push(a, b, a + 1, a + 1, b, b + 1); }
      }
    }
  }
  strip(pts, y0, y1) {
    let u = 0; const base = this.pos.length / 3;
    const c0 = new THREE.Color(TEAM[0]), c1 = new THREE.Color(TEAM[1]), wh = new THREE.Color(0x66aaff), c = new THREE.Color();
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (i) u += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      const k = z / HL;
      c.copy(wh).lerp(k < 0 ? c0 : c1, Math.min(1, Math.abs(k) * 1.1));
      this.pos.push(x, y0, z, x, y1, z);
      this.uv.push(u / 4, y0 / 4, u / 4, y1 / 4);
      this.col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (i) { const a = base + i * 2 - 2; this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

function buildCar(color) {
  const group = new THREE.Group();
  const tilt = new THREE.Group(); group.add(tilt);
  const model = new THREE.Group(); model.position.y = -CAR.groundY; tilt.add(model);

  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b0e16, metalness: 0.7, roughness: 0.35 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x05080f, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
  const glow = new THREE.MeshBasicMaterial({ color });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const prof = (pts, width, mat, bevel) => {
    const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3 });
    g.rotateY(-Math.PI / 2); g.translate(width / 2 - bevel, 0, 0);
    const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
  };
  const body = prof([[-1.85, 0.28], [1.7, 0.28], [1.9, 0.5], [1.25, 0.74], [-1.5, 0.88], [-1.85, 0.8]], 1.9, paint, 0.1);
  const cabin = prof([[0.95, 0.72], [0.35, 1.2], [-0.75, 1.26], [-1.4, 0.84]], 1.4, glass, 0.08);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.16, 2.5), dark); skirt.position.set(0, 0.32, 0);
  model.add(body, cabin, skirt);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.07, 0.5), dark); wing.position.set(0, 1.28, -1.65); wing.castShadow = true;
  for (const sx of [-0.7, 0.7]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.25), dark); st.position.set(sx, 1.06, -1.62); model.add(st);
  }
  const wingGlow = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 0.06), glow); wingGlow.position.set(0, 1.3, -1.9);
  model.add(wing, wingGlow);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 1.2), white); stripe.position.set(0, 0.69, 1.3); stripe.rotation.x = 0.36;
  model.add(stripe);
  for (const sx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.08), white); hl.position.set(sx, 0.52, 1.9); model.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.06), new THREE.MeshBasicMaterial({ color: 0xff2030 })); tl.position.set(sx, 0.74, -1.93); model.add(tl);
  }

  const wheels = [];
  const tyre = new THREE.CylinderGeometry(0.44, 0.44, 0.36, 20); tyre.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.27, 0.27, 0.38, 6); rim.rotateZ(Math.PI / 2);
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0d, roughness: 0.8 });
  for (const [x, z] of [[-0.98, 1.15], [0.98, 1.15], [-0.98, -1.15], [0.98, -1.15]]) {
    const w = new THREE.Group(); w.position.set(x, 0.44, z);
    const t = new THREE.Mesh(tyre, tyreMat); t.castShadow = true;
    w.add(t, new THREE.Mesh(rim, glow)); model.add(w); wheels.push(w);
  }

  const under = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.2), new THREE.MeshBasicMaterial({ map: glowTex(), color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
  under.rotation.x = -Math.PI / 2; under.position.y = 0.06; model.add(under);

  const flames = [];
  const fg = new THREE.ConeGeometry(0.24, 2.2, 10, 1, true); fg.rotateX(-Math.PI / 2); fg.translate(0, 0, -1.1);
  for (const sx of [-0.5, 0.5]) {
    const f = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    f.position.set(sx, 0.6, -1.9); f.visible = false; model.add(f); flames.push(f);
  }
  return { group, tilt, model, wheels, flames, under, pitch: 0, roll: 0 };
}

let _glow;
function glowTex() {
  if (_glow) return _glow;
  _glow = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  return _glow;
}

// Energy-fence walls: crisp animated grid, a rising scan line, and a ripple where something hits.
const WALL_VS = `varying vec2 vUv; varying vec3 vCol; varying vec3 vW;
void main(){ vUv=uv; vCol=color; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const WALL_FS = `precision highp float;
varying vec2 vUv; varying vec3 vCol; varying vec3 vW;
uniform float uTime; uniform vec4 uHit; uniform vec3 uBall;
float grid(vec2 u, float th){ vec2 g=abs(fract(u)-0.5); vec2 w=fwidth(u)*1.2; vec2 l=smoothstep(0.5-th-w, 0.5-th+w, g); return max(l.x,l.y); }
void main(){
  float big=grid(vUv, 0.02);
  float fine=grid(vUv*4.0, 0.03)*0.16;
  float scan=pow(0.5+0.5*sin(vW.y*0.7-uTime*1.6+vW.x*0.05), 16.0)*0.22;
  float base=0.035+(1.0-smoothstep(0.0,20.0,vW.y))*0.09;
  float d=distance(vW,uHit.xyz);
  float rip=exp(-abs(d-uHit.w*34.0)*0.5)*max(0.0,1.0-uHit.w*1.1);
  float near=exp(-distance(vW,uBall)*0.22)*0.55;      // the fence lights up as the ball gets close
  float a=big*0.6+fine+scan+base+rip*1.6+near*(0.3+big);
  gl_FragColor=vec4(vCol*a*1.25+vec3(rip*0.6), 1.0);
}`;
// Night sky with slow aurora bands in the two team colours.
const SKY_VS = `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const SKY_FS = `precision highp float; varying vec3 vDir; uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec3 d=normalize(vDir); float h=d.y; float a=atan(d.z,d.x);
  vec3 col=mix(vec3(0.030,0.045,0.10), vec3(0.004,0.006,0.02), smoothstep(0.0,0.7,h));
  float n=noise(vec2(a*3.0+uTime*0.05, h*5.0-uTime*0.08));
  float band=sin(a*3.0+uTime*0.12+n*2.5);
  float curtain=pow(noise(vec2(a*26.0+n*2.0, uTime*0.2)),1.5);
  float au=smoothstep(0.1,1.0,band)*smoothstep(0.08,0.3,h)*smoothstep(0.85,0.35,h)*(0.4+curtain);
  vec3 ac=mix(vec3(0.05,0.95,0.75), vec3(1.0,0.2,0.55), 0.5+0.5*sin(a*2.0+0.8));
  col+=ac*au*0.5;
  gl_FragColor=vec4(col,1.0);
}`;
// Final screen pass: speed streaks + colour split when boosting, vignette, goal flash.
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uFlash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `precision highp float; uniform sampler2D tDiffuse; uniform float uSpeed; uniform float uFlash; varying vec2 vUv;
void main(){
  vec2 c=vUv-0.5; float r2=dot(c,c);
  vec3 col;
  if (uSpeed>0.01) {
    vec2 o=c*r2*uSpeed*0.09; vec3 acc=vec3(0.0);
    for(int i=0;i<4;i++){ float t=float(i)/3.0; acc+=texture2D(tDiffuse, vUv-o*t).rgb; }
    col=acc*0.25;
    float ca=r2*uSpeed*0.012;
    col.r=mix(col.r, texture2D(tDiffuse, vUv-c*ca).r, 0.8);
    col.b=mix(col.b, texture2D(tDiffuse, vUv+c*ca).b, 0.8);
  } else col=texture2D(tDiffuse, vUv).rgb;
  col*=1.0-r2*0.75;
  col+=uFlash*vec3(1.0,0.95,0.85)*0.35;
  gl_FragColor=vec4(col,1.0);
}`,
};

const NP = 900;
class Particles {
  constructor(scene) {
    this.p = new Float32Array(NP * 3); this.c = new Float32Array(NP * 4); this.s = new Float32Array(NP);
    this.v = new Float32Array(NP * 3); this.life = new Float32Array(NP); this.max = new Float32Array(NP);
    this.size0 = new Float32Array(NP); this.grav = new Float32Array(NP); this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.c, 4));
    g.setAttribute('size', new THREE.BufferAttribute(this.s, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: 'attribute float size; attribute vec4 pcolor; varying vec4 vC; uniform float uScale; void main(){ vC=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*uScale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'varying vec4 vC; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vC.rgb, a*a*vC.a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.geo = g;
  }
  emit(x, y, z, vx, vy, vz, life, size, r, gcol, b, grav) {
    const i = this.next; this.next = (i + 1) % NP;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = this.max[i] = life; this.size0[i] = size; this.grav[i] = grav || 0;
    this.c[i * 4] = r; this.c[i * 4 + 1] = gcol; this.c[i * 4 + 2] = b; this.c[i * 4 + 3] = 1;
  }
  update(dt) {
    for (let i = 0; i < NP; i++) {
      if (this.life[i] <= 0) { this.s[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      this.v[i * 3 + 1] -= this.grav[i] * dt;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.p[i * 3 + 1] < 0.05) { this.p[i * 3 + 1] = 0.05; this.v[i * 3 + 1] *= -0.4; }
      this.s[i] = this.size0[i] * (0.4 + 0.6 * k); this.c[i * 4 + 3] = k;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.pcolor.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
}

export class Gfx {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxRatio = window.devicePixelRatio || 1;   // the screen's real pixel density: nothing sharper exists to draw
    this.ratio = this.maxRatio; this.quality = 'auto';
    this.frames = 0; this.acc = 0; this.shake = 0; this.time = 0; this.speedFx = 0; this.fps = 60; this.good = 0;
    this.hit = new THREE.Vector4(0, -100, 0, 9);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05060f);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(540, 32, 16), new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false }));
    scene.add(this.sky);
    scene.fog = new THREE.Fog(0x05060f, 90, 300);
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();

    this.cam = new THREE.PerspectiveCamera(68, 2, 0.3, 900);
    this.camYaw = 0; this.camPos = new THREE.Vector3(0, 30, -70); this.camLook = new THREE.Vector3();
    this._v = new THREE.Vector3(); this._axis = new THREE.Vector3(); this._m4 = new THREE.Matrix4();
    this.camDir = new THREE.Vector3(0, 0, 1); this.camUp = new THREE.Vector3(0, 1, 0);

    scene.add(new THREE.HemisphereLight(0x9fc8ff, 0x10202a, 0.8));
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(28, 60, -18); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 5, far: 140 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
    scene.add(sun);

    this.buildArena();
    this.buildHeads();
    this.buildBall();
    this.cars = [buildCar(TEAM[0]), buildCar(TEAM[1])];
    this.cars.forEach((c) => scene.add(c.group));
    this.cars.forEach((c, i) => CAR_MODELS[i] && this.loadCarModel(c, CAR_MODELS[i]));
    this.fx = new Particles(scene);
    this.wave = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.wave.visible = false; scene.add(this.wave); this.waveT = 9;
    this.replayCam = new THREE.Vector3(24, 9, 28);
    this.buildPost();
    this.resize();
  }

  buildArena() {
    const scene = this.scene, r = this.renderer;
    const aniso = r.capabilities.getMaxAnisotropy();
    const map = canvasTex(1024, 1536, (g, w, h) => drawPitch(g, w, h, false));
    const emis = canvasTex(1024, 1536, (g, w, h) => drawPitch(g, w, h, true));
    map.anisotropy = emis.anisotropy = aniso;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(A.W, A.L),
      new THREE.MeshStandardMaterial({ map, emissiveMap: emis, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.75, metalness: 0.05, envMapIntensity: 0.12 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshBasicMaterial({ color: 0x04060c }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.12; scene.add(outer);

    // Walls: a see-through energy fence.
    const grid = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    }, true);
    grid.anisotropy = aniso;
    // Walls with a curved ramp at the bottom. Each stretch of wall is described by a function that gives
    // its line of points when pulled in from the wall by "inset".
    const cx = HW - A.R, cz = HL - A.R, per = perimeter(10);
    const stretches = [];
    for (let q = 0; q < 4; q++) stretches.push((t) => perimeter(10, t).slice(q * 11, q * 11 + 11));
    for (const sx of [-1, 1]) stretches.push((t) => [[sx * (HW - t), -cz], [sx * (HW - t), 0], [sx * (HW - t), cz]]);
    for (const sz of [-1, 1]) {
      stretches.push((t) => [[-cx, sz * (HL - t)], [-A.GW / 2, sz * (HL - t)]]);
      stretches.push((t) => [[A.GW / 2, sz * (HL - t)], [cx, sz * (HL - t)]]);
    }
    const wb = new WallBuilder(), rb = new WallBuilder();
    for (const fn of stretches) {
      wb.sheet(wallProfile(true).map(([t, y]) => fn(t).map(([x, z]) => [x, y, z])));
      rb.sheet(wallProfile(false).map(([t, y]) => fn(t).map(([x, z]) => [x, y - 0.03, z])));
    }
    for (const sz of [-1, 1]) wb.strip([[-A.GW / 2, sz * HL], [A.GW / 2, sz * HL]], A.GH, A.H);
    const walls = new THREE.Mesh(wb.build(), this.wallMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uHit: { value: this.hit }, uBall: { value: new THREE.Vector3() } },
      vertexShader: WALL_VS, fragmentShader: WALL_FS, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
    scene.add(walls);
    // The ramp itself is solid, so it reads as something to drive on.
    const rgeo = rb.build(); rgeo.computeVertexNormals();
    const ramp = new THREE.Mesh(rgeo, new THREE.MeshStandardMaterial({ color: 0x0b3a44, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide, envMapIntensity: 0.25 }));
    ramp.receiveShadow = true; scene.add(ramp);

    const loop = new THREE.CatmullRomCurve3(per.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'catmullrom', 0.01);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(loop, 200, 0.16, 6, true), new THREE.MeshBasicMaterial({ color: 0x9fd8ff }));
    rail.position.y = A.H; scene.add(rail);

    // Goals.
    const net = canvasTex(64, 64, (g, w, h) => {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
    }, true);
    for (const sz of [-1, 1]) {
      const col = sz < 0 ? TEAM[0] : TEAM[1];
      const gm = new THREE.MeshBasicMaterial({ color: col });
      const post = new THREE.CylinderGeometry(0.3, 0.3, A.GH, 12);
      for (const sx of [-1, 1]) {
        const p = new THREE.Mesh(post, gm); p.position.set(sx * (A.GW / 2 + 0.3), A.GH / 2, sz * HL); scene.add(p);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, A.GW + 1.2, 12), gm);
      bar.rotation.z = Math.PI / 2; bar.position.set(0, A.GH + 0.3, sz * HL); scene.add(bar);
      const nt = net.clone(); nt.needsUpdate = true;
      const netMat = new THREE.MeshBasicMaterial({ map: nt, color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
      const mk = (w, h, rx, ry) => { const t = nt.clone(); t.needsUpdate = true; t.repeat.set(w / 1, h / 1);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), netMat.clone()); m.material.map = t; m.rotation.set(rx, ry, 0); scene.add(m); return m; };
      mk(A.GW, A.GH, 0, 0).position.set(0, A.GH / 2, sz * (HL + A.GD));
      mk(A.GD, A.GH, 0, Math.PI / 2).position.set(-A.GW / 2, A.GH / 2, sz * (HL + A.GD / 2));
      mk(A.GD, A.GH, 0, Math.PI / 2).position.set(A.GW / 2, A.GH / 2, sz * (HL + A.GD / 2));
      mk(A.GW, A.GD, Math.PI / 2, 0).position.set(0, A.GH, sz * (HL + A.GD / 2));
      const gf = new THREE.Mesh(new THREE.PlaneGeometry(A.GW, A.GD), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22 }));
      gf.rotation.x = -Math.PI / 2; gf.position.set(0, 0.02, sz * (HL + A.GD / 2)); scene.add(gf);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      halo.scale.set(46, 26, 1); halo.position.set(0, 5, sz * (HL + 3)); scene.add(halo);
    }

    // Boost pads.
    this.pads = PADS.map((p) => {
      const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
      const rad = p.big ? 2.0 : 1.1;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(rad, 24), new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.9 }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.04; g.add(disc);
      const ring = new THREE.Mesh(new THREE.RingGeometry(rad * 1.15, rad * 1.3, 32), new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
      let orb = null;
      if (p.big) {
        orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
        orb.position.y = 1.7; g.add(orb);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffb020, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
        sp.scale.set(5, 5, 1); orb.add(sp);
      }
      this.scene.add(g);
      return { g, disc, ring, orb };
    });

    // Stands, floodlights and stars: far scenery.
    const crowd = canvasTex(1024, 256, (g, w, h) => {
      g.fillStyle = '#070912'; g.fillRect(0, 0, w, h);
      const cols = ['#19e3c2', '#ff3d8b', '#ffffff', '#ffc23d', '#5aa0ff'];
      for (let i = 0; i < 5200; i++) {
        g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.globalAlpha = 0.25 + Math.random() * 0.6;
        const y = Math.random() * h * 0.86 + h * 0.07; g.fillRect(Math.random() * w, y, 3, 3);
      }
      g.globalAlpha = 1; g.fillStyle = '#1b2a44';
      for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 2);
    }, true);
    crowd.repeat.set(3, 1);
    const stands = new THREE.Mesh(new THREE.CylinderGeometry(92, 58, 34, 56, 1, true), new THREE.MeshBasicMaterial({ map: crowd, color: 0x8a8a8a, side: THREE.BackSide }));
    stands.position.y = 17; stands.scale.z = 1.3; scene.add(stands);
    for (const [x, z] of [[-70, -78], [70, -78], [-70, 78], [70, 78]]) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(1.5, 62, 1.5), new THREE.MeshBasicMaterial({ color: 0x141a2a }));
      mast.position.set(x, 31, z); scene.add(mast);
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xdcecff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      lamp.scale.set(44, 44, 1); lamp.position.set(x, 64, z); scene.add(lamp);
    }
    const sp = []; for (let i = 0; i < 700; i++) {
      const a = Math.random() * 6.283, e = 0.12 + Math.random() * 1.3, R = 500;
      sp.push(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, Math.sin(a) * Math.cos(e) * R);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  }

  buildHeads() {
    this.fans = []; this.flyers = []; this.cheer = 0;
    const loader = new THREE.TextureLoader();
    const rnd = (a, b) => a + Math.random() * (b - a);
    HEADS.forEach((url, i) => loader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      // Fans: four of each head spread round the stands, which slope up and away from the pitch.
      for (let k = 0; k < 4; k++) {
        const a = ((i * 4 + k) / (HEADS.length * 4)) * 6.283 + rnd(-0.05, 0.05) + (k * 2.4), t = rnd(0.16, 0.6), r = 58 + 34 * t - 2;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xb8b8b8, transparent: true, depthWrite: false }));
        const size = rnd(6.5, 9); s.scale.set(size, size, 1);
        const f = { s, x: Math.cos(a) * r, y: 34 * t + 2, z: Math.sin(a) * r * 1.3, ph: rnd(0, 6.283), sp: rnd(2.2, 3.6) };
        s.position.set(f.x, f.y, f.z); this.scene.add(s); this.fans.push(f);
      }
      // Flyer: one giant copy of each head circling in space above the stadium.
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xd0d0d0, transparent: true, depthWrite: false, fog: false }));
      const size = rnd(26, 40); s.scale.set(size, size, 1);
      const f = { s, a: (i / HEADS.length) * 6.283 + rnd(-0.2, 0.2), r: rnd(120, 190), h: rnd(55, 120), w: rnd(0.05, 0.11) * (i % 2 ? 1 : -1), ph: rnd(0, 6.283), spin: rnd(-0.5, 0.5), size };
      this.scene.add(s); this.flyers.push(f);
    }, undefined, () => {}));
  }

  // Fans bob in their seats and jump when a goal goes in; the giant heads circle, tumble and swell on goals.
  moveHeads(dt) {
    if (this.cheer > 0) this.cheer = Math.max(0, this.cheer - dt);
    const c = Math.min(1, this.cheer), t = this.time;
    for (const f of this.fans) f.s.position.y = f.y + Math.sin(t * f.sp + f.ph) * 0.35 + Math.abs(Math.sin(t * 7 + f.ph)) * 3.2 * c;
    for (const f of this.flyers) {
      f.a += f.w * dt * (1 + c * 3);
      f.s.position.set(Math.cos(f.a) * f.r, f.h + Math.sin(t * 0.4 + f.ph) * 12, Math.sin(f.a) * f.r * 1.2);
      f.s.material.rotation = Math.sin(t * 0.3 + f.ph) * 0.5 + t * f.spin * 0.3 + c * t * 3 * Math.sign(f.w);
      const k = f.size * (1 + 0.35 * c * Math.abs(Math.sin(t * 6 + f.ph)));
      f.s.scale.set(k, k, 1);
    }
  }

  buildBall() {
    const tex = canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#f3f6fb'; g.fillRect(0, 0, w, h);
      const R = 44, dx = R * 1.5, dy = R * Math.sqrt(3);
      let col = 0;
      for (let x = 0; x < w + R; x += dx, col++) {
        for (let y = (col % 2) * dy / 2 - dy; y < h + R; y += dy) {
          g.beginPath();
          for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * R * 0.94, y + Math.sin(a) * R * 0.94); }
          g.closePath();
          const pick = (col * 7 + Math.round(y / dy) * 3) % 5;
          g.fillStyle = pick === 0 ? '#161d33' : pick === 2 ? '#ffb020' : '#ffffff'; g.fill();
          g.strokeStyle = '#161d33'; g.lineWidth = 5; g.stroke();
        }
      }
    });
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(A.BR, 48, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25, metalness: 0.15, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.22 }));
    this.ball.castShadow = true; this.scene.add(this.ball);
    this.ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff0c8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.ballGlow.scale.set(8, 8, 1); this.scene.add(this.ballGlow);
    // Ring on the floor under the ball so its position is readable when it is in the air.
    this.ballMark = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.4, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    this.ballMark.rotation.x = -Math.PI / 2; this.ballMark.position.y = 0.07; this.scene.add(this.ballMark);
  }

  // Swap the hand-built body for a loaded model, scaled to the same length and sat on the ground.
  loadCarModel(car, def) {
    new GLTFLoader().load(def.url, (gltf) => {
      const obj = gltf.scene;
      obj.rotation.y = def.yaw || 0;
      const holder = new THREE.Group(); holder.add(obj);
      let box = new THREE.Box3().setFromObject(holder);
      const size = box.getSize(new THREE.Vector3());
      holder.scale.setScalar((CAR.hz * 2 + 0.3) / size.z);
      box = new THREE.Box3().setFromObject(holder);
      const c = box.getCenter(new THREE.Vector3());
      holder.position.set(-c.x, -box.min.y, -c.z);
      const maxA = this.renderer.capabilities.getMaxAnisotropy();
      obj.traverse((m) => {
        if (!m.isMesh) return;
        m.castShadow = true;
        const mat = m.material;
        mat.metalness = 0.15; mat.roughness = 0.4; mat.envMapIntensity = 0.8; mat.color.setScalar(1.7);
        if (mat.map) mat.map.anisotropy = maxA;
      });
      for (const ch of car.model.children) if (ch !== car.under && !car.flames.includes(ch)) ch.visible = false;
      car.wheels = [];
      car.model.add(holder);
      if (def.wheels) this.splitWheels(car, holder, def.wheels);
    }, undefined, () => console.warn('Car model not loaded, keeping the built-in car:', def.url));
  }

  // A generated model is one solid piece. Cut its four wheels out into their own meshes so they can spin and steer.
  splitWheels(car, holder, W) {
    car.model.updateWorldMatrix(true, true);
    const inv = car.model.matrixWorld.clone().invert();
    const meshes = []; holder.traverse((m) => { if (m.isMesh) meshes.push(m); });
    const spots = []; for (const z of W.z) for (const sx of [-1, 1]) spots.push({ sx, z, y: W.r, tris: [] });
    const dark = new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.9 });
    for (const mesh of meshes) {
      const geo = mesh.geometry.toNonIndexed();
      geo.applyMatrix4(inv.clone().multiply(mesh.matrixWorld));
      const p = geo.attributes.position, n = p.count / 3, keep = [];
      spots.forEach((s) => { s.tris = []; });
      const R = W.r + 0.05;
      for (let t = 0; t < n; t++) {
        let hit = null;
        for (const s of spots) {
          let all = true;
          for (let k = 0; k < 3 && all; k++) {
            const i = t * 3 + k;
            all = p.getX(i) * s.sx > W.x0 && Math.hypot(p.getY(i) - s.y, p.getZ(i) - s.z) < R;
          }
          if (all) { hit = s; break; }
        }
        (hit ? hit.tris : keep).push(t);
      }
      const take = (tris) => {
        const out = new THREE.BufferGeometry();
        for (const name of Object.keys(geo.attributes)) {
          const a = geo.attributes[name], sz = a.itemSize, arr = new a.array.constructor(tris.length * 3 * sz);
          tris.forEach((t, j) => arr.set(a.array.subarray(t * 3 * sz, (t + 1) * 3 * sz), j * 3 * sz));
          out.setAttribute(name, new THREE.BufferAttribute(arr, sz, a.normalized));
        }
        return out;
      };
      const body = new THREE.Mesh(take(keep), mesh.material); body.castShadow = true;
      car.model.add(body);
      for (const s of spots) {
        if (s.tris.length < 20) continue;
        const wg = take(s.tris); wg.computeBoundingBox();
        const b = wg.boundingBox, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2, cx = s.sx * (W.x0 + 0.02);
        const rad = Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / 2;
        wg.translate(-cx, -cy, -cz);
        const w = new THREE.Group(); w.position.set(cx, cy, cz); w.rotation.order = 'YXZ'; w.userData.r = rad;
        const wm = new THREE.Mesh(wg, mesh.material); wm.castShadow = true;
        // dark disc closing the cut face of the wheel, and a fixed dark plug filling the arch behind it
        const back = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.97, 20), dark); back.rotation.y = -s.sx * Math.PI / 2; back.position.x = s.sx * 0.03;
        w.add(wm, back); car.model.add(w); car.wheels.push(w);
        const plug = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.02, rad * 1.02, 0.5, 20), dark);
        plug.rotation.z = Math.PI / 2; plug.position.set(s.sx * (W.x0 - 0.27), cy, cz); car.model.add(plug);
      }
      mesh.visible = false;
    }
  }

  buildPost() {
    try {
      const r = this.renderer;
      if (!r.capabilities.isWebGL2) throw new Error('needs WebGL2');
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      const c = this.composer = new EffectComposer(r, rt);
      c.addPass(new RenderPass(this.scene, this.cam));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.38, 0.45, 0.98);
      c.addPass(this.bloom);
      this.grade = new ShaderPass(GRADE); c.addPass(this.grade);
      c.addPass(new OutputPass());
    } catch (e) { console.warn('Post effects off:', e.message); this.composer = null; }
  }

  // 'auto' holds 60 fps by trimming sharpness only when needed; 'ultra' always draws every screen pixel.
  setQuality(q) {
    this.quality = q; this.ratio = this.maxRatio; this.frames = 0; this.acc = 0; this.good = 0;
    if (this.bloom) this.bloom.enabled = true;
    this.renderer.shadowMap.enabled = true; this.sun.castShadow = true;
    this.resize();
  }

  wallHit(x, y, z) { this.hit.set(x, y, z, 0); }

  // Expanding ring of light, used for the goal blast.
  shockwave(x, y, z, color) {
    this.cheer = 4;
    this.wave.position.set(x, Math.max(y, 0.3), z); this.wave.rotation.x = -Math.PI / 2;
    this.wave.material.color.set(color); this.waveT = 0; this.wave.visible = true;
  }

  // Where the replay camera stands: beside the goal that was scored in.
  setReplayCam(goalSign, side) { this.replayCam.set(side * 23, 8.5, goalSign * 27); this.camPos.copy(this.replayCam); }

  stats() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return Math.round(this.fps) + ' FPS  ' + s.x + 'x' + s.y;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h); }
    this.cam.aspect = w / h;
    // Keep a sensible sideways view even when the window is tall.
    this.baseFov = w / h > 1.4 ? 66 : Math.min(100, 66 * (1.4 / (w / h)) * 0.85);
    this.cam.fov = this.baseFov; this.cam.updateProjectionMatrix();
    this.fx.mat.uniforms.uScale.value = (h * this.ratio) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
  }

  // Lower the sharpness a step if the phone cannot keep up; never below 1x.
  perf(dt) {
    this.frames++; this.acc += dt;
    if (this.frames < 60) return;
    const avg = this.acc / this.frames; this.frames = 0; this.acc = 0;
    this.fps = 1 / avg;
    if (this.quality !== 'auto') return;
    if (this.fps < 55) {
      this.good = 0;
      if (this.ratio > 1.01) { this.ratio = Math.max(1, this.ratio * 0.85); this.resize(); }
      else if (this.bloom && this.bloom.enabled) this.bloom.enabled = false;
      else if (this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = false; this.sun.castShadow = false; }
    } else if (this.fps > 58.5 && this.ratio < this.maxRatio && ++this.good >= 6) {
      // plenty of headroom for a while: try a sharper picture again
      this.good = 0; this.ratio = Math.min(this.maxRatio, this.ratio * 1.1); this.resize();
    }
  }

  burst(x, y, z, color, n, speed, life, size) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, e = Math.acos(Math.random() * 2 - 1), s = speed * (0.3 + Math.random() * 0.7);
      const k = Math.random() < 0.3 ? 1 : 0; // some white-hot sparks
      this.fx.emit(x, y, z, Math.sin(e) * Math.cos(a) * s, Math.abs(Math.cos(e)) * s, Math.sin(e) * Math.sin(a) * s,
        (life || 0.8) * (0.5 + Math.random() * 0.5), (size || 0.8) * (0.6 + Math.random() * 0.8),
        c.r + k, c.g + k, c.b + k, 14);
    }
  }

  sync(w, dt) {
    this.time += dt;
    this.moveHeads(dt);
    const b = w.ball;
    this.ball.visible = this.ballGlow.visible = this.ballMark.visible = !b.dead;
    if (!b.dead) {
      this.ball.position.set(b.x, b.y, b.z); this.ballGlow.position.copy(this.ball.position);
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0.05) { this._axis.set(b.vz / sp, 0, -b.vx / sp); this.ball.rotateOnWorldAxis(this._axis, (sp / A.BR) * dt); }
      this.ballMark.position.x = b.x; this.ballMark.position.z = b.z;
      const k = Math.max(0.35, 1 - (b.y - A.BR) / 16); this.ballMark.scale.setScalar(k);
      this.ballMark.material.opacity = b.y > A.BR + 0.3 ? 0.75 : 0;
      const bs = Math.hypot(b.vx, b.vy, b.vz);
      if (bs > 30 && Math.random() < 0.6) this.fx.emit(b.x, b.y, b.z, 0, 0, 0, 0.3, 1.6, 0.5, 0.4, 0.22, 0);
    }
    w.cars.forEach((c, i) => {
      const m = this.cars[i];
      m.group.position.set(c.x, c.y, c.z);
      // Orientation straight from the car's forward and up directions, so it sits right on ramps and walls.
      let fx = c.fx, fy = c.fy, fz = c.fz, ux = c.ux, uy = c.uy, uz = c.uz;
      let l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      const kk = ux * fx + uy * fy + uz * fz; ux -= fx * kk; uy -= fy * kk; uz -= fz * kk;
      l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
      const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;      // right
      this._m4.set(-rx, ux, fx, 0, -ry, uy, fy, 0, -rz, uz, fz, 0, 0, 0, 0, 1);
      m.group.quaternion.setFromRotationMatrix(this._m4);
      const sp = Math.hypot(c.vx, c.vy, c.vz);
      const vf = c.vx * fx + c.vy * fy + c.vz * fz;
      const fp = c.flip > 0 ? (1 - c.flip / 0.45) * Math.PI * 2 : 0;
      m.roll += (c.steerVis * Math.min(1, sp / 20) * 0.12 - m.roll) * Math.min(1, dt * 8);
      m.tilt.rotation.set(fp * (c.flipY === undefined ? 1 : c.flipY) + (c.onGround && c.boosting ? -0.05 : 0), 0, m.roll - fp * (c.flipX || 0));
      for (let k = 0; k < m.wheels.length; k++) {
        m.wheels[k].rotation.x += (vf / (m.wheels[k].userData.r || 0.44)) * dt;
        if (k < 2) m.wheels[k].rotation.y = -c.steerVis * 0.4;
      }
      m.under.material.opacity = c.onGround ? 0.45 : 0.15;
      const side = Math.abs(c.vx * rx + c.vy * ry + c.vz * rz);
      if (c.onGround && (c.slide || 0) > 0.3 && side > 5) {
        for (const sx of [-0.95, 0.95]) {
          const px = c.x - fx * 1.2 + rx * sx - ux * 0.55, pz = c.z - fz * 1.2 + rz * sx - uz * 0.55, gcol = 0.16 + Math.random() * 0.1;
          this.fx.emit(px, c.y - fy * 1.2 + ry * sx - uy * 0.55, pz, c.vx * 0.15 + (Math.random() - 0.5) * 2, 1 + Math.random() * 2, c.vz * 0.15 + (Math.random() - 0.5) * 2,
            0.55, 2.0, gcol, gcol, gcol * 1.15, -3);
        }
      }
      for (const f of m.flames) {
        f.visible = c.boosting;
        if (c.boosting) f.scale.set(1 + Math.random() * 0.3, 1 + Math.random() * 0.3, 0.8 + Math.random() * 0.6);
      }
      if (c.boosting) {
        const col = i === 0 ? [0.3, 1, 0.9] : [1, 0.35, 0.6];
        for (const sx of [-0.5, 0.5]) {
          const px = c.x - fx * 2.4 + rx * sx, pz = c.z - fz * 2.4 + rz * sx;
          this.fx.emit(px, c.y - fy * 2.4 + ry * sx - uy * 0.1, pz, c.vx * 0.3 - fx * 6 + (Math.random() - 0.5) * 3, c.vy * 0.3 - fy * 6 + Math.random() * 2, c.vz * 0.3 - fz * 6 + (Math.random() - 0.5) * 3,
            0.3, 0.8, col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 0);
        }
      }
    });
    w.pads.forEach((p, i) => {
      const v = this.pads[i], on = p.t <= 0;
      v.disc.material.opacity = on ? 0.55 + 0.3 * Math.sin(this.time * 4 + i) : 0.08;
      v.ring.material.opacity = on ? 0.9 : 0.15;
      if (v.orb) { v.orb.visible = on; v.orb.rotation.y += dt * 2; v.orb.position.y = 1.7 + Math.sin(this.time * 2 + i) * 0.25; }
    });
    this.fx.update(dt);
    if (this.waveT < 1.2) {
      this.waveT += dt; const k = this.waveT / 1.2;
      this.wave.scale.setScalar(2 + k * 46); this.wave.material.opacity = Math.max(0, 1 - k) * 0.9;
      if (k >= 1) this.wave.visible = false;
    }
    this.wallMat.uniforms.uTime.value = this.time; this.sky.material.uniforms.uTime.value = this.time;
    this.hit.w += dt;
    if (!b.dead) this.wallMat.uniforms.uBall.value.set(b.x, b.y, b.z); else this.wallMat.uniforms.uBall.value.set(0, -200, 0);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  camera(car, ball, mode, dt) {
    const cam = this.cam;
    let px, py, pz, lx, ly, lz, fovT = this.baseFov;
    if (mode === 'orbit') {
      const a = this.time * 0.12;
      px = Math.sin(a) * 62; pz = Math.cos(a) * 82; py = 30;
      lx = ball.dead ? 0 : ball.x * 0.4; ly = 2; lz = ball.dead ? 0 : ball.z * 0.4;
    } else if (mode === 'replay') {
      px = this.replayCam.x; py = this.replayCam.y; pz = this.replayCam.z;
      if (ball.dead) { lx = this.camLook.x; ly = this.camLook.y; lz = this.camLook.z; }
      else { lx = ball.x; ly = ball.y; lz = ball.z; }
      const dd = Math.hypot(lx - px, ly - py, lz - pz);
      fovT = Math.max(24, Math.min(58, 1500 / (dd * dd) + 26));   // zoom in on far action
    } else {
      const ballMode = mode === 'ball' && !ball.dead;
      // The camera sits behind the car along a smoothed direction. In car cam that is where the nose points
      // (tilting with ramps and walls); in ball cam it is the line from the car to the ball, kept level.
      const d = this._v;
      if (ballMode) { d.set(ball.x - car.x, 0, ball.z - car.z); if (d.lengthSq() < 0.01) d.set(0, 0, 1); d.normalize(); this._axis.set(0, 1, 0); }
      else {
        d.set(car.fx, car.fy * 0.75, car.fz).normalize();
        // "Up" for the camera leans part-way with the car, so a wall looks like a wall but you keep your bearings.
        this._axis.set(car.ux * 0.6, car.uy * 0.6 + 0.4, car.uz * 0.6).normalize();
      }
      const kd = 1 - Math.exp(-(ballMode ? 5 : 6.5) * dt);
      this.camDir.lerp(d, kd).normalize(); this.camUp.lerp(this._axis, 1 - Math.exp(-5 * dt)).normalize();
      const cd = this.camDir, cu = this.camUp;
      px = car.x - cd.x * 9.5 + cu.x * 3.9; py = car.y - cd.y * 9.5 + cu.y * 3.9; pz = car.z - cd.z * 9.5 + cu.z * 3.9;
      if (ballMode) {
        lx = car.x * 0.5 + ball.x * 0.5; lz = car.z * 0.5 + ball.z * 0.5; ly = car.y * 0.5 + ball.y * 0.5 + 1.2;
      } else { lx = car.x + cd.x * 9 + cu.x * 1.4; ly = car.y + cd.y * 9 + cu.y * 1.4; lz = car.z + cd.z * 9 + cu.z * 1.4; }
      // Keep the camera inside the arena; when a wall squeezes it towards the car, lift it up and over instead.
      const wx = px, wz = pz, lim = Math.abs(car.x) < A.GW / 2 ? HL + A.GD - 0.8 : HL - 0.8;
      px = Math.max(-HW + 0.8, Math.min(HW - 0.8, px));
      pz = Math.max(-lim, Math.min(lim, pz));
      py += Math.hypot(wx - px, wz - pz) * 0.55;
      py = Math.max(1.2, Math.min(A.H + 6, py));
      fovT = this.baseFov + Math.min(14, Math.max(0, Math.hypot(car.vx, car.vz) - 26) * 0.9);
    }
    const k = mode === 'orbit' ? 1 - Math.exp(-2 * dt) : mode === 'replay' ? 1 - Math.exp(-7 * dt) : 1 - Math.exp(-14 * dt);
    this.camPos.x += (px - this.camPos.x) * k; this.camPos.y += (py - this.camPos.y) * k; this.camPos.z += (pz - this.camPos.z) * k;
    this.camLook.x += (lx - this.camLook.x) * k; this.camLook.y += (ly - this.camLook.y) * k; this.camLook.z += (lz - this.camLook.z) * k;
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * this.shake; cam.position.y += (Math.random() - 0.5) * this.shake;
    }
    if (Math.abs(cam.fov - fovT) > 0.05) { cam.fov += (fovT - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix(); }
    if (mode === 'car' || mode === 'ball') cam.up.copy(this.camUp); else cam.up.set(0, 1, 0);
    cam.lookAt(this.camLook);
  }

  snapCamera(car) { this.camDir.set(car.fx, car.fy, car.fz); this.camUp.set(0, 1, 0); }

  // Screen position of a world point, for the off-screen ball arrow.
  project(x, y, z) {
    const v = this._v.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse);
    const behind = v.z > 0;
    v.applyMatrix4(this.cam.projectionMatrix);
    return { x: v.x, y: v.y, behind };
  }

  render() {
    if (this.composer) {
      this.grade.uniforms.uSpeed.value += (this.speedFx - this.grade.uniforms.uSpeed.value) * 0.12;
      this.grade.uniforms.uFlash.value = Math.max(0, this.shake - 0.6) * 2.0;
      this.composer.render();
    } else this.renderer.render(this.scene, this.cam);
  }
}
