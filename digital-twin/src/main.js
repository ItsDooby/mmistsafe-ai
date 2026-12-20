import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GROUPS, PARTS, MAIN_PATH, SAMPLE_PATH, ZONES, SEQ, FAULTS, WARNS, CONTAMINANTS, SAMPLE_TYPES, STR } from './data.js';
import { KINDS, KIND_ORDER, renderPdf, downloadBlob, stamp } from './report.js';

/* ───────────────────────── state & i18n ───────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const qs = new URLSearchParams(location.search);
const S = {
  mode: ['physical', 'flow', 'optical', 'dash'].includes(qs.get('mode')) ? qs.get('mode') : 'physical',
  lang: qs.get('lang') === 'ar' ? 'ar' : 'en',
  sel: null, hover: null, dim: null,
  explodeT: 0, explode: 0, labels: false, rotate: false, partsOpen: false,
  faults: {}, seq: null, seqPlay: false, seqTimer: 0,
  flow: 0, valve: 0, uvOn: false, level: 0.78, level2: 0.32, leak: 0,
  temp: 27.4, ph: 7.4, ec: 820, turb: 1.2, dp: 0.18, imp: 4.2,
  hist: { temp: [], ec: [] },
  closure: null, closureStart: null, wasCritical: false,
  sample: { type: 'mp', stage: -1, k: 0, res: null, id: null, lab: 'pending', seed: 7, n: 41 },
  risk: {}, off: { temp: 0, turb: 0, ph: 0 }, warns: new Set(),
  events: [], reports: [], repN: 0, unread: 0, autoDl: false,
};
try { S.autoDl = localStorage.getItem('mistsafe-autodl') === '1'; } catch { /* storage unavailable */ }
if (qs.has('embed')) document.documentElement.classList.add('embed');
const t = k => (STR[k] ? (STR[k][S.lang] ?? STR[k].en) : k);
const L = o => (o ? (o[S.lang] ?? o.en) : '');
const pname = id => PARTS[id][S.lang];
const critical = () => FAULTS.some(f => S.faults[f.k]);
const running = () => S.mode !== 'physical';
const fmt = (v, d = 1) => Number(v).toFixed(d);

/* ───────────────────────── renderer / scene ───────────────────────── */
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: qs.has('capture') });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.className = 'gl';
stage.prepend(renderer.domElement);

const labelR = new CSS2DRenderer();
labelR.domElement.className = 'labels';
stage.insertBefore(labelR.domElement, renderer.domElement.nextSibling);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(34, 1, 1, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 25;
controls.maxDistance = 420;
controls.maxPolarAngle = Math.PI * 0.495;
controls.autoRotateSpeed = 1.1;

scene.add(new THREE.HemisphereLight(0xffffff, 0xd9e2f0, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.7);
sun.position.set(70, 170, 110);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 10, far: 420 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xdbe8ff, 0.45);
fill.position.set(-120, 60, -60);
scene.add(fill);

const floor = new THREE.Mesh(new THREE.CircleGeometry(190, 64), new THREE.ShadowMaterial({ opacity: 0.1 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.02;
floor.receiveShadow = true;
floor.material.depthWrite = false;
floor.renderOrder = 2;
scene.add(floor);
const grid = new THREE.GridHelper(360, 36, 0xc8d3e5, 0xdde4ef);
grid.material.transparent = true;
grid.material.opacity = 0.55;
grid.position.y = -0.05;
grid.renderOrder = 1;
scene.add(grid);

const root = new THREE.Group();
scene.add(root);
const plumbing = new THREE.Group();
root.add(plumbing);

/* ───────────────────────── part helpers ───────────────────────── */
const PT = {};
const pickables = [];
function mkPart(id, home, ex, lab) {
  const g = new THREE.Group();
  g.position.set(...home);
  root.add(g);
  return (PT[id] = { id, g, home: new THREE.Vector3(...home), ex: new THREE.Vector3(...ex), lab: new THREE.Vector3(...lab), mats: [] });
}
function mat(p, color, o = {}) {
  const op = o.opacity ?? 1;
  const m = new THREE.MeshStandardMaterial({
    color, metalness: o.metal ?? 0.08, roughness: o.rough ?? 0.55,
    transparent: op < 1, opacity: op, depthWrite: op >= 0.6,
    emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1, side: o.side ?? THREE.FrontSide,
  });
  m.userData.base = { opacity: op, transparent: op < 1, depthWrite: op >= 0.6, emissive: m.emissive.clone(), ei: m.emissiveIntensity };
  m.userData.dyn = !!o.dyn;
  if (p) p.mats.push(m);
  return m;
}
function add(p, geo, m, x, y, z, rot, pick = true) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x - p.home.x, y - p.home.y, z - p.home.z);
  if (rot) mesh.rotation.set(...rot);
  mesh.castShadow = !m.transparent;
  mesh.receiveShadow = true;
  mesh.userData.part = p.id;
  p.g.add(mesh);
  if (pick) pickables.push(mesh);
  return mesh;
}
const box = (p, w, h, d, m, x, y, z, rot) => add(p, new THREE.BoxGeometry(w, h, d), m, x, y, z, rot);
const rbox = (p, w, h, d, r, m, x, y, z, rot) => add(p, new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z, rot);
function cyl(p, r, len, m, x, y, z, axis = 'y', o = {}) {
  const geo = new THREE.CylinderGeometry(o.rt ?? r, r, len, o.seg ?? 36, 1, !!o.open);
  const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : null;
  return add(p, geo, m, x, y, z, rot, o.pick ?? true);
}
const sph = (p, r, m, x, y, z) => add(p, new THREE.SphereGeometry(r, 20, 14), m, x, y, z);
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 8;
  return { tx, c };
}

/* shared colours */
const C = {
  white: 0xf5f7fb, panel: 0xe9eef6, navy: 0x101e3b, navy2: 0x20345a, blue: 0x2464ef, sky: 0x51b2ff,
  steel: 0xd3d9e2, alu: 0xbfc8d5, dark: 0x1c2333, brass: 0xc9a24d, red: 0xd8473a, green: 0x22b573, amber: 0xe0a11b,
  acrylic: 0xe8f1ff, water: 0x3f8cf2, gold: 0xd8b04a,
};

/* plumbing (transparent tubing) */
const pipeMat = new THREE.MeshStandardMaterial({ color: 0xa9c8f3, transparent: true, opacity: 0.34, roughness: 0.12, metalness: 0, depthWrite: false });
const tubeMat = new THREE.MeshStandardMaterial({ color: 0x9fe3dc, transparent: true, opacity: 0.4, roughness: 0.2, depthWrite: false });
const cableMat = new THREE.MeshStandardMaterial({ color: 0x2a3346, roughness: 0.7 });
const fittingMat = new THREE.MeshStandardMaterial({ color: 0xf1f4f9, roughness: 0.45 });
const UP = new THREE.Vector3(0, 1, 0);
function pipe(pts, r, m, fittings = true) {
  const V = pts.map(a => new THREE.Vector3(...a));
  for (let i = 0; i < V.length - 1; i++) {
    const a = V[i], b = V[i + 1], len = a.distanceTo(b);
    if (len < 1e-3) continue;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 20, 1, true), m);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    plumbing.add(mesh);
    if (i > 0 && fittings) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r * 1.28, 16, 12), fittingMat);
      s.position.copy(a); s.castShadow = true;
      plumbing.add(s);
    }
  }
}
function cable(a, b, lift = 6, ctrl) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const M = ctrl ? new THREE.Vector3(...ctrl) : A.clone().add(B).multiplyScalar(0.5).setY(Math.min(A.y, B.y) - lift);
  const curve = new THREE.QuadraticBezierCurve3(A, M, B);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.28, 8), cableMat);
  mesh.castShadow = true;
  plumbing.add(mesh);
}

/* polyline for particles */
class Poly {
  constructor(pts) {
    this.V = [];
    for (const a of pts) {
      const v = new THREE.Vector3(...a);
      if (!this.V.length || this.V[this.V.length - 1].distanceTo(v) > 1e-3) this.V.push(v);
    }
    this.cum = [0];
    for (let i = 1; i < this.V.length; i++) this.cum.push(this.cum[i - 1] + this.V[i].distanceTo(this.V[i - 1]));
    this.len = this.cum[this.cum.length - 1];
  }
  at(d, out) {
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < d) i++;
    const k = (d - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1);
    return out.copy(this.V[i - 1]).lerp(this.V[i], k);
  }
}
const _m4 = new THREE.Matrix4(), _v = new THREE.Vector3();
class Flow {
  constructor(pts, spacing, r, m) {
    this.P = new Poly(pts);
    this.n = Math.max(4, Math.floor(this.P.len / spacing));
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 10, 8), m, this.n);
    this.mesh.frustumCulled = false;
    this.off = Math.random() * 10;
    plumbing.add(this.mesh);
    this.update(0, 0);
  }
  update(dt, speed) {
    this.off = (this.off + dt * speed) % this.P.len;
    const step = this.P.len / this.n;
    for (let i = 0; i < this.n; i++) {
      const d = (i * step + this.off) % this.P.len;
      this.P.at(d, _v);
      this.mesh.setMatrixAt(i, _m4.makeTranslation(_v.x, _v.y, _v.z));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ───────────────────────── build the rig ───────────────────────── */
let tankWater, tankFloat, t2Water, puddle, uvWindow, uvLed, fsLed, sv1Lever, sv1Disc, wifiLed, almLed, pwrLed, p2Rotor, ledPanel, ringLight;
const probeCaps = [];
let hmi;

/* BASE + frame + analysis shelf */
{
  const p = mkPart('BASE', [0, 0, 0], [0, 0, 0], [-56, 6, 33]);
  const top = mat(p, C.white, { rough: 0.6 });
  const edge = mat(p, C.navy, { rough: 0.5 });
  const alu = mat(p, C.alu, { metal: 0.7, rough: 0.35 });
  const shelf = mat(p, 0xf7f9fc, { rough: 0.5 });
  const side = mat(p, 0xd9e2ee, { rough: 0.55 });
  rbox(p, 120, 3.2, 70, 0.6, top, 0, 2.4, 0);
  box(p, 121, 1.2, 71, edge, 0, 0.6, 0);
  box(p, 118, 0.25, 0.3, mat(p, C.blue, { emissive: C.blue, ei: 0.25 }), 0, 2.6, 35.05);
  const plate = canvasTex(1024, 96, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.font = '800 52px Manrope, Arial, sans-serif'; g.fillStyle = '#102653'; g.fillText('mist', 26, 66);
    const mw = g.measureText('mist').width; g.fillStyle = '#2563ff'; g.fillText('safe', 26 + mw, 66);
    const sw = g.measureText('safe').width; g.fillStyle = '#2563ff';
    g.beginPath(); g.roundRect(36 + mw + sw, 26, 58, 46, 23); g.fill();
    g.fillStyle = '#fff'; g.font = '700 26px Manrope, Arial'; g.fillText('AI', 49 + mw + sw, 58);
    g.fillStyle = '#53647e'; g.font = '600 30px Manrope, Arial'; g.fillText('Digital Twin · MIST-001', 120 + mw + sw, 60);
  });
  const pm = new THREE.MeshBasicMaterial({ map: plate.tx, toneMapped: false });
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(42, 3.9), pm);
  pl.position.set(-36 - p.home.x, 2.2, 35.36);
  p.g.add(pl);
  // frame / mast
  for (const x of [-56, 56]) box(p, 4, 104, 4, alu, x, 56, -31).castShadow = false;
  box(p, 116, 4, 4, alu, 0, 106, -31).castShadow = false;
  for (const x of [-56, 56]) box(p, 8, 1, 8, edge, x, 4.4, -31);
  for (const x of [-16, 16]) box(p, 1, 8.5, 1, alu, x, 100, -30.6).castShadow = false;
  // analysis shelf
  rbox(p, 30, 1.6, 26, 0.3, shelf, 44, 21.2, 14);
  box(p, 1.2, 17, 26, side, 29.6, 12, 14);
  box(p, 1.2, 17, 26, side, 58.4, 12, 14);
  box(p, 30, 17, 1, side, 44, 12, 1.4);
}

/* IN-01 */
{
  const p = mkPart('IN01', [-58, 34, -18], [-20, 10, 0], [-60, 40, -18]);
  const pv = mat(p, 0xe8edf4, { rough: 0.45 });
  const br = mat(p, C.brass, { metal: 0.85, rough: 0.3 });
  cyl(p, 1.15, 10, pv, -59.5, 34, -18, 'x');
  cyl(p, 1.6, 2, mat(p, C.navy2), -64, 34, -18, 'x');
  box(p, 3.2, 3.2, 3.2, br, -58, 34, -18);
  cyl(p, 0.4, 2, br, -58, 36.3, -18);
  box(p, 0.9, 0.6, 7, mat(p, C.red, { rough: 0.4 }), -58, 37.4, -15.2);
}

/* T1 feed tank */
{
  const p = mkPart('T1', [-42, 21.5, -18], [-14, 16, -12], [-42, 44, -18]);
  const shell = mat(p, 0xdce8f7, { opacity: 0.26, rough: 0.08, side: THREE.DoubleSide });
  const navy = mat(p, C.navy2, { rough: 0.45 });
  const wm = mat(p, C.water, { opacity: 0.5, rough: 0.1, emissive: 0x0b3a8a, ei: 0.25 });
  cyl(p, 12.5, 34, shell, -42, 22, -18, 'y', { seg: 56 });
  cyl(p, 12.9, 1.6, navy, -42, 4.8, -18, 'y', { seg: 56 });
  cyl(p, 12.9, 1.6, navy, -42, 39.6, -18, 'y', { seg: 56 });
  tankWater = cyl(p, 12.05, 1, wm, -42, 6, -18, 'y', { seg: 56 });
  // level sensor
  const st = mat(p, C.steel, { metal: 0.8, rough: 0.3 });
  cyl(p, 0.35, 32, st, -35, 23, -18);
  cyl(p, 1.2, 1.6, navy, -35, 41.2, -18);
  tankFloat = cyl(p, 1.3, 1.8, mat(p, C.amber, { rough: 0.4 }), -35, 20, -18);
  cyl(p, 1.1, 2.4, mat(p, 0xe8edf4), -42, 7, -5, 'z');
  cyl(p, 1.1, 2.4, mat(p, 0xe8edf4), -54.6, 34, -18, 'x');
  // graduation ticks
  const tick = mat(p, 0x7f93b3);
  for (let i = 0; i < 6; i++) box(p, 2.4, 0.18, 0.1, tick, -42, 9 + i * 5.5, -5.45);
}

/* P1 pump */
{
  const p = mkPart('P1', [-42, 10, 12], [-16, 6, 18], [-44, 19, 12]);
  const motor = mat(p, C.navy2, { metal: 0.4, rough: 0.4 });
  const blue = mat(p, C.blue, { metal: 0.3, rough: 0.35 });
  const grey = mat(p, 0x8592a8, { metal: 0.6, rough: 0.4 });
  box(p, 19, 1.2, 10, grey, -42.5, 4.6, 12);
  cyl(p, 4.4, 9, motor, -46.5, 10, 12, 'x');
  for (let i = 0; i < 6; i++) cyl(p, 4.6, 0.35, motor, -50 + i * 1.4, 10, 12, 'x');
  cyl(p, 3.6, 1, mat(p, 0x0c1529), -51.4, 10, 12, 'x');
  box(p, 4, 7, 7, grey, -40, 10, 12);
  cyl(p, 5, 4, blue, -36, 10, 12, 'x');
  cyl(p, 1.1, 2.2, mat(p, 0xe8edf4), -33, 12, 12, 'x');
  cyl(p, 1.1, 2.6, mat(p, 0xe8edf4), -36, 7, 7.6, 'z');
  box(p, 3, 2.4, 0.3, mat(p, 0xf5f7fb), -46.5, 10, 16.5);
}

/* FS1 flow sensor */
{
  const p = mkPart('FS1', [-30, 12, 12], [-4, 18, 22], [-30, 18, 12]);
  cyl(p, 1.8, 4.4, mat(p, 0x1d2433, { rough: 0.5 }), -30, 12, 12, 'x');
  box(p, 1.8, 1.6, 1.8, mat(p, 0x2b3448), -30, 14.3, 12);
  fsLed = sph(p, 0.45, mat(p, C.green, { emissive: C.green, ei: 1.2, dyn: true }), -30, 15.3, 12);
}

/* PT1 / PT2 gauges */
{
  const p = mkPart('PT', [-21, 22, 13], [0, 30, 22], [-21, 30, 15]);
  const face = mat(p, 0xffffff, { rough: 0.3 });
  const rim = mat(p, C.navy2, { metal: 0.5, rough: 0.35 });
  const br = mat(p, C.brass, { metal: 0.8, rough: 0.3 });
  const ndl = mat(p, C.red);
  for (const [x, y] of [[-28, 21], [-14, 21]]) {
    cyl(p, 0.55, 2.6, br, x, y, 13.4, 'z');
    cyl(p, 1.9, 1.1, rim, x, y, 15.2, 'z');
    cyl(p, 1.6, 0.2, face, x, y, 15.8, 'z');
    box(p, 0.18, 1.3, 0.1, ndl, x + 0.25, y + 0.3, 15.95, [0, 0, -0.6]);
  }
}

/* F1 filter */
{
  const p = mkPart('F1', [-22, 16.5, 12], [-6, 14, 26], [-22, 33, 12]);
  const housing = mat(p, 0xd8e6f8, { opacity: 0.42, rough: 0.1, side: THREE.DoubleSide });
  cyl(p, 4, 20.5, housing, -22, 15.6, 12);
  cyl(p, 2.7, 19, mat(p, 0xece2cc, { rough: 0.9 }), -22, 15.4, 12, 'y', { seg: 28 });
  cyl(p, 4.4, 1.3, mat(p, C.blue, { rough: 0.4 }), -22, 25.6, 12);
  rbox(p, 9.4, 3.4, 6.2, 0.5, mat(p, C.navy2, { rough: 0.4 }), -22, 27.8, 12);
  cyl(p, 4.1, 0.6, mat(p, C.navy2), -22, 5.6, 12);
  cyl(p, 0.8, 1, mat(p, C.red), -22, 30, 12);
}

/* S1 water-quality chamber */
{
  const p = mkPart('S1', [-4, 10, 12], [0, 16, 28], [-4, 27, 12]);
  const acr = mat(p, C.acrylic, { opacity: 0.26, rough: 0.05, side: THREE.DoubleSide });
  const wm = mat(p, C.water, { opacity: 0.3, rough: 0.1 });
  const navy = mat(p, C.navy2, { rough: 0.4 });
  box(p, 14, 8, 8, acr, -4, 10, 12);
  box(p, 13.4, 6, 7.4, wm, -4, 9.2, 12);
  box(p, 15, 1.2, 9, mat(p, 0x95a3b8, { metal: 0.5, rough: 0.4 }), -4, 5.4, 12);
  box(p, 1, 9, 9, navy, -11.4, 10, 12);
  box(p, 1, 9, 9, navy, 3.4, 10, 12);
  box(p, 14, 0.8, 8.4, navy, -4, 14.4, 12);
  const steel = mat(p, C.steel, { metal: 0.85, rough: 0.25 });
  const glass = mat(p, 0xeaf4ff, { opacity: 0.55, rough: 0.05 });
  const capMat = col => mat(p, col, { rough: 0.35, dyn: true });
  // DS18B20
  cyl(p, 0.35, 13, steel, -8.6, 13, 12);
  let c = capMat(0x1b2130); probeCaps.push(c); cyl(p, 0.75, 2, c, -8.6, 20.4, 12);
  // pH
  cyl(p, 0.6, 11, glass, -5.4, 12.5, 12);
  c = capMat(C.blue); probeCaps.push(c); cyl(p, 0.95, 4, c, -5.4, 20, 12);
  // EC/TDS
  cyl(p, 0.6, 11, mat(p, 0x23293a), -2.2, 12.5, 12);
  c = capMat(0x3c465c); probeCaps.push(c); cyl(p, 0.95, 3.4, c, -2.2, 19.7, 12);
  // turbidity
  c = capMat(0x111827); probeCaps.push(c); box(p, 2.4, 6, 2.4, c, 1, 17.2, 12);
  box(p, 1.4, 3, 1.4, mat(p, 0x111827), 1, 12.6, 12);
}

/* SP1 */
{
  const p = mkPart('SP1', [7, 12, 12], [4, 24, 26], [7, 22, 12]);
  const w = mat(p, 0xeef2f8, { rough: 0.4 });
  cyl(p, 1.45, 4, w, 7, 10, 12, 'x');
  cyl(p, 0.8, 3, w, 7, 12.4, 12);
  box(p, 2.6, 2.4, 2.6, mat(p, 0x1d2433), 7, 14.8, 12);
  cyl(p, 0.95, 1.6, mat(p, C.navy2), 7, 16.7, 12);
}

/* UV1 reactor */
{
  const p = mkPart('UV1', [12, 12, -9.5], [0, 26, 0], [12, 22, -9.5]);
  const ss = mat(p, C.steel, { metal: 0.9, rough: 0.22 });
  const navy = mat(p, C.navy2, { rough: 0.4 });
  cyl(p, 5, 33, ss, 12, 12, -9.5, 'z', { seg: 48 });
  cyl(p, 5.6, 1.6, navy, 12, 12, 7.2, 'z', { seg: 48 });
  cyl(p, 5.6, 1.6, navy, 12, 12, -26.2, 'z', { seg: 48 });
  cyl(p, 5.06, 4, mat(p, 0xf2c230, { rough: 0.4 }), 12, 12, -1.5, 'z', { seg: 48 });
  cyl(p, 1.1, 2.4, mat(p, 0xe8edf4), 12, 12, 8.9, 'z');
  cyl(p, 1.1, 2.4, mat(p, 0xe8edf4), 12, 12, -28, 'z');
  const sad = mat(p, 0x8f9bb0, { metal: 0.6, rough: 0.4 });
  box(p, 11, 3.6, 2.4, sad, 12, 5.8, 1);
  box(p, 11, 3.6, 2.4, sad, 12, 5.8, -20);
  uvWindow = box(p, 1.6, 0.4, 14, mat(p, 0x3a2a66, { emissive: 0x8a5cff, ei: 0, dyn: true }), 12, 16.95, -12);
  uvLed = sph(p, 0.55, mat(p, C.green, { emissive: C.green, ei: 1, dyn: true }), 12, 15.2, 8.1);
  rbox(p, 4, 3.4, 7, 0.4, mat(p, 0x1d2433), 18.8, 7.8, -9.5);
}

/* S2 flow & UV monitor */
{
  const p = mkPart('S2', [17, 12, -30], [4, 22, -14], [17, 19, -30]);
  cyl(p, 1.9, 5, mat(p, 0x1d2433), 17, 12, -30, 'x');
  box(p, 3.4, 2.6, 1.2, mat(p, 0x2b3448), 17, 15.2, -29.6);
  box(p, 2.6, 1.6, 0.1, mat(p, 0x123a7a, { emissive: 0x2a7fff, ei: 0.8 }), 17, 15.3, -28.95);
}

/* SP2 */
{
  const p = mkPart('SP2', [22, 12, -30], [8, 32, -14], [22, 19, -30]);
  const w = mat(p, 0xeef2f8, { rough: 0.4 });
  cyl(p, 1.35, 3, w, 22, 12, -30, 'x');
  cyl(p, 0.7, 2.6, w, 22, 14.2, -30);
  box(p, 1.8, 1.8, 1.8, mat(p, 0x1d2433), 22, 16.2, -30);
  box(p, 3.2, 0.5, 0.6, mat(p, C.amber), 23, 17.3, -30);
}

/* SV1 safety valve */
{
  const p = mkPart('SV1', [26.5, 12, -30], [14, 22, -14], [26.5, 23, -30]);
  const br = mat(p, C.brass, { metal: 0.85, rough: 0.28 });
  rbox(p, 6, 4.4, 4.4, 0.4, br, 26.5, 12, -30);
  cyl(p, 1.35, 1.6, br, 23.2, 12, -30, 'x');
  cyl(p, 1.35, 1.6, br, 29.8, 12, -30, 'x');
  cyl(p, 2.1, 4.2, mat(p, 0x151a26, { rough: 0.5 }), 26.5, 16.2, -30);
  cyl(p, 2.25, 0.5, mat(p, C.navy2), 26.5, 18.4, -30);
  sv1Disc = cyl(p, 1.6, 0.5, mat(p, C.red, { emissive: C.red, ei: 0.35, dyn: true }), 26.5, 18.9, -30);
  sv1Lever = box(p, 3.4, 0.45, 0.7, mat(p, 0xffffff), 26.5, 19.35, -30);
  box(p, 2.6, 1.4, 0.1, mat(p, 0xffffff), 26.5, 12, -27.75);
}

/* N1–N3 nozzles */
const nozzles = [];
{
  const p = mkPart('N', [0, 94, -30], [0, 14, -6], [0, 100, -28]);
  const w = mat(p, 0xeef2f8);
  const br = mat(p, C.brass, { metal: 0.85, rough: 0.3 });
  const clip = mat(p, C.navy2);
  for (const x of [-16, 16]) box(p, 2.4, 2.4, 2.8, clip, x, 96, -30);
  sph(p, 1.3, w, -26, 96, -30);
  for (const x of [-20, 0, 20]) {
    cyl(p, 1.4, 2.4, w, x, 96, -30, 'x');
    const drop = cyl(p, 0.55, 3, w, x, 94, -29.4);
    drop.rotation.x = 0.55;
    const nz = cyl(p, 0.55, 2.2, br, x, 92.3, -28.3, 'y', { rt: 1 });
    nz.rotation.x = 0.85;
    nozzles.push(new THREE.Vector3(x, 91.4, -27.5));
  }
}

/* P2 sample pump */
{
  const p = mkPart('P2', [25, 8, 22], [-2, 12, 22], [25, 15, 22]);
  rbox(p, 8, 7, 6, 0.6, mat(p, 0xf4f6fa, { rough: 0.45 }), 25, 7.5, 22);
  cyl(p, 3, 1.4, mat(p, 0xdfeaf8, { opacity: 0.5, rough: 0.05 }), 25, 8.2, 25.6, 'z');
  p2Rotor = new THREE.Group();
  p2Rotor.position.set(25 - p.home.x, 8.2 - p.home.y, 25.6 - p.home.z);
  const rm = mat(p, C.blue);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 14), rm);
    r.rotation.x = Math.PI / 2;
    r.position.set(Math.cos(a) * 1.8, Math.sin(a) * 1.8, 0);
    r.userData.part = 'P2';
    p2Rotor.add(r);
  }
  p.g.add(p2Rotor);
  box(p, 9, 0.8, 7, mat(p, 0x8f9bb0), 25, 4.4, 22);
}

/* analysis shelf parts */
{
  const p = mkPart('ZC1', [36, 23.5, 20], [-6, 16, 16], [36, 28, 20]);
  box(p, 7, 0.6, 5, mat(p, C.navy2), 36, 22.3, 20);
  box(p, 6, 2.4, 4, mat(p, C.acrylic, { opacity: 0.35, rough: 0.05 }), 36, 23.8, 20);
  const au = mat(p, C.gold, { metal: 0.9, rough: 0.25 });
  box(p, 0.35, 2.1, 3.2, au, 34.6, 23.8, 20);
  box(p, 0.35, 2.1, 3.2, au, 37.4, 23.8, 20);
  cyl(p, 0.3, 2, mat(p, C.red), 34.6, 26, 20);
  cyl(p, 0.3, 2, mat(p, 0x1b2130), 37.4, 26, 20);
}
{
  const p = mkPart('LED', [46, 24.5, 16], [0, 12, 12], [40, 25, 20]);
  rbox(p, 8, 5, 8, 0.4, mat(p, C.navy2, { rough: 0.4 }), 46, 24.5, 16);
  ledPanel = box(p, 6.4, 0.1, 6.4, mat(p, 0xffffff, { emissive: 0xffffff, ei: 0.35, dyn: true }), 46, 27.03, 16);
}
{
  const p = mkPart('SC1', [46, 28.5, 16], [0, 26, 10], [46, 31.5, 19]);
  box(p, 8, 2.6, 5, mat(p, 0xf0f6ff, { opacity: 0.38, rough: 0.04, side: THREE.DoubleSide }), 46, 28.4, 16);
  box(p, 7.2, 1.1, 4.2, mat(p, 0x86b4e6, { opacity: 0.4 }), 46, 28.3, 16);
  cyl(p, 0.5, 1, mat(p, 0xeef2f8), 41.6, 28.4, 16, 'x');
  cyl(p, 0.5, 1, mat(p, 0xeef2f8), 50.4, 28.4, 16, 'x');
}
{
  const p = mkPart('MIC', [52, 38, 16], [10, 34, 0], [56, 57, 16]);
  const blk = mat(p, 0x1b2130, { rough: 0.45 });
  const st = mat(p, C.steel, { metal: 0.85, rough: 0.3 });
  const navy = mat(p, C.navy2);
  rbox(p, 6.4, 1.2, 8, 0.3, navy, 55.6, 22.6, 16);
  cyl(p, 1.1, 30, st, 56, 38, 16);
  rbox(p, 3.8, 6, 3.8, 0.4, navy, 56, 45, 16);
  cyl(p, 1.6, 1, blk, 56, 45, 18.2, 'z');
  rbox(p, 12, 2.4, 3.2, 0.4, mat(p, 0xf4f6fa), 50.6, 49.6, 16);
  cyl(p, 1.9, 13, blk, 46, 43.5, 16);
  cyl(p, 1.1, 2.6, st, 46, 35.8, 16);
  ringLight = add(p, new THREE.TorusGeometry(1.7, 0.35, 10, 28), mat(p, 0xffffff, { emissive: 0xffffff, ei: 0.4, dyn: true }), 46, 34.6, 16, [Math.PI / 2, 0, 0]);
  cyl(p, 2.2, 3.2, blk, 46, 52.4, 16);
}
{
  const p = mkPart('T2', [44, 11.5, 14], [18, 0, 24], [44, 21, 24]);
  cyl(p, 6.5, 14, mat(p, 0xdce8f7, { opacity: 0.3, rough: 0.08, side: THREE.DoubleSide }), 44, 11, 14);
  cyl(p, 6.7, 1.2, mat(p, C.navy2), 44, 18.6, 14);
  t2Water = cyl(p, 6.2, 1, mat(p, 0x8fb0c8, { opacity: 0.55, rough: 0.2 }), 44, 6, 14);
  cyl(p, 6.7, 1, mat(p, C.navy2), 44, 4.5, 14);
}

/* ESP32 electronics */
{
  const p = mkPart('CTRL', [44, 9, -18], [16, 14, -10], [44, 19, -18]);
  rbox(p, 20, 8, 15, 0.6, mat(p, 0xe6ebf2, { rough: 0.5 }), 44, 8, -18);
  box(p, 20, 2, 15, mat(p, 0xc9d6ea, { opacity: 0.3, rough: 0.05 }), 44, 13, -18);
  box(p, 5.6, 0.3, 2.8, mat(p, 0x1a2233), 39, 12.2, -18);
  box(p, 1.8, 0.4, 1.6, mat(p, C.steel, { metal: 0.8 }), 39.6, 12.5, -18);
  box(p, 6.6, 0.3, 4.4, mat(p, 0x1f5fd6), 46.5, 12.2, -16.5);
  const rl = mat(p, 0x2a6ff0, { rough: 0.35 });
  box(p, 1.5, 1.6, 1.9, rl, 45.2, 13.1, -16.5);
  box(p, 1.5, 1.6, 1.9, rl, 47.8, 13.1, -16.5);
  box(p, 4, 0.3, 3, mat(p, 0x2b6b3a), 46.5, 12.2, -21.5);
  const g = mat(p, 0x2b3448);
  for (const x of [38, 42, 46, 50]) cyl(p, 0.7, 1.2, g, x, 7, -10.2, 'z');
  pwrLed = sph(p, 0.45, mat(p, C.green, { emissive: C.green, ei: 1, dyn: true }), 51, 10.5, -10.4);
  wifiLed = sph(p, 0.45, mat(p, C.sky, { emissive: C.sky, ei: 1, dyn: true }), 52.4, 10.5, -10.4);
  almLed = sph(p, 0.45, mat(p, 0x5a1d18, { emissive: C.red, ei: 0, dyn: true }), 53.8, 10.5, -10.4);
  const ant = cyl(p, 0.35, 7, mat(p, 0x1b2130), 53, 16.8, -24);
  ant.rotation.z = -0.25;
}

/* HMI display */
{
  const p = mkPart('HMI', [45, 78, -27], [16, 10, 10], [45, 88, -27]);
  const alu = mat(p, C.alu, { metal: 0.7, rough: 0.35 });
  box(p, 4.4, 2.4, 2.4, alu, 55.5, 78, -29.6);
  rbox(p, 25, 16, 1.6, 0.6, mat(p, C.navy, { rough: 0.4 }), 45, 78, -27.6);
  hmi = canvasTex(640, 400, () => {});
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(23.4, 14.4), new THREE.MeshBasicMaterial({ map: hmi.tx, toneMapped: false }));
  scr.position.set(0, 0, -26.75 - p.home.z);
  scr.userData.part = 'HMI';
  p.g.add(scr);
  pickables.push(scr);
  p.g.rotation.x = -0.1;
}

/* LK1 leak sensor + puddle */
{
  const p = mkPart('LK1', [0, 4.3, 26], [0, 3, 16], [0, 8, 27]);
  box(p, 5, 0.4, 3, mat(p, 0xf4f6fa), 0, 4.2, 26);
  const au = mat(p, C.gold, { metal: 0.9, rough: 0.25 });
  for (const z of [25.4, 26, 26.6]) box(p, 4.2, 0.08, 0.22, au, 0, 4.45, z);
  box(p, 1.6, 0.8, 1.2, mat(p, 0x1d2433), 2.9, 4.4, 26);
  puddle = new THREE.Mesh(new THREE.CircleGeometry(11, 40), new THREE.MeshStandardMaterial({ color: 0x5c9cf5, transparent: true, opacity: 0.45, roughness: 0.05, depthWrite: false }));
  puddle.rotation.x = -Math.PI / 2;
  puddle.position.set(0, 4.03 - p.home.y, 1);
  puddle.scale.setScalar(0.001);
  puddle.visible = false;
  p.g.add(puddle);
}

/* plumbing: main line */
const A_PTS = [
  [-42, 7, -5.5], [-42, 7, 2], [-36, 7, 2], [-36, 7, 7],
  [-36, 12, 12], [-32, 12, 12],
  [-28, 12, 12], [-28, 27.5, 12], [-26.5, 27.5, 12],
  [-22, 27.5, 12], [-17.5, 27.5, 12],
  [-14, 27.5, 12], [-14, 10, 12], [-11.5, 10, 12],
  [3.5, 10, 12],
  [12, 10, 12], [12, 12, 12], [12, 12, 9.6],
  [12, 12, -28.8], [12, 12, -30], [29, 12, -30],
];
const B_PTS = [[29, 12, -30], [31, 12, -30], [31, 96, -30], [-26, 96, -30]];
pipe([[-42, 7, -5.5], [-42, 7, 2], [-36, 7, 2], [-36, 7, 7]], 1.05, pipeMat);
pipe([[-32, 12, 12], [-28, 12, 12], [-28, 27.5, 12], [-26.5, 27.5, 12]], 1.05, pipeMat);
pipe([[-17.5, 27.5, 12], [-14, 27.5, 12], [-14, 10, 12], [-11.5, 10, 12]], 1.05, pipeMat);
pipe([[3.5, 10, 12], [12, 10, 12], [12, 12, 12], [12, 12, 9.6]], 1.05, pipeMat);
pipe([[12, 12, -28.8], [12, 12, -30], [31, 12, -30], [31, 96, -30], [-26, 96, -30]], 1.05, pipeMat);
pipe([[-66, 34, -18], [-80, 34, -18]], 0.9, pipeMat, false);
/* sample line */
const S_PTS = [
  [7, 17.5, 12], [7, 17.5, 22], [20, 17.5, 22], [20, 8, 22], [21, 8, 22],
  [29, 8, 22], [32, 8, 22], [32, 23.5, 22], [32, 23.5, 20], [33, 23.5, 20],
  [39, 23.5, 20], [41, 23.5, 20], [41, 28.4, 20], [41, 28.4, 16], [42, 28.4, 16],
  [50, 28.4, 16], [51.5, 28.4, 16], [51.5, 28.4, 29], [44, 28.4, 29], [44, 19.7, 29], [44, 19.7, 17], [44, 18.8, 17],
];
pipe(S_PTS.slice(0, 5), 0.42, tubeMat, false);
pipe(S_PTS.slice(5, 10), 0.42, tubeMat, false);
pipe(S_PTS.slice(10, 15), 0.42, tubeMat, false);
pipe(S_PTS.slice(15), 0.42, tubeMat, false);
/* signal / power cables from ESP32 */
cable([36, 9, -12], [-4, 21.5, 12], 5, [10, 4.5, 2]);
cable([36, 8, -12], [-46, 14.6, 12], 5, [-6, 4.5, 0]);
cable([36, 7, -12], [-30, 15.5, 12], 5, [-4, 4.5, 4]);
cable([42, 12, -25.4], [26.5, 18.5, -30], 0, [34, 22, -30]);
cable([36, 6, -14], [18.8, 7.5, -9.5], 0, [27, 4.6, -13]);
cable([54, 12, -21], [55.5, 70.5, -29], 0, [56, 26, -29]);
cable([42, 6, -10.4], [25, 10, 19], 0, [30, 4.6, 6]);
cable([46, 6, -10.4], [46, 54, 16], 0, [58.5, 30, 2]);
cable([40, 6, -10.4], [36, 24.5, 20], 0, [33, 5, 6]);
cable([36, 5, -16], [2.9, 4.6, 26], 0, [14, 4.4, 10]);

/* tall / overhead items: no floor shadows (they read as floating artefacts) */
root.traverse(o => { if (o.isMesh && (o.userData.part === 'N' || o.userData.part === 'HMI' || (o.parent === plumbing && o.position.y > 30))) o.castShadow = false; });
for (const id of ['N', 'HMI']) PT[id].g.traverse(o => { if (o.isMesh) o.castShadow = false; });

/* flows */
const flowMat = new THREE.MeshStandardMaterial({ color: 0x2f7ff0, emissive: 0x1a56d6, emissiveIntensity: 0.55, roughness: 0.3 });
const sampMat = new THREE.MeshStandardMaterial({ color: 0x14a8a0, emissive: 0x0c8079, emissiveIntensity: 0.6, roughness: 0.3 });
const flowA = new Flow(A_PTS, 2.6, 0.62, flowMat);
const flowB = new Flow(B_PTS, 2.6, 0.62, flowMat);
const flowS = new Flow(S_PTS, 2.2, 0.36, sampMat);

/* mist */
const mistTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(225,238,255,.55)'); gr.addColorStop(1, 'rgba(225,238,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
}).tx;
const MIST_N = 90;
const mistMat = new THREE.PointsMaterial({ size: 3.2, map: mistTex, transparent: true, opacity: 0, depthWrite: false, color: 0xd9eaff, sizeAttenuation: true });
const mist = [];
for (const o of nozzles) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MIST_N * 3), 3));
  const pts = new THREE.Points(geo, mistMat);
  pts.frustumCulled = false;
  const seeds = Array.from({ length: MIST_N }, () => ({ a: Math.random(), sx: Math.random() * 2 - 1, sz: Math.random() * 2 - 1, v: 0.6 + Math.random() * 0.6 }));
  plumbing.add(pts);
  mist.push({ o, pts, seeds });
}
const MIST_DIR = new THREE.Vector3(0, -0.72, 0.69).normalize();
function updateMist(dt, level) {
  mistMat.opacity += (level * 0.75 - mistMat.opacity) * Math.min(1, dt * 3);
  if (mistMat.opacity < 0.01) return;
  for (const m of mist) {
    const arr = m.pts.geometry.attributes.position.array;
    m.seeds.forEach((s, i) => {
      s.a = (s.a + dt * 0.55 * s.v) % 1;
      const d = s.a * 30, spread = s.a * 9;
      arr[i * 3] = m.o.x + s.sx * spread;
      arr[i * 3 + 1] = m.o.y + MIST_DIR.y * d - s.a * s.a * 8;
      arr[i * 3 + 2] = m.o.z + MIST_DIR.z * d + s.sz * spread * 0.6;
    });
    m.pts.geometry.attributes.position.needsUpdate = true;
  }
}

/* labels */
for (const id in PT) {
  const p = PT[id];
  const el = document.createElement('div');
  el.className = 'lbl';
  el.dataset.id = id;
  el.innerHTML = `<b>${PARTS[id].code}</b><span></span>`;
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('click', e => { e.stopPropagation(); select(id, true); });
  const o = new CSS2DObject(el);
  o.position.copy(p.lab).sub(p.home);
  p.g.add(o);
  p.labelEl = el;
}

/* ───────────────────────── HMI screen ───────────────────────── */
function drawHMI() {
  const g = hmi.c.getContext('2d'), w = 640, h = 400;
  g.direction = 'ltr';
  const crit = critical() && running();
  g.fillStyle = '#0d1a33'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff'; g.font = '800 30px Manrope, Arial'; g.fillText('mist', 26, 48);
  g.fillStyle = '#4d8bff'; g.fillText('safe', 26 + g.measureText('mist').width, 48);
  g.fillStyle = '#9fb3d4'; g.font = '600 18px Manrope, Arial'; g.fillText('MIST-001 · ESP32 safety controller', 190, 46);
  const pill = (x, label, val, ok) => {
    g.fillStyle = ok ? '#123a2b' : '#4a1712'; g.beginPath(); g.roundRect(x, 74, 188, 70, 12); g.fill();
    g.fillStyle = '#9fb3d4'; g.font = '600 16px Manrope, Arial'; g.fillText(label, x + 14, 100);
    g.fillStyle = ok ? '#4ee29b' : '#ff7b6b'; g.font = '800 26px Manrope, Arial'; g.fillText(val, x + 14, 132);
  };
  const pumpOn = S.flow > 0.2;
  pill(22, 'P1 PUMP', pumpOn ? 'ON' : 'OFF', pumpOn);
  pill(226, 'UV-C', S.faults.uv ? 'FAULT' : S.uvOn ? 'READY' : 'OFF', S.uvOn && !S.faults.uv);
  pill(430, 'SV1 VALVE', S.valve > 0.5 ? 'OPEN' : 'CLOSED', S.valve > 0.5);
  const rd = [['TEMP', S.faults.sensor ? 'ERR' : fmt(S.temp) + ' °C'], ['pH', S.faults.sensor ? 'ERR' : fmt(S.ph, 2)], ['EC', S.faults.sensor ? 'ERR' : Math.round(S.ec) + ' µS/cm'], ['FLOW', fmt(S.flow, 2) + ' L/min']];
  rd.forEach(([k, v], i) => {
    const x = 22 + (i % 2) * 306, y = 172 + Math.floor(i / 2) * 76;
    g.fillStyle = '#16264a'; g.beginPath(); g.roundRect(x, y, 290, 64, 10); g.fill();
    g.fillStyle = '#9fb3d4'; g.font = '600 15px Manrope, Arial'; g.fillText(k, x + 14, y + 24);
    g.fillStyle = '#ffffff'; g.font = '700 24px Manrope, Arial'; g.fillText(v, x + 14, y + 52);
  });
  const warn = !crit && running() && S.warns.size;
  g.fillStyle = crit ? '#c4382b' : warn ? '#b7791f' : running() ? '#1d58d6' : '#2a3a5c';
  g.beginPath(); g.roundRect(22, 334, 596, 48, 10); g.fill();
  g.fillStyle = '#fff'; g.font = '800 20px Manrope, Arial';
  const msg = crit ? 'CRITICAL · ' + FAULTS.filter(f => S.faults[f.k]).map(f => f.en.toUpperCase()).join(' · ') : warn ? 'WARNING · ' + WARNS.filter(w => S.warns.has(w.k)).map(w => w.en.toUpperCase()).join(' · ') : running() ? 'NORMAL OPERATION' : 'STANDBY';
  g.fillText(msg.slice(0, 52), 40, 365);
  hmi.tx.needsUpdate = true;
}

/* ───────────────────────── camera ───────────────────────── */
const DEF = { t: new THREE.Vector3(2, 36, 0), d: new THREE.Vector3(0.52, 0.5, 0.86).normalize(), dist: 215 };
const OPT = { t: new THREE.Vector3(40, 30, 14), d: new THREE.Vector3(0.18, 0.5, 0.85).normalize(), dist: 78 };
let tween = null;
function flyTo(target, dist, dir, dur = 1.1) {
  const d = (dir ? dir.clone() : camera.position.clone().sub(controls.target)).normalize();
  tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: target.clone().add(d.multiplyScalar(dist)), t1: target.clone(), k: 0, dur };
}
function fitDist(size) {
  const aspect = camera.aspect || 1.5;
  const f = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return Math.max(36, (size * 0.62) / (f * Math.min(1, aspect)) + 10);
}
function focusParts(ids, dir, min = 0) {
  const b = new THREE.Box3();
  ids.forEach(id => b.expandByObject(PT[id].g));
  const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
  flyTo(c, Math.max(min, fitDist(s)), dir);
}
function resetView(dur = 1.1) {
  if (S.mode === 'optical') flyTo(OPT.t, fitDist(66), OPT.d, dur);
  else flyTo(DEF.t, fitDist(150), DEF.d, dur);
}
controls.addEventListener('start', () => { tween = null; });

/* ───────────────────────── selection / picking ───────────────────────── */
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
function pickAt(x, y) {
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(pickables, false);
  for (const h of hits) {
    const m = h.object.material;
    if (m.opacity < 0.1) continue;
    return h.object.userData.part;
  }
  return null;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 6) return;
  const id = pickAt(e.clientX, e.clientY);
  if (id) select(id, true); else select(null);
});
let hoverQ = null;
renderer.domElement.addEventListener('pointermove', e => { hoverQ = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerleave', () => { hoverQ = null; S.hover = null; renderer.domElement.style.cursor = ''; });

function select(id, fly) {
  S.sel = id;
  renderCard();
  syncLabels();
  $$('.plist button').forEach(b => b.classList.toggle('active', b.dataset.id === id));
  if (id && fly) focusParts([id]);
}

/* ───────────────────────── look (highlight / dim / faults) ───────────────────────── */
const FAULT_PART = Object.fromEntries(FAULTS.map(f => [f.k, f.part]));
function applyLook(time) {
  const crit = running();
  const fparts = new Set(FAULTS.filter(f => S.faults[f.k]).map(f => f.part));
  const wparts = new Set(critical() ? [] : WARNS.filter(w => S.warns.has(w.k)).map(w => w.part));
  const pulse = 0.3 + 0.22 * Math.sin(time * 6);
  for (const id in PT) {
    const p = PT[id];
    const sel = S.sel === id, hov = S.hover === id, flt = crit && fparts.has(id);
    const dim = S.dim && !S.dim.has(id) && id !== 'BASE';
    const dimBase = S.dim && id === 'BASE';
    for (const m of p.mats) {
      const b = m.userData.base;
      if (!m.userData.dyn) {
        if (flt) { m.emissive.setHex(0xe0402f); m.emissiveIntensity = pulse; }
        else if (crit && wparts.has(id)) { m.emissive.setHex(0xd99a1e); m.emissiveIntensity = pulse * 0.9; }
        else if (sel) { m.emissive.setHex(0x2464ef); m.emissiveIntensity = 0.3 + 0.08 * Math.sin(time * 4); }
        else if (hov) { m.emissive.setHex(0x2464ef); m.emissiveIntensity = 0.16; }
        else { m.emissive.copy(b.emissive); m.emissiveIntensity = b.ei; }
      }
      const op = dim ? Math.min(b.opacity, 0.13) : dimBase ? b.opacity * 0.6 : b.opacity;
      const tr = dim || dimBase || b.transparent;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = op;
      m.depthWrite = dim ? false : b.depthWrite;
    }
  }
}
const PLUMB_MATS = [[pipeMat, 0.34], [tubeMat, 0.4], [cableMat, 1], [fittingMat, 1]];
function dimPlumbing(on) {
  for (const [m, op] of PLUMB_MATS) {
    const o = on ? Math.min(op, 0.1) : op, tr = on || op < 1;
    if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
    m.opacity = o; m.depthWrite = !on && op >= 1;
  }
}
function syncLabels() {
  dimPlumbing(!!S.dim);
  labelR.domElement.classList.toggle('show', S.labels);
  for (const id in PT) {
    const el = PT[id].labelEl;
    el.querySelector('span').textContent = pname(id);
    el.classList.toggle('on', S.sel === id || S.hover === id || (S.dim && S.dim.has(id) && id !== 'BASE'));
    el.classList.toggle('sel', S.sel === id);
    el.classList.toggle('fault', running() && FAULTS.some(f => S.faults[f.k] && f.part === id));
  }
}

/* ───────────────────────── simulation ───────────────────────── */
let lastTick = 0, lastHMI = 0;
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;
function simTick(now) {
  const comms = S.faults.comms;
  if (!comms) {
    const tt = now / 1000;
    const tg = { temp: S.risk.temp ? 11.2 : 0, turb: S.risk.turb ? 6.4 : 0, ph: S.risk.ph ? 1.7 : 0 };
    for (const k in tg) { S.off[k] += (tg[k] - S.off[k]) * 0.22; if (Math.abs(S.off[k]) < 0.01) S.off[k] = 0; }
    S.temp = 27.4 + 0.35 * Math.sin(tt / 9) + rnd(0.05) + S.off.temp;
    S.ph = 7.4 + 0.04 * Math.sin(tt / 13) + rnd(0.01) + S.off.ph;
    S.ec = 820 + 9 * Math.sin(tt / 11) + rnd(2);
    S.turb = 1.2 + 0.12 * Math.sin(tt / 7) + rnd(0.03) + (S.sample.res && S.sample.type !== 'clean' ? 0.6 : 0) + S.off.turb;
    S.dp = 0.18 + 0.02 * Math.sin(tt / 15) + (S.flow > 0.2 ? 0 : -0.15);
    S.imp = 4.2 + 0.1 * Math.sin(tt / 5) + rnd(0.03);
    S.hist.temp.push(S.temp); S.hist.ec.push(S.ec);
    if (S.hist.temp.length > 40) { S.hist.temp.shift(); S.hist.ec.shift(); }
  }
  checkWarnings();
}
function warnActive(w) {
  const v = S[w.k];
  return Array.isArray(w.lim) ? v < w.lim[0] || v > w.lim[1] : v >= w.lim;
}
function checkWarnings() {
  if (!running() || S.faults.sensor || S.faults.comms) return;
  const cur = new Set(WARNS.filter(warnActive).map(w => w.k));
  for (const w of WARNS) {
    if (cur.has(w.k) && !S.warns.has(w.k)) logEvent('warn', `Warning: ${w.en} (${repVal(w.k)})`, `تحذير: ${w.ar} (${iso(repVal(w.k))})`);
    if (!cur.has(w.k) && S.warns.has(w.k)) logEvent('ok', `Back to normal: ${w.en} (${repVal(w.k)})`, `عادت القراءة لطبيعتها: ${w.ar} (${iso(repVal(w.k))})`);
  }
  S.warns = cur;
}

function update(dt, now) {
  const time = now / 1000;
  const crit = critical() && running();
  const seq = S.seq != null ? SEQ[S.seq] : null;
  const cmdPump = running() && !crit && (!seq || seq.pump);
  const cmdValve = running() && !crit && (!seq || seq.valve);
  const sampling = running() && !crit && ((S.mode === 'optical' && S.sample.stage === 0) || (seq && seq.sample));
  // safety closure timer
  if (crit && !S.wasCritical && S.valve > 0.5) { S.closureStart = now; S.closureSim = 0; S.closure = null; }
  S.wasCritical = crit;
  // flow
  const fT = cmdPump ? 1.8 : 0;
  S.flow += (fT - S.flow) * Math.min(1, dt * (cmdPump ? 1.6 : 3.2));
  if (S.flow < 0.005) S.flow = 0;
  // valve
  const vT = cmdValve ? 1 : 0;
  const rate = vT > S.valve ? 1 / 0.7 : 1 / 0.82;
  S.valve = vT > S.valve ? Math.min(vT, S.valve + dt * rate) : Math.max(vT, S.valve - dt * rate);
  if (S.closureStart) S.closureSim += dt;
  if (S.closureStart && S.valve <= 0.001) { S.closure = S.closureSim + 0.12; S.closureStart = null; }
  S.uvOn = running() && !S.faults.uv;
  // tanks
  const lT = S.faults.low_water ? 0.07 : 0.78;
  S.level += (lT - S.level) * Math.min(1, dt * 0.9);
  if (sampling) S.level2 = Math.min(0.85, S.level2 + dt * 0.004);
  S.leak += ((S.faults.leak ? 1 : 0) - S.leak) * Math.min(1, dt * 1.5);

  // visuals
  const lvlH = S.level * 32;
  tankWater.scale.y = Math.max(0.01, lvlH);
  tankWater.position.y = 5.6 + lvlH / 2 - PT.T1.home.y;
  tankFloat.position.y = Math.max(7, 5.6 + lvlH) - PT.T1.home.y;
  const l2 = S.level2 * 13;
  t2Water.scale.y = l2; t2Water.position.y = 4.6 + l2 / 2 - PT.T2.home.y;
  puddle.visible = S.leak > 0.01;
  puddle.scale.setScalar(Math.max(0.001, S.leak));
  uvWindow.material.emissiveIntensity = S.uvOn ? 1.3 + 0.25 * Math.sin(time * 9) : 0;
  setLed(uvLed, S.faults.uv && running() ? C.red : S.uvOn ? C.green : 0x55606f, S.uvOn || (S.faults.uv && running()) ? 1.2 : 0.1);
  setLed(fsLed, S.faults.flow && running() ? C.red : S.flow > 0.2 ? C.green : 0x55606f, 1.1);
  setLed(wifiLed, S.faults.comms ? C.amber : C.sky, S.faults.comms ? (Math.sin(time * 8) > 0 ? 1.3 : 0.05) : running() ? 1.1 : 0.4);
  setLed(almLed, C.red, crit ? (Math.sin(time * 7) > 0 ? 1.6 : 0.1) : 0);
  setLed(pwrLed, C.green, 1);
  sv1Lever.rotation.y = (1 - S.valve) * Math.PI / 2;
  setLed(sv1Disc, new THREE.Color(C.red).lerp(new THREE.Color(C.green), S.valve).getHex(), 0.5);
  probeCaps.forEach((m, i) => {
    if (S.faults.sensor && running()) { m.emissive.setHex(C.red); m.emissiveIntensity = Math.sin(time * 7 + i) > 0 ? 0.9 : 0.1; }
    else { m.emissive.setHex(0); m.emissiveIntensity = 0; }
  });
  const imaging = S.mode === 'optical' && S.sample.stage >= 1 && S.sample.stage <= 3;
  ledPanel.material.emissiveIntensity = imaging ? 1.4 : 0.35;
  ringLight.material.emissiveIntensity = imaging ? 1.6 : 0.4;
  if (sampling) p2Rotor.rotation.z -= dt * 6;

  // particles
  const showFlow = S.explode < 0.02 && running();
  flowA.mesh.visible = flowB.mesh.visible = showFlow && S.flow > 0.01;
  flowS.mesh.visible = showFlow && (sampling || S.sample.k > 0);
  S.sample.k += ((sampling ? 1 : 0) - S.sample.k) * Math.min(1, dt * 3);
  const sp = S.flow * 12;
  flowA.update(dt, sp);
  flowB.update(dt, sp * S.valve);
  flowS.update(dt, 7 * S.sample.k);
  updateMist(dt, S.explode < 0.02 ? S.valve * Math.min(1, S.flow / 1.2) : 0);

  // explode
  S.explode += (S.explodeT - S.explode) * Math.min(1, dt * 3.5);
  for (const id in PT) PT[id].g.position.copy(PT[id].home).addScaledVector(PT[id].ex, S.explode);
  plumbing.visible = S.explode < 0.02;

  // sequence autoplay
  if (S.seqPlay && S.seq != null) {
    S.seqTimer += dt;
    if (S.seqTimer > 5) { S.seqTimer = 0; setSeq(S.seq < SEQ.length - 1 ? S.seq + 1 : 0); }
  }
  // optical run
  if (S.mode === 'optical' && S.sample.stage >= 0 && S.sample.stage < 5 && !crit) {
    S.sample.t += dt;
    if (S.sample.t > 1.25) { S.sample.t = 0; S.sample.stage++; onStage(); if (S.sample.stage === 5) sampleDone(); }
    drawMicro(); drawSignals();
  }
}
function setLed(mesh, hex, ei) {
  mesh.material.color.setHex(hex);
  mesh.material.emissive.setHex(hex);
  mesh.material.emissiveIntensity = ei;
}

/* ───────────────────────── Optical-AI sample engine ───────────────────────── */
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const PROBS = {
  mp: { mp: 0.87, leg: 0.06, alg: 0.09, vir: 0.03 },
  leg: { mp: 0.08, leg: 0.71, alg: 0.13, vir: 0.05 },
  alg: { mp: 0.1, leg: 0.11, alg: 0.84, vir: 0.04 },
  vir: { mp: 0.05, leg: 0.09, alg: 0.07, vir: 0.36 },
  clean: { mp: 0.04, leg: 0.03, alg: 0.05, vir: 0.02 },
};
function genSample(type, seed) {
  const R = rng(seed);
  const W = 480, H = 330;
  const objs = [];
  const umPerPx = type === 'leg' ? 0.08 : 0.85;
  const place = (pad = 30) => [pad + R() * (W - pad * 2), pad + R() * (H - pad * 2 - 18)];
  if (type === 'mp') {
    const cols = ['#3b82f6', '#e2574c', '#f4f6fb', '#f2b630', '#7c8aa5'];
    for (let i = 0; i < 7; i++) {
      const [x, y] = place(40), n = 5 + Math.floor(R() * 4), r = 10 + R() * 26, pts = [];
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + R() * 0.5; pts.push([Math.cos(a) * r * (0.55 + R() * 0.6), Math.sin(a) * r * (0.55 + R() * 0.6)]); }
      objs.push({ kind: 'frag', x, y, pts, col: cols[i % cols.length], r, flag: true, tag: 'MP' });
    }
    for (let i = 0; i < 3; i++) {
      const [x, y] = place(60), len = 70 + R() * 90, a = R() * Math.PI, bend = (R() - 0.5) * 60;
      objs.push({ kind: 'fiber', x, y, len, a, bend, col: ['#2f5fd0', '#b8423a', '#3f4a60'][i], r: len / 2, flag: true, tag: 'MP-fiber' });
    }
    for (let i = 0; i < 3; i++) { const [x, y] = place(); objs.push({ kind: 'bead', x, y, r: 6 + R() * 7, col: '#e9eef8', flag: true, tag: 'MP-bead' }); }
    for (let i = 0; i < 5; i++) { const [x, y] = place(); objs.push({ kind: 'speck', x, y, r: 1.5 + R() * 2.5, flag: false }); }
  } else if (type === 'leg') {
    for (let c = 0; c < 4; c++) {
      const [cx, cy] = place(60);
      const n = 3 + Math.floor(R() * 5);
      for (let i = 0; i < n; i++) objs.push({ kind: 'rod', x: cx + (R() - 0.5) * 120, y: cy + (R() - 0.5) * 90, len: 22 + R() * 16, w: 6.5, a: R() * Math.PI, r: 16, flag: true, tag: 'Rod' });
    }
    for (let i = 0; i < 4; i++) { const [x, y] = place(); objs.push({ kind: 'coccus', x, y, r: 5 + R() * 2, flag: false }); }
    for (let i = 0; i < 6; i++) { const [x, y] = place(); objs.push({ kind: 'speck', x, y, r: 1.5 + R() * 2, flag: false }); }
  } else if (type === 'alg') {
    for (let i = 0; i < 12; i++) { const [x, y] = place(); objs.push({ kind: 'cell', x, y, r: 6 + R() * 7, flag: true, tag: 'Algae' }); }
    for (let i = 0; i < 2; i++) { const [x, y] = place(70); objs.push({ kind: 'chain', x, y, n: 7 + Math.floor(R() * 6), a: R() * Math.PI, r: 50, flag: true, tag: 'Cyano' }); }
    { const [x, y] = place(60); objs.push({ kind: 'diatom', x, y, len: 70, a: R() * Math.PI, r: 36, flag: true, tag: 'Diatom' }); }
    for (let i = 0; i < 4; i++) { const [x, y] = place(); objs.push({ kind: 'speck', x, y, r: 1.5 + R() * 2, flag: false }); }
  } else {
    for (let i = 0; i < (type === 'vir' ? 7 : 4); i++) { const [x, y] = place(); objs.push({ kind: 'speck', x, y, r: 1.4 + R() * 2.4, flag: false }); }
  }
  const flagged = objs.filter(o => o.flag);
  flagged.forEach(o => { o.um = Math.max(0.5, (o.r * 2) * umPerPx * (o.kind === 'rod' ? 0.75 : 1)); o.conf = 0.72 + R() * 0.25; });
  const P = Object.fromEntries(Object.entries(PROBS[type]).map(([k, v]) => [k, Math.min(0.97, Math.max(0.01, v + (R() - 0.5) * 0.06))]));
  const sizes = [0, 0, 0, 0];
  flagged.forEach(o => { sizes[o.um < 10 ? 0 : o.um < 50 ? 1 : o.um < 100 ? 2 : 3]++; });
  const mean = flagged.length ? flagged.reduce((a, o) => a + o.um, 0) / flagged.length : 0;
  const conc = Math.round(flagged.length * (type === 'leg' ? 1650 : 26) * (0.9 + R() * 0.2));
  // signals
  const N = 240, opt = [], imp = [];
  const events = flagged.map(() => Math.floor(10 + R() * (N - 20)));
  for (let i = 0; i < N; i++) {
    let o = 0.18 + (R() - 0.5) * 0.03, z = 1 + (R() - 0.5) * 0.02;
    events.forEach((e, j) => {
      const d = i - e, s = flagged[j].kind === 'rod' ? 1.2 : 2 + Math.min(4, flagged[j].r / 8);
      const g = Math.exp(-(d * d) / (2 * s * s));
      o += g * (0.35 + Math.min(0.5, flagged[j].r / 60));
      z -= g * (flagged[j].kind === 'frag' || flagged[j].kind === 'fiber' || flagged[j].kind === 'bead' ? 0.16 : 0.07);
    });
    opt.push(o); imp.push(z);
  }
  return { type, objs, flagged, P, sizes, mean, conc, opt, imp, umPerPx };
}
function startRun() {
  if (critical()) return;
  S.sample.seed = (Math.random() * 1e9) | 0;
  S.sample.n++;
  S.sample.id = `MS-SIM-01-${String(S.sample.n).padStart(4, '0')}`;
  S.sample.res = genSample(S.sample.type, S.sample.seed);
  S.sample.stage = 0; S.sample.t = 0; S.sample.lab = 'pending';
  flyTo(OPT.t, fitDist(66), OPT.d, 0.9);
  S.dim = new Set(['SP1', 'P2']);
  renderPanel();
}
function onStage() {
  const st = S.sample.stage;
  S.dim = st === 0 ? new Set(['SP1', 'P2']) : st === 1 ? new Set(['ZC1']) : st === 2 ? new Set(['SC1', 'LED', 'MIC']) : st === 3 ? new Set(['MIC', 'CTRL', 'HMI']) : null;
  syncLabels();
  updateStages();
  if (st >= 3) renderResults();
}

function drawMicro(cvArg, full) {
  const cv = cvArg || $('#mic');
  if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const st = full ? 5 : S.sample.stage, res = S.sample.res, type = S.sample.res ? S.sample.res.type : S.sample.type;
  const leg = type === 'leg';
  g.direction = 'ltr';
  // background
  const bg = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.72);
  bg.addColorStop(0, leg ? '#fbf1f5' : '#f6f9fe'); bg.addColorStop(1, leg ? '#d9c3cd' : '#c9d6e8');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (!res || st < 2) {
    g.fillStyle = '#7b8aa3'; g.font = '600 13px Manrope, IBM Plex Sans Arabic, sans-serif'; g.textAlign = 'center';
    g.fillText(!res ? t('no_run') : st < 1 ? t('st_collect') + '…' : t('st_elec') + '…', W / 2, H / 2);
    g.textAlign = 'start';
    return;
  }
  const reveal = st === 2 ? Math.min(1, S.sample.t / 1.1) : 1;
  g.save(); g.globalAlpha = reveal;
  const R = rng(S.sample.seed + 99);
  for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(90,110,140,${0.03 + R() * 0.05})`; g.beginPath(); g.arc(R() * W, R() * H, R() * 2.2, 0, 7); g.fill(); }
  for (const o of res.objs) drawObj(g, o);
  g.restore();
  if (type === 'vir') {
    g.fillStyle = 'rgba(16,30,59,.78)'; g.beginPath(); g.roundRect(W / 2 - 190, H / 2 - 40, 380, 80, 10); g.fill();
    g.fillStyle = '#fff'; g.font = '700 14px Manrope, IBM Plex Sans Arabic, sans-serif'; g.textAlign = 'center';
    g.fillText(t('below_res'), W / 2, H / 2 - 10);
    g.font = '500 11.5px Manrope, IBM Plex Sans Arabic, sans-serif'; g.fillStyle = '#c9d8f2';
    wrapText(g, t('below_res2'), W / 2, H / 2 + 12, 350, 15);
    g.textAlign = 'start';
  }
  // boxes
  if (st >= 3) {
    const k = st === 3 ? Math.min(1, S.sample.t / 1.0) : 1;
    const n = Math.ceil(res.flagged.length * k);
    g.font = '700 10px Manrope, sans-serif';
    const labelled = new Set([...res.flagged].sort((a, b) => b.r - a.r).slice(0, type === 'leg' ? 3 : 6));
    res.flagged.slice(0, n).forEach(o => {
      const r = o.r + 6;
      g.strokeStyle = '#2464ef'; g.lineWidth = 1.6; g.strokeRect(o.x - r, o.y - r, r * 2, r * 2);
      if (!labelled.has(o)) return;
      const lbl = `${o.tag} ${o.um < 10 ? fmt(o.um, 1) : Math.round(o.um)}µm ${Math.round(o.conf * 100)}%`;
      const tw = g.measureText(lbl).width + 8;
      const ly = o.y - r - 14 < 2 ? o.y + r + 1 : o.y - r - 14;
      g.fillStyle = '#2464ef'; g.fillRect(o.x - r, ly, tw, 13);
      g.fillStyle = '#fff'; g.fillText(lbl, o.x - r + 4, ly + 10);
    });
  }
  // scale bar
  const um = leg ? 5 : 50, px = um / res.umPerPx;
  g.fillStyle = 'rgba(16,30,59,.85)'; g.fillRect(W - px - 22, H - 20, px, 4);
  g.font = '700 10px Manrope, sans-serif'; g.fillText(`${um} µm`, W - px - 22, H - 25);
  g.fillStyle = 'rgba(16,30,59,.7)'; g.fillText(leg ? '1000× · oil' : '100× · brightfield', 10, H - 12);
}
function wrapText(g, text, x, y, max, lh) {
  const words = text.split(' '); let line = '', yy = y;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > max && line) { g.fillText(line, x, yy); line = w; yy += lh; } else line = test;
  }
  g.fillText(line, x, yy);
}
function drawObj(g, o) {
  g.save(); g.translate(o.x, o.y);
  switch (o.kind) {
    case 'frag':
      g.fillStyle = o.col + 'b0'; g.strokeStyle = 'rgba(20,30,50,.55)'; g.lineWidth = 1.2;
      g.beginPath(); o.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-o.r * 0.2, -o.r * 0.2, o.r * 0.18, 0, 7); g.fill();
      break;
    case 'fiber':
      g.rotate(o.a); g.strokeStyle = o.col; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-o.len / 2, 0); g.quadraticCurveTo(0, o.bend, o.len / 2, 0); g.stroke();
      break;
    case 'bead':
      g.fillStyle = o.col; g.strokeStyle = 'rgba(30,45,70,.6)'; g.lineWidth = 1.4;
      g.beginPath(); g.arc(0, 0, o.r, 0, 7); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(-o.r * 0.35, -o.r * 0.35, o.r * 0.25, 0, 7); g.fill();
      break;
    case 'rod':
      g.rotate(o.a); g.fillStyle = '#c2347a'; g.strokeStyle = '#8c1f56'; g.lineWidth = 1;
      g.beginPath(); g.roundRect(-o.len / 2, -o.w / 2, o.len, o.w, o.w / 2); g.fill(); g.stroke();
      break;
    case 'coccus':
      g.fillStyle = '#d880ac'; g.beginPath(); g.arc(0, 0, o.r, 0, 7); g.fill();
      break;
    case 'cell': {
      const gr = g.createRadialGradient(-o.r * 0.3, -o.r * 0.3, 1, 0, 0, o.r);
      gr.addColorStop(0, '#b9e39a'); gr.addColorStop(1, '#3f8f3a');
      g.fillStyle = gr; g.strokeStyle = '#2d6a2a'; g.lineWidth = 1;
      g.beginPath(); g.arc(0, 0, o.r, 0, 7); g.fill(); g.stroke();
      g.fillStyle = 'rgba(30,80,30,.5)'; g.beginPath(); g.arc(o.r * 0.2, o.r * 0.1, o.r * 0.3, 0, 7); g.fill();
      break;
    }
    case 'chain':
      g.rotate(o.a);
      for (let i = 0; i < o.n; i++) { g.fillStyle = i % 4 === 3 ? '#9cc06a' : '#4f9a4a'; g.strokeStyle = '#2d6a2a'; g.beginPath(); g.ellipse(-o.n * 4 + i * 8, Math.sin(i * 0.7) * 4, 4.6, 4, 0, 0, 7); g.fill(); g.stroke(); }
      break;
    case 'diatom':
      g.rotate(o.a); g.fillStyle = 'rgba(196,170,96,.75)'; g.strokeStyle = '#7e6a2a'; g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(0, 0, o.len / 2, 9, 0, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(110,90,40,.6)'; g.lineWidth = 0.8;
      for (let i = -o.len / 2 + 6; i < o.len / 2 - 4; i += 4) { g.beginPath(); g.moveTo(i, -7); g.lineTo(i, 7); g.stroke(); }
      break;
    default:
      g.fillStyle = 'rgba(70,80,95,.55)'; g.beginPath(); g.arc(0, 0, o.r, 0, 7); g.fill();
  }
  g.restore();
}
function drawSignals() {
  const cv = $('#sig');
  if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.direction = 'ltr';
  g.clearRect(0, 0, W, H);
  g.strokeStyle = '#e4e9f2'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (H / 4) * i); g.lineTo(W, (H / 4) * i); g.stroke(); }
  const res = S.sample.res, st = S.sample.stage;
  if (!res || st < 1) return;
  const frac = st === 1 ? Math.min(1, S.sample.t / 1.2) : 1;
  const n = Math.floor(res.opt.length * frac);
  const line = (arr, lo, hi, col, w) => {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath();
    for (let i = 0; i < n; i++) { const x = (i / (arr.length - 1)) * W, y = H - 8 - ((arr[i] - lo) / (hi - lo)) * (H - 16); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  };
  line(res.imp, 0.6, 1.08, '#9aabc6', 1.5);
  line(res.opt, 0.05, 1.1, '#2464ef', 1.8);
}

/* ───────────────────────── UI ───────────────────────── */
const panel = $('#panel');
function applyLang() {
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  $$('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  $('#lang').textContent = S.lang === 'ar' ? 'English' : 'العربية';
  renderPartsList(); renderPanel(); renderCard(); syncLabels(); renderReports();
}
function setMode(m) {
  S.mode = m;
  S.seq = null; S.seqPlay = false; S.dim = null;
  if (m !== 'optical') S.sample.stage = S.sample.res ? 5 : -1;
  $$('.modes button').forEach(b => { b.classList.toggle('active', b.dataset.m === m); if (b.dataset.m === m && innerWidth < 900) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
  resetView();
  renderPanel(); syncLabels();
}
function setSeq(i) {
  S.seq = i; S.seqTimer = 0;
  S.dim = i == null ? null : new Set(SEQ[i].parts);
  if (i != null) focusParts(SEQ[i].parts.filter(id => id !== 'HMI' || SEQ[i].parts.length < 3), null, 125);
  else resetView();
  renderPanel(); syncLabels();
}

function renderPartsList() {
  const el = $('#plist');
  el.innerHTML = Object.keys(GROUPS).map(g => `
    <h4>${L(GROUPS[g])}</h4>
    ${Object.keys(PARTS).filter(id => PARTS[id].group === g).map(id => `<button data-id="${id}" class="${S.sel === id ? 'active' : ''}"><b>${PARTS[id].code}</b><span>${pname(id)}</span></button>`).join('')}
  `).join('');
}
$('#plist').addEventListener('click', e => { const b = e.target.closest('button'); if (b) select(b.dataset.id, true); });
$('#plist').addEventListener('mouseover', e => { const b = e.target.closest('button'); S.hover = b ? b.dataset.id : null; syncLabels(); });
$('#plist').addEventListener('mouseleave', () => { S.hover = null; syncLabels(); });

function reading(k) {
  const f = S.faults, run = running();
  const stale = f.comms && run ? ` <em>${t('stale')}</em>` : '';
  const err = f.sensor && run;
  const v = {
    temp: [t('r_temp'), err ? t('ERR') : fmt(S.temp) + ' °C', err],
    ph: [t('r_ph'), err ? t('ERR') : fmt(S.ph, 2), err],
    ec: [t('r_ec'), err ? t('ERR') : Math.round(S.ec) + ' µS/cm', err],
    turb: [t('r_turb'), err ? t('ERR') : fmt(S.turb, 2) + ' NTU', err],
    flow: [t('r_flow'), fmt(S.flow, 2) + ' L/min', run && f.flow],
    level: [t('r_level'), Math.round(S.level * 100) + ' %', run && f.low_water],
    level2: [t('r_level2'), Math.round(S.level2 * 100) + ' %'],
    dp: [t('r_dp'), fmt(Math.max(0, S.dp), 2) + ' bar'],
    uv: [t('r_uv'), run && f.uv ? t('FAULT') : S.uvOn ? t('READY') : t('OFF'), run && f.uv],
    valve: [t('r_valve'), S.closureStart ? t('CLOSING') : S.valve > 0.5 ? t('OPEN') : t('CLOSED')],
    closure: [t('r_close'), S.closureStart ? fmt(S.closureSim + 0.12, 2) + ' s' : S.closure != null ? fmt(S.closure, 2) + ' s' : '—'],
    imp: [t('r_imp'), fmt(S.imp, 2) + ' kΩ'],
    comms: [t('r_comms'), f.comms ? t('LOST') : t('OK'), f.comms],
    leak: [t('r_leak'), f.leak ? t('WET') : t('DRY'), f.leak],
    pump: [t('r_pump'), S.flow > 0.2 ? t('ON') : t('OFF')],
    part: [t('r_part'), S.sample.res && S.sample.stage >= 4 ? S.sample.res.conc.toLocaleString() + ' /L' : '—'],
    ai: [t('r_ai'), S.sample.res && S.sample.stage >= 4 ? Math.round(Math.max(...Object.values(S.sample.res.P)) * 100) + ' %' : '—'],
    lab: [t('r_lab'), S.sample.res ? (S.sample.lab === 'verified' ? t('verified') : t('pending')) : '—'],
  }[k];
  if (!v) return null;
  const warn = running() && S.warns.has(k) && !err;
  return { warn, label: v[0], val: `<span dir="ltr">${v[1]}</span>` + (['temp', 'ph', 'ec', 'turb', 'flow'].includes(k) ? stale : ''), bad: !!v[2] };
}

function renderCard() {
  const el = $('#card');
  const id = S.sel;
  if (!id) { el.hidden = true; return; }
  const p = PARTS[id];
  const links = (arr) => (arr || []).map(x => `<button class="chip" data-id="${x}">${PARTS[x].code}</button>`).join('');
  el.hidden = false;
  el.innerHTML = `
    <div class="card-h"><span class="code">${p.code}</span><span class="grp">${L(GROUPS[p.group])}</span><button class="x" aria-label="close">×</button></div>
    <h3>${pname(id)}</h3>
    <p>${L(p.fn)}</p>
    <dl><dt>${t('size')}</dt><dd><span dir="ltr">${p.size}</span></dd><dt>${t('location')}</dt><dd>${L(p.loc)}</dd>
    ${p.from ? `<dt>${t('from')}</dt><dd>${links(p.from)}</dd>` : ''}${p.to ? `<dt>${t('to')}</dt><dd>${links(p.to)}</dd>` : ''}</dl>
    ${p.readings ? `<div class="live"><span class="eyebrow"><i></i>${t('live')}</span>${p.readings.map(k => `<div data-r="${k}"></div>`).join('')}</div>` : ''}`;
  el.querySelector('.x').onclick = () => select(null);
  el.querySelectorAll('.chip').forEach(b => (b.onclick = () => select(b.dataset.id, true)));
  updateCardLive();
}
function updateCardLive() {
  $$('#card [data-r]').forEach(d => {
    const r = reading(d.dataset.r);
    if (r) { d.className = 'rd' + (r.bad ? ' bad' : r.warn ? ' warn' : ''); d.innerHTML = `<span>${r.label}</span><strong>${r.val}</strong>`; }
  });
}

function renderPanel() {
  const m = S.mode;
  panel.innerHTML = m === 'physical' ? pPhysical() : m === 'flow' ? pFlow() : m === 'optical' ? pOptical() : pDash();
  bindPanel();
  updateLive();
  if (m === 'optical') { drawMicro(); drawSignals(); updateStages(); renderResults(); }
}
const chipRow = ids => ids.map((id, i) => `${i ? '<i>→</i>' : ''}<button class="chip" data-id="${id}">${PARTS[id].code}</button>`).join('');

function pPhysical() {
  const nSensors = 11;
  return `
  <div class="eyebrow">${t('ph_eyebrow')}</div>
  <h2>${t('ph_h')}</h2>
  <p class="lead">${t('ph_p')}</p>
  <div class="stats">
    <div><span>${t('dims')}</span><strong>120×70×110</strong><small>cm</small></div>
    <div><span>${t('partcount')}</span><strong>${Object.keys(PARTS).length}</strong></div>
    <div><span>${t('sensors')}</span><strong>${nSensors}</strong></div>
  </div>
  <h3>${t('zones')}</h3><p class="muted">${t('zone_hint')}</p>
  <div class="zones">${ZONES.map(z => `<button data-zone="${z.id}"><span class="zd zd-${z.id}"></span><span><strong>${L(z)}</strong><small>${z.parts.map(id => PARTS[id].code).join(' · ')}</small></span></button>`).join('')}</div>
  <div class="pathbox"><h3>${t('main_path')}</h3><div class="chips">${chipRow(MAIN_PATH)}</div></div>
  <div class="pathbox sample"><h3>${t('sample_path')}</h3><div class="chips">${chipRow(SAMPLE_PATH)}</div></div>`;
}
function pFlow() {
  const s = S.seq;
  return `
  <div class="eyebrow">${t('fl_eyebrow')}</div>
  <h2>${t('fl_h')}</h2>
  <div class="pathbox"><h3>${t('main_path')}</h3><div class="chips">${chipRow(MAIN_PATH)}</div></div>
  <div class="pathbox sample"><h3>${t('sample_path')}</h3><div class="chips">${chipRow(SAMPLE_PATH)}</div></div>
  <div class="meter"><div><span>${t('flow_rate')}</span><strong data-live="flow"></strong></div><div><span>${t('valve_t')}</span><strong data-live="valve"></strong></div><div><span>${t('uv_t')}</span><strong data-live="uv"></strong></div></div>
  <h3>${t('seq')}</h3>
  <ol class="seq">${SEQ.map((st, i) => `<li class="${s === i ? 'active' : ''}"><button data-seq="${i}"><b>${i + 1}</b><span>${L(st)}</span></button>${s === i ? `<p>${L(st.d)}</p>` : ''}</li>`).join('')}</ol>
  <div class="seq-ctl">
    <button class="outline" data-sc="prev">${S.lang === 'ar' ? '→' : '←'} ${t('prev')}</button>
    <button class="primary" data-sc="play">${S.seqPlay ? '❚❚ ' + t('pause') : '▶ ' + t('play')}</button>
    <button class="outline" data-sc="next">${t('next')} ${S.lang === 'ar' ? '←' : '→'}</button>
  </div>
  ${s != null ? `<button class="text" data-sc="free">${t('exit_seq')}</button>` : ''}`;
}
function pOptical() {
  const sm = S.sample;
  return `
  <div class="eyebrow">${t('op_eyebrow')}</div>
  <h2>${t('op_h')}</h2>
  <div class="runrow">
    <label><span>${t('sample_type')}</span><select id="stype">${SAMPLE_TYPES.map(o => `<option value="${o.k}" ${o.k === sm.type ? 'selected' : ''}>${L(o)}</option>`).join('')}</select></label>
    <button class="primary" id="run" ${sm.stage >= 0 && sm.stage < 5 ? 'disabled' : ''}>${sm.stage >= 0 && sm.stage < 5 ? t('running') : '▶ ' + t('run')}</button>
  </div>
  <div class="sid">${sm.id ? `Sample ID <b>${sm.id}</b>` : ''}</div>
  <div class="stages">${['st_collect', 'st_elec', 'st_img', 'st_ai', 'st_lab'].map((k, i) => `<span data-st="${i}">${t(k)}</span>`).join('')}</div>
  <div class="box"><div class="bt">${t('microscope')}</div><canvas id="mic" width="480" height="330"></canvas></div>
  <div class="box"><div class="bt">${t('signals')}<span class="lg"><i style="background:#2464ef"></i>${t('optical_sig')} <i style="background:#9aabc6"></i>${t('imp_sig')}</span></div><canvas id="sig" width="480" height="110"></canvas></div>
  <div id="results"></div>`;
}
function renderResults() {
  const el = $('#results');
  if (!el) return;
  const sm = S.sample, res = sm.res;
  if (!res || sm.stage < 3) { el.innerHTML = ''; return; }
  const k = sm.stage === 3 ? Math.min(1, sm.t / 1) : 1;
  const top = Object.entries(res.P).sort((a, b) => b[1] - a[1])[0][0];
  const ref = CONTAMINANTS.find(c => c.k === (sm.type === 'clean' ? 'mp' : sm.type));
  const maxSz = Math.max(1, ...res.sizes);
  el.innerHTML = `
  <div class="box"><div class="bt">${t('probs')}</div>
    <div class="probs">${CONTAMINANTS.map(c => {
      const v = res.P[c.k] * k;
      return `<div class="${c.k === top && sm.type !== 'clean' ? 'win' : ''}"><span>${L(c)}</span><div><i style="width:${(v * 100).toFixed(1)}%"></i></div><strong>${Math.round(v * 100)}%</strong></div>`;
    }).join('')}</div>
    <p class="fine">${t('not_conf')}</p></div>
  <div class="kpis">
    <div><span>${t('detected')}</span><strong>${res.flagged.length}</strong></div>
    <div><span>${t('conc')}</span><strong>${sm.stage >= 4 ? res.conc.toLocaleString() : '…'}</strong><small dir="ltr">/L</small></div>
    <div><span>${t('mean_size')}</span><strong>${res.flagged.length ? (res.mean < 10 ? fmt(res.mean, 1) : Math.round(res.mean)) : '—'}</strong><small dir="ltr">µm</small></div>
  </div>
  <div class="box"><div class="bt">${t('sizes')}</div><div class="sizes">${['<10', '10–50', '50–100', '>100'].map((lb, i) => `<div><div class="col"><i style="height:${(res.sizes[i] / maxSz) * 100}%"></i></div><b>${res.sizes[i]}</b><span dir="ltr">${lb} µm</span></div>`).join('')}</div></div>
  <div class="box labbox"><div><span class="muted">${t('lab')}</span><strong class="lab ${sm.lab}">${sm.stage >= 4 ? (sm.lab === 'verified' ? '✓ ' + t('verified') : t('pending')) : '…'}</strong><small>${t('ref_method')}: ${L(ref.ref)}</small></div>
  ${sm.stage >= 5 && sm.lab !== 'verified' ? `<button class="outline" id="verify">${t('mark_ver')}</button>` : ''}</div>`;
  const v = $('#verify');
  if (v) v.onclick = () => {
    sm.lab = 'verified'; renderResults();
    const ref = CONTAMINANTS.find(c => c.k === (sm.res.type === 'clean' ? 'mp' : sm.res.type)).ref;
    logEvent('lab', `Sample ${sm.id} verified by lab (${ref.en})`, `تأكيد العينة ${iso(sm.id)} مخبريًا (${iso(ref.ar)})`);
  };
}
function updateStages() {
  $$('.stages span').forEach(s => {
    const i = +s.dataset.st, st = S.sample.stage;
    s.className = st > i || st >= 5 ? 'done' : st === i ? 'cur' : '';
  });
  const run = $('#run');
  if (run) {
    const busy = S.sample.stage >= 0 && S.sample.stage < 5;
    run.disabled = busy || critical();
    run.textContent = busy ? t('running') : '▶ ' + t('run');
  }
}
function pDash() {
  return `
  <div class="eyebrow">${t('da_eyebrow')}</div>
  <div class="statecard" data-live="state"></div>
  <div class="tiles">
    <div data-tile="pump"><span>${t('pump_t')}</span><strong></strong></div>
    <div data-tile="uv"><span>${t('uv_t')}</span><strong></strong></div>
    <div data-tile="valve"><span>${t('valve_t')}</span><strong></strong></div>
    <div data-tile="closure"><span>${t('closure_t')}</span><strong></strong></div>
  </div>
  <div class="hrow"><h3>${t('faults')}</h3><button class="text" id="clear">${t('clear')}</button></div>
  <div class="faults">${FAULTS.map(f => `<label class="${S.faults[f.k] ? 'on' : ''}"><input type="checkbox" data-f="${f.k}" ${S.faults[f.k] ? 'checked' : ''}><span class="sw"></span><span><strong>${L(f)}</strong><small>${PARTS[f.part].code} · ${L(f.d)}</small></span></label>`).join('')}</div>
  <h3>${t('risk')}</h3><p class="muted">${t('risk_d')}</p>
  <div class="faults risk">${WARNS.map(w => `<label class="${S.risk[w.k] ? 'on' : ''}"><input type="checkbox" data-risk="${w.k}" ${S.risk[w.k] ? 'checked' : ''}><span class="sw"></span><span><strong>${L(w.sc)}</strong><small>${PARTS[w.part].code} · ${L(w.d)}</small></span></label>`).join('')}</div>
  <button class="outline wide" data-genrep>${t('gen_rep')}</button>
  <h3>${t('readings')}</h3>
  <div class="rlist">
    <div class="rrow" data-rr="temp"><span></span><canvas data-spark="temp" width="120" height="28"></canvas><strong></strong></div>
    <div class="rrow" data-rr="ec"><span></span><canvas data-spark="ec" width="120" height="28"></canvas><strong></strong></div>
    ${['ph', 'turb', 'flow', 'level', 'uv', 'part', 'ai', 'valve', 'closure', 'lab'].map(k => `<div class="rrow" data-rr="${k}"><span></span><i></i><strong></strong></div>`).join('')}
  </div>
  <details class="logic"><summary>${t('logic')}</summary><pre>def safety_control(s):
    critical_fault = (
        s["low_water"]
        or s["leak_detected"]
        or not s["flow_ok"]
        or not s["uv_validated"]
        or not s["sensors_healthy"]
        or not s["communications_ok"]
    )
    if critical_fault:
        return {"pump": "OFF", "mist_valve": "CLOSED",
                "alarm": "CRITICAL"}
    return {"pump": "ON", "mist_valve": "OPEN",
            "alarm": "NORMAL"}</pre></details>`;
}
function bindPanel() {
  panel.querySelectorAll('.chip').forEach(b => (b.onclick = () => select(b.dataset.id, true)));
  panel.querySelectorAll('[data-zone]').forEach(b => (b.onclick = () => {
    const z = ZONES.find(z => z.id === b.dataset.zone);
    S.dim = new Set(z.parts); syncLabels(); focusParts(z.parts);
    panel.querySelectorAll('[data-zone]').forEach(x => x.classList.toggle('active', x === b));
  }));
  panel.querySelectorAll('[data-seq]').forEach(b => (b.onclick = () => { S.seqPlay = false; setSeq(+b.dataset.seq); }));
  panel.querySelectorAll('[data-sc]').forEach(b => (b.onclick = () => {
    const a = b.dataset.sc;
    if (a === 'prev') { S.seqPlay = false; setSeq(S.seq == null ? 0 : Math.max(0, S.seq - 1)); }
    if (a === 'next') { S.seqPlay = false; setSeq(S.seq == null ? 0 : Math.min(SEQ.length - 1, S.seq + 1)); }
    if (a === 'play') { S.seqPlay = !S.seqPlay; if (S.seq == null) setSeq(0); else renderPanel(); }
    if (a === 'free') { S.seqPlay = false; setSeq(null); }
  }));
  const st = $('#stype');
  if (st) st.onchange = () => { S.sample.type = st.value; };
  const run = $('#run');
  if (run) run.onclick = startRun;
  panel.querySelectorAll('[data-risk]').forEach(cb => (cb.onchange = () => {
    S.risk[cb.dataset.risk] = cb.checked;
    cb.closest('label').classList.toggle('on', cb.checked);
    if (cb.checked) { S.sel = 'S1'; renderCard(); focusParts(['S1', 'SP1', 'F1'], null, 110); }
  }));
  panel.querySelectorAll('[data-genrep]').forEach(b => (b.onclick = manualReport));
  panel.querySelectorAll('[data-f]').forEach(cb => (cb.onchange = () => {
    S.faults[cb.dataset.f] = cb.checked;
    const f = FAULTS.find(x => x.k === cb.dataset.f);
    if (cb.checked) logEvent('fault', `Fault: ${f.en} (${PARTS[f.part].code})`, `عطل: ${f.ar} (${iso(PARTS[f.part].code)})`);
    else logEvent('clear', `Fault cleared: ${f.en}`, `زال العطل: ${f.ar}`);
    cb.closest('label').classList.toggle('on', cb.checked);
    if (cb.checked) {
      const pid = FAULT_PART[cb.dataset.f];
      S.sel = pid; renderCard();
      focusParts(pid === 'LK1' ? ['LK1', 'S1', 'UV1'] : pid === 'CTRL' ? ['CTRL', 'HMI'] : [pid, 'SV1'], null, 120);
    }
    syncLabels();
  }));
  const cl = $('#clear');
  if (cl) cl.onclick = () => {
    FAULTS.filter(f => S.faults[f.k]).forEach(f => logEvent('clear', `Fault cleared: ${f.en}`, `زال العطل: ${f.ar}`));
    S.faults = {}; S.closure = null; S.closureStart = null; renderPanel(); syncLabels(); resetView();
  };
}

function spark(cv, arr, col) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  if (arr.length < 2) return;
  const lo = Math.min(...arr), hi = Math.max(...arr), span = hi - lo || 1;
  g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath();
  arr.forEach((v, i) => { const x = (i / 39) * W, y = H - 3 - ((v - lo) / span) * (H - 6); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
}
function updateLive() {
  const crit = critical() && running();
  $$('[data-live]').forEach(el => {
    const k = el.dataset.live;
    if (k === 'state') {
      const warn = !crit && running() && S.warns.size;
      el.className = 'statecard ' + (crit ? 'crit' : warn ? 'warn' : running() ? 'ok' : 'idle');
      const active = FAULTS.filter(f => S.faults[f.k]);
      el.innerHTML = crit
        ? `<strong>⚠ ${t('critical')}</strong><p>${t('critical_d')}</p><div class="fl">${active.map(f => `<span>${L(f)}</span>`).join('')}</div>`
        : warn ? `<strong>⚠ ${t('warning')}</strong><p>${t('warning_d')}</p><div class="fl">${WARNS.filter(w => S.warns.has(w.k)).map(w => `<span>${L(w)}</span>`).join('')}</div>`
        : running() ? `<strong>● ${t('normal')}</strong><p>${t('normal_d')}</p>` : `<strong>${t('standby')}</strong><p>${t('standby_d')}</p>`;
      return;
    }
    const r = reading(k);
    if (r) el.innerHTML = r.val;
  });
  $$('[data-tile]').forEach(el => {
    const k = el.dataset.tile, s = el.querySelector('strong');
    let v, ok;
    if (k === 'pump') { ok = S.flow > 0.2; v = ok ? t('ON') : t('OFF'); }
    if (k === 'uv') { ok = S.uvOn; v = S.faults.uv && running() ? t('FAULT') : S.uvOn ? t('ON') : t('OFF'); }
    if (k === 'valve') { ok = S.valve > 0.5; v = S.closureStart ? t('CLOSING') : ok ? t('OPEN') : t('CLOSED'); }
    if (k === 'closure') { const r = reading('closure'); v = r.val; ok = null; }
    s.innerHTML = v;
    el.className = ok == null ? '' : ok ? 'ok' : 'off';
  });
  $$('[data-rr]').forEach(el => {
    const r = reading(el.dataset.rr);
    el.querySelector('span').textContent = r.label;
    el.querySelector('strong').innerHTML = r.val;
    el.classList.toggle('bad', r.bad);
    el.classList.toggle('warn', !!r.warn);
  });
  $$('[data-spark]').forEach(cv => spark(cv, S.hist[cv.dataset.spark], '#2464ef'));
  updateCardLive();
  const ban = $('#alarm');
  const warnB = !crit && running() && S.warns.size > 0;
  ban.hidden = !crit && !warnB;
  ban.classList.toggle('warn', !!warnB);
  if (warnB) ban.innerHTML = `<strong>⚠ ${t('warning')}</strong><span>${WARNS.filter(w => S.warns.has(w.k)).map(w => L(w)).join(' · ')}</span>`;
  if (crit) ban.innerHTML = `<strong>⚠ ${t('critical')}</strong><span>${FAULTS.filter(f => S.faults[f.k]).map(f => L(f)).join(' · ')}</span><em>${t('pump_t')} ${t('OFF')} · ${t('valve_t')} ${S.valve > 0.02 ? t('CLOSING') : t('CLOSED')}</em>`;
}

/* ───────────────────────── events & automatic reports ───────────────────────── */
let pending = null, genChain = Promise.resolve();
function logEvent(type, en, ar, auto = true) {
  const ev = { time: new Date(), type, en, ar };
  S.events.push(ev);
  if (S.events.length > 80) S.events.shift();
  if (!auto) return ev;
  const now = performance.now();
  if (!pending) pending = { events: [], due: now + 2200 };
  pending.events.push(ev);
  pending.due = Math.max(pending.due, now + 1200);
  return ev;
}
function sampleDone() {
  const r = S.sample.res;
  const top = Object.entries(r.P).sort((a, b) => b[1] - a[1])[0];
  const c = CONTAMINANTS.find(x => x.k === top[0]);
  const ty = SAMPLE_TYPES.find(x => x.k === r.type);
  logEvent('sample', `Sample ${S.sample.id} analysed (${ty.en}): top ${c.en} ${Math.round(top[1] * 100)}%`, `تحليل العينة ${iso(S.sample.id)} (${ty.ar}): الأعلى ${c.ar} ${iso(Math.round(top[1] * 100) + '%')}`);
}
function manualReport() {
  const ev = logEvent('manual', 'Report requested manually', 'طُلب التقرير يدويًا', false);
  createReport([ev]);
}
function repVal(k) {
  const f = S.faults;
  if (['temp', 'ph', 'ec', 'turb'].includes(k) && f.sensor && running()) return 'ERR';
  return {
    temp: fmt(S.temp) + ' °C', ph: fmt(S.ph, 2), ec: Math.round(S.ec) + ' µS/cm', turb: fmt(S.turb, 2) + ' NTU',
    flow: fmt(S.flow, 2) + ' L/min', level: Math.round(S.level * 100) + ' %', dp: fmt(Math.max(0, S.dp), 2) + ' bar',
    comms: f.comms ? 'LOST' : 'OK', leak: f.leak ? 'WET' : 'DRY', uv: running() && f.uv ? 'FAULT' : S.uvOn ? 'READY' : 'OFF',
  }[k];
}
function trendImg(arr, col) {
  const c = document.createElement('canvas'); c.width = 680; c.height = 92;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#eef1f6'; for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(0, i * 30.6); g.lineTo(680, i * 30.6); g.stroke(); }
  if (arr.length > 1) {
    const lo = Math.min(...arr), hi = Math.max(...arr), span = hi - lo || 1;
    g.strokeStyle = col; g.lineWidth = 3; g.beginPath();
    arr.forEach((v, i) => { const x = (i / (arr.length - 1)) * 676 + 2, y = 86 - ((v - lo) / span) * 78; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
    g.fillStyle = '#53647e'; g.font = '600 15px Manrope, Arial'; g.direction = 'ltr';
    g.fillText(`max ${hi.toFixed(1)}`, 6, 18); g.fillText(`min ${lo.toFixed(1)}`, 6, 86);
  }
  return c.toDataURL('image/png');
}
function actionsFor(snapFaults, snapWarns) {
  const A = [];
  const F = {
    low_water: ['Refill T1 and check the inlet valve IN-01 before restart.', 'أعد تعبئة T1 وافحص صمام المدخل IN-01 قبل إعادة التشغيل.'],
    leak: ['Inspect fittings and pipes around the base, dry LK1, then restart.', 'افحص الوصلات والأنابيب حول القاعدة وجفّف LK1 ثم أعد التشغيل.'],
    flow: ['Check P1 and the F1 filter for clogging (compare PT1/PT2).', 'افحص المضخة P1 والمرشح F1 بحثًا عن انسداد (قارن PT1/PT2).'],
    uv: ['Check the UV1 lamp and ballast; re-validate the dose before restart.', 'افحص مصباح UV1 ووحدة التشغيل، وأعد التحقق من الجرعة قبل التشغيل.'],
    sensor: ['Recalibrate or replace the faulty S1 probe.', 'أعد معايرة حساس S1 المعطل أو استبدله.'],
    comms: ['Check Wi-Fi and the MQTT broker; the local ESP32 interlock stays active.', 'افحص Wi-Fi ووسيط MQTT؛ يبقى قفل الأمان المحلي في ESP32 فعالًا.'],
  };
  const W = {
    temp: ['Check for stagnation, flush the line, and send a sample for Legionella PCR/culture.', 'تحقق من ركود المياه واغسل الخط، وأرسل عينة لفحص الليجيونيلا PCR والزراعة.'],
    turb: ['Check the F1 filter and run an Optical-AI sample analysis.', 'افحص المرشح F1 وشغّل تحليل عينة بصريًا.'],
    ph: ['Check the source water and recalibrate the pH probe.', 'افحص مصدر المياه وأعد معايرة حساس pH.'],
  };
  snapFaults.forEach(k => A.push({ en: F[k][0], ar: F[k][1] }));
  snapWarns.forEach(k => A.push({ en: W[k][0], ar: W[k][1] }));
  if (snapFaults.length) A.unshift({ en: 'Mist stopped by the ESP32 safety interlock. Fix the cause, then clear the fault to resume.', ar: 'أوقف قفل الأمان في ESP32 الرذاذ. عالج السبب ثم أزل العطل لاستئناف التشغيل.' });
  const r = S.sample.res;
  if (r && S.sample.stage >= 5 && S.sample.lab !== 'verified' && r.type !== 'clean') {
    const top = Object.entries(r.P).sort((a, b) => b[1] - a[1])[0];
    const c = CONTAMINANTS.find(x => x.k === top[0]);
    A.push({ en: `Send sample ${S.sample.id} for ${c.ref.en} confirmation (${c.en}).`, ar: `أرسل العينة ${iso(S.sample.id)} للتأكيد بفحص ${iso(c.ref.ar)} (${c.ar}).` });
  }
  if (!A.length) A.push({ en: 'No action required. All conditions are within range.', ar: 'لا يلزم أي إجراء؛ جميع الشروط ضمن النطاق.' });
  return A;
}
function capture3D() {
  renderer.render(scene, camera);
  const src = renderer.domElement, c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const g = c.getContext('2d');
  const bg = g.createRadialGradient(c.width * 0.45, c.height * 0.35, 10, c.width * 0.45, c.height * 0.35, c.width * 0.8);
  bg.addColorStop(0, '#fbfcfe'); bg.addColorStop(0.6, '#eef2f8'); bg.addColorStop(1, '#e3e9f2');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0);
  return c.toDataURL('image/jpeg', 0.86);
}
const iso = v => '\u2066' + v + '\u2069';
function createReport(triggers) {
  const types = new Set(triggers.map(e => e.type));
  const kind = types.has('fault') ? 'incident' : types.has('warn') ? 'warning' : types.has('clear') ? 'recovery' : types.has('ok') ? 'normal' : types.has('sample') ? 'sample' : types.has('lab') ? 'lab' : 'manual';
  const crit = critical() && running();
  const RK = ['temp', 'ph', 'ec', 'turb', 'flow', 'level', 'dp', 'uv', 'leak', 'comms'];
  const ar = k => STR['r_' + k];
  const readings = RK.map(k => {
    const val = repVal(k);
    let st = 'ok';
    if (val === 'ERR') st = 'err';
    else if (S.warns.has(k)) st = 'warn';
    else if ((k === 'uv' && val === 'FAULT') || (k === 'leak' && val === 'WET') || (k === 'comms' && val === 'LOST') || (k === 'level' && S.faults.low_water) || (k === 'flow' && S.faults.flow)) st = 'err';
    else if (S.faults.comms && ['temp', 'ph', 'ec', 'turb'].includes(k)) st = 'stale';
    return { en: ar(k).en, ar: ar(k).ar, val, st };
  });
  const fk = FAULTS.filter(f => S.faults[f.k]).map(f => f.k);
  const wk = WARNS.filter(w => S.warns.has(w.k)).map(w => w.k);
  let sample = null;
  const r = S.sample.res;
  if (r && S.sample.stage >= 5) {
    const mc = document.createElement('canvas'); mc.width = 480; mc.height = 330;
    const keepLang = S.lang; S.lang = 'en'; drawMicro(mc, true); S.lang = keepLang;
    const top = Object.entries(r.P).sort((a, b) => b[1] - a[1])[0][0];
    const ty = SAMPLE_TYPES.find(x => x.k === r.type);
    const ref = CONTAMINANTS.find(c => c.k === (r.type === 'clean' ? 'mp' : r.type)).ref.en;
    sample = {
      id: S.sample.id, typeEn: ty.en, typeAr: ty.ar, lab: S.sample.lab, ref, img: mc.toDataURL('image/jpeg', 0.9),
      probs: CONTAMINANTS.map(c => ({ en: c.en, ar: c.ar, v: r.P[c.k], top: c.k === top && r.type !== 'clean' })),
      count: r.flagged.length, conc: r.conc, mean: r.flagged.length ? (r.mean < 10 ? r.mean.toFixed(1) : Math.round(r.mean)) + ' µm' : '—',
    };
  }
  S.repN++;
  const snap = {
    id: `RPT-${String(S.repN).padStart(4, '0')}`, time: new Date(), kind, triggers,
    state: crit ? 'critical' : running() && S.warns.size ? 'warning' : running() ? 'normal' : 'standby',
    pump: S.flow > 0.2, uv: running() && S.faults.uv ? 'fault' : S.uvOn ? 'ready' : 'off', valve: S.valve > 0.5,
    closure: types.has('fault') ? S.closure : null,
    readings,
    faults: fk.map(k => { const f = FAULTS.find(x => x.k === k); return { en: f.en, ar: f.ar, code: PARTS[f.part].code }; }),
    warns: wk.map(k => { const w = WARNS.find(x => x.k === k); return { en: `${w.en} (${repVal(k)})`, ar: `${w.ar} (${iso(repVal(k))})`, code: PARTS[w.part].code }; }),
    actions: actionsFor(fk, wk), sample,
    events: S.events.slice(-12).reverse(),
    img3d: capture3D(), trendT: trendImg(S.hist.temp, '#2464ef'), trendEC: trendImg(S.hist.ec, '#14a8a0'),
  };
  const rep = { snap, blob: null, busy: false };
  S.reports.unshift(rep);
  S.unread++;
  renderReports(); toast(rep);
  if (S.autoDl) downloadReport(rep);
  return rep;
}
function repName(rep) { return `MistSafe-${rep.snap.id}-${rep.snap.kind}.pdf`; }
function downloadReport(rep) {
  if (rep.blob) { downloadBlob(rep.blob, repName(rep)); return; }
  rep.busy = true; renderReports();
  genChain = genChain.then(async () => {
    try { rep.blob = await renderPdf(rep.snap); downloadBlob(rep.blob, repName(rep)); }
    catch (e) { console.error(e); toastMsg(t('rep_fail')); }
    rep.busy = false; renderReports();
  });
}
function repTitle(rep) { return `${rep.snap.id} · ${KINDS[rep.snap.kind][S.lang]}`; }
function renderReports() {
  const b = $('#tb-reports .badge');
  b.textContent = S.unread; b.hidden = !S.unread;
  const el = $('#replist');
  if (!el) return;
  el.innerHTML = S.reports.length ? S.reports.map((rep, i) => `
    <div class="rep"><i class="kd" style="background:${KINDS[rep.snap.kind].col}"></i>
      <div><b>${repTitle(rep)}</b><small><span dir="ltr">${stamp(rep.snap.time).slice(11)}</span> · ${rep.snap.triggers.map(e => e[S.lang]).join(' · ')}</small></div>
      <button class="outline sm" data-dl="${i}" ${rep.busy ? 'disabled' : ''}>${rep.busy ? t('making') : '⤓ ' + t('download')}</button></div>`).join('')
    : `<p class="muted">${t('no_reps')}</p>`;
  el.querySelectorAll('[data-dl]').forEach(btn => (btn.onclick = () => downloadReport(S.reports[+btn.dataset.dl])));
  const ev = $('#evlist');
  if (ev) ev.innerHTML = S.events.slice(-30).reverse().map(e => `<div class="ev"><i class="kd ${e.type}"></i><span dir="ltr">${stamp(e.time).slice(11)}</span><span>${e[S.lang]}</span></div>`).join('') || `<p class="muted">—</p>`;
}
let toastT = 0;
function toast(rep) {
  const el = $('#toast');
  el.innerHTML = `<i class="kd" style="background:${KINDS[rep.snap.kind].col}"></i><div><b>${t('rep_ready')}</b><small>${repTitle(rep)}</small></div><button class="outline sm">⤓ ${t('download')}</button><button class="x" aria-label="close">×</button>`;
  el.hidden = false;
  el.querySelector('.outline').onclick = () => downloadReport(rep);
  el.querySelector('.x').onclick = () => { el.hidden = true; };
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 7000);
}
function toastMsg(msg) {
  const el = $('#toast');
  el.innerHTML = `<div><b>${msg}</b></div><button class="x" aria-label="close">×</button>`;
  el.hidden = false; el.querySelector('.x').onclick = () => { el.hidden = true; };
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 6000);
}
function openDrawer(which) {
  S.partsOpen = which === 'parts' ? !S.partsOpen : false;
  S.repOpen = which === 'reports' ? !S.repOpen : false;
  $('#parts').classList.toggle('open', S.partsOpen); $('#tb-parts').classList.toggle('on', S.partsOpen);
  $('#reports').classList.toggle('open', S.repOpen); $('#tb-reports').classList.toggle('on', S.repOpen);
  if (S.repOpen) { S.unread = 0; renderReports(); }
}
$('#tb-reports').onclick = () => openDrawer('reports');
$('#reports .x').onclick = () => openDrawer('reports');
$('#genrep').onclick = manualReport;
const adl = $('#autodl');
adl.checked = S.autoDl;
adl.closest('label').classList.toggle('on', S.autoDl);
adl.onchange = () => {
  S.autoDl = adl.checked; adl.closest('label').classList.toggle('on', S.autoDl);
  try { localStorage.setItem('mistsafe-autodl', S.autoDl ? '1' : '0'); } catch { /* ignore */ }
};

/* toolbar */
$('#tb-parts').onclick = () => openDrawer('parts');
$('#parts .x').onclick = () => openDrawer('parts');
$('#tb-explode').onclick = () => { S.explodeT = S.explodeT ? 0 : 1; $('#tb-explode').classList.toggle('on', !!S.explodeT); if (S.explodeT) flyTo(DEF.t.clone().setY(48), fitDist(185), DEF.d); else resetView(); };
$('#tb-labels').onclick = () => { S.labels = !S.labels; $('#tb-labels').classList.toggle('on', S.labels); syncLabels(); };
$('#tb-rotate').onclick = () => { S.rotate = !S.rotate; controls.autoRotate = S.rotate; $('#tb-rotate').classList.toggle('on', S.rotate); };
$('#tb-reset').onclick = () => { S.dim = null; select(null); $$('[data-zone]').forEach(x => x.classList.remove('active')); resetView(); syncLabels(); };
$$('.modes button').forEach(b => (b.onclick = () => setMode(b.dataset.m)));
$('#lang').onclick = () => { S.lang = S.lang === 'en' ? 'ar' : 'en'; applyLang(); };

/* resize */
function resize() {
  const r = stage.getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  renderer.setSize(w, h, false);
  labelR.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
resize();

/* ───────────────────────── loop ───────────────────────── */
let prev = performance.now(), lastLive = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  if (tween) {
    tween.k = Math.min(1, tween.k + dt / tween.dur);
    const e = tween.k < 0.5 ? 4 * tween.k ** 3 : 1 - (-2 * tween.k + 2) ** 3 / 2;
    camera.position.lerpVectors(tween.p0, tween.p1, e);
    controls.target.lerpVectors(tween.t0, tween.t1, e);
    if (tween.k >= 1) tween = null;
  }
  if (hoverQ) {
    const id = pickAt(hoverQ[0], hoverQ[1]);
    hoverQ = null;
    if (id !== S.hover) { S.hover = id; syncLabels(); }
    renderer.domElement.style.cursor = id ? 'pointer' : '';
  }
  if (now - lastTick > 1000) { lastTick = now; simTick(now); }
  if (pending && now >= pending.due && !S.closureStart) { const evs = pending.events; pending = null; createReport(evs); }
  update(dt, now);
  if (now - lastHMI > 400) { lastHMI = now; drawHMI(); }
  if (now - lastLive > 250) {
    lastLive = now; updateLive();
    if (S.mode === 'optical' && S.sample.stage === 3) renderResults();
  }
  applyLook(now / 1000);
  controls.update();
  renderer.render(scene, camera);
  labelR.render(scene, camera);
  requestAnimationFrame(frame);
}

/* boot */
for (let i = 0; i < 40; i++) { S.hist.temp.push(27.4 + 0.3 * Math.sin(i / 6) + rnd(0.05)); S.hist.ec.push(820 + 8 * Math.sin(i / 5) + rnd(2)); }
camera.position.copy(DEF.t).addScaledVector(DEF.d, 360);
controls.target.copy(DEF.t);
$$('.modes button').forEach(b => b.classList.toggle('active', b.dataset.m === S.mode));
applyLang();
resetView(1.6);
drawHMI();
requestAnimationFrame(t0 => { prev = t0; requestAnimationFrame(frame); });
setTimeout(() => $('#loader').classList.add('gone'), 300);
window.__twin = { createReport, manualReport, scene, floor, grid, plumbing, sun, PT, S, setMode, select, startRun, setSeq, camera, controls };
