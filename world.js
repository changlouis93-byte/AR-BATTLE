// 疊在鏡頭畫面上的 3D 世界：槍、無人機、光彈、爆炸
import * as THREE from './three.module.min.js';
import { applyLook, verticalFov } from './sense.js';
import { sfx } from './sound.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(65, 1, 0.05, 60);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 8, 4);
scene.add(sun);

export function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = verticalFov(w, h);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.15, ...o });
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
const INK = mat(0x1d2027), SUN = mat(0xffd21f), WHITE = mat(0xf4f4ef), RED = mat(0xf0362b), BLUE = mat(0x1769ff);

// ---- 玩家的槍 ----
const guns = { rifle: new THREE.Group(), cannon: new THREE.Group() };
{
  const g = guns.rifle;
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.075, 0.24), SUN), mesh(new THREE.BoxGeometry(0.056, 0.03, 0.16), INK, 0, -0.018, -0.02));
  const b = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 16), INK, 0, 0.008, -0.19); b.rotation.x = Math.PI / 2;
  const n = mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.035, 16), RED, 0, 0.008, -0.275); n.rotation.x = Math.PI / 2;
  const grip = mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), INK, 0, -0.08, 0.06); grip.rotation.x = -0.3;
  g.add(b, n, grip, mesh(new THREE.BoxGeometry(0.035, 0.09, 0.045), WHITE, 0, -0.07, -0.05), mesh(new THREE.BoxGeometry(0.012, 0.022, 0.05), INK, 0, 0.05, 0.02));
}
{
  const g = guns.cannon;
  const b = mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.34, 24), BLUE, 0, 0, -0.06); b.rotation.x = Math.PI / 2;
  g.add(b);
  for (const z of [-0.2, -0.08, 0.04]) { const r = mesh(new THREE.TorusGeometry(0.047, 0.009, 10, 28), WHITE, 0, 0, z); g.add(r); }
  const m = mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.01, 24), INK, 0, 0, -0.232); m.rotation.x = Math.PI / 2;
  const grip = mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), INK, 0, -0.085, 0.05); grip.rotation.x = -0.3;
  g.add(m, grip, mesh(new THREE.BoxGeometry(0.03, 0.04, 0.12), INK, 0, 0.055, 0.0));
}
const hand = new THREE.Group();
hand.add(guns.rifle, guns.cannon);
camera.add(hand);
let kick = 0, dip = 0;
export function showGun(name, on = true) {
  hand.visible = on;
  for (const k in guns) guns[k].visible = k === name;
}
export const dipGun = on => { dip = on ? 1 : 0; };

const beam = mesh(new THREE.CylinderGeometry(0.012, 0.004, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 0, depthWrite: false }));
beam.geometry.rotateX(Math.PI / 2);
camera.add(beam);
const flash = mesh(new THREE.IcosahedronGeometry(0.035, 0), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 0 }));
camera.add(flash);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), dir = new THREE.Vector3();

export function shootFx(name, dist = 14) {
  kick = name === 'cannon' ? 1.6 : 0.7;
  camera.updateMatrixWorld(true);
  v1.set(0, 0, -0.31); hand.localToWorld(v1); camera.worldToLocal(v1);
  v2.set(0, 0, -dist);
  beam.position.copy(v1).add(v2).multiplyScalar(0.5);
  beam.scale.set(name === 'cannon' ? 3 : 1, name === 'cannon' ? 3 : 1, v1.distanceTo(v2));
  beam.up.set(0, 1, 0);
  // camera 的子物件：用本地座標算方向
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), v2.clone().sub(v1).normalize());
  beam.material.color.set(name === 'cannon' ? 0x8fc0ff : 0xfff2a0);
  beam.material.opacity = 0.9;
  flash.position.copy(v1); flash.material.opacity = 1;
  flash.rotation.z = Math.random() * 6; flash.scale.setScalar(name === 'cannon' ? 2 : 1);
}

// ---- 無人機 ----
const KINDS = {
  scout: { hp: 28, r: 0.34, scale: 0.8, color: WHITE, speed: 0.55, every: 4.2, dmg: 8, pts: 100 },
  gunner: { hp: 56, r: 0.44, scale: 1.05, color: RED, speed: 0.3, every: 3.4, dmg: 12, pts: 200 },
  tank: { hp: 170, r: 0.7, scale: 1.7, color: BLUE, speed: 0.16, every: 2.8, dmg: 18, pts: 500 },
};
const body = new THREE.SphereGeometry(0.26, 28, 18), ringG = new THREE.TorusGeometry(0.15, 0.022, 8, 24);
const blade = new THREE.BoxGeometry(0.25, 0.006, 0.03), arm = new THREE.BoxGeometry(0.34, 0.035, 0.05);
const eyeG = new THREE.SphereGeometry(0.105, 20, 14), browG = new THREE.BoxGeometry(0.3, 0.06, 0.08), barrel = new THREE.CylinderGeometry(0.03, 0.03, 0.2, 12);

export function makeDrone(kind) {
  const k = KINDS[kind], g = new THREE.Group(), hull = k.color.clone();
  const shell = mesh(body, hull); shell.scale.set(1.1, 0.82, 1);
  g.add(shell);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffd21f });
  const socket = mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.07, 24), INK, 0, 0, 0.225); socket.rotation.x = Math.PI / 2;
  const eye = mesh(eyeG, eyeMat, 0, 0, 0.235); eye.scale.z = 0.5;
  const brow = mesh(browG, INK, 0, 0.12, 0.2); brow.rotation.x = 0.35;
  const gun = mesh(barrel, INK, 0, -0.2, 0.14); gun.rotation.x = Math.PI / 2;
  g.add(socket, eye, brow, gun);
  const blades = [];
  for (const s of [-1, 1]) for (const f of [-1, 1]) {
    const a = mesh(arm, INK, s * 0.31, 0.08, f * 0.14); a.rotation.y = -s * f * 0.5;
    const ring = mesh(ringG, hull, s * 0.47, 0.11, f * 0.23); ring.rotation.x = Math.PI / 2;
    const b = mesh(blade, INK, s * 0.47, 0.11, f * 0.23);
    blades.push(b); g.add(a, ring, b);
  }
  g.scale.setScalar(k.scale);
  return { g, kind, ...k, max: k.hp, hull, eyeMat, blades, hitT: 0 };
}

let drones = [], bolts = [], bits = [], onHurt = () => {}, level = 1;
const bitG = new THREE.TetrahedronGeometry(0.06), boltG = new THREE.IcosahedronGeometry(0.085, 1), haloG = new THREE.SphereGeometry(0.16, 14, 10);
const boltM = new THREE.MeshBasicMaterial({ color: 0xffffff }), haloM = new THREE.MeshBasicMaterial({ color: 0xf0362b, transparent: true, opacity: 0.45, depthWrite: false });

export const enemies = () => drones;
export const yawNow = () => { camera.getWorldDirection(dir); return Math.atan2(dir.x, -dir.z); };
export const incoming = () => bolts.map(b => Math.atan2(b.g.position.x, -b.g.position.z));

export function clearWorld() {
  for (const o of [...drones, ...bolts]) scene.remove(o.g);
  for (const b of bits) scene.remove(b.m);
  drones = []; bolts = []; bits = [];
}
export function setHurtHandler(f) { onHurt = f; }

export function spawn(kind, wave) {
  level = wave;
  const d = makeDrone(kind);
  const spread = Math.min(Math.PI, 0.6 + wave * 0.45); // 前幾波在正面，之後擴展到四周
  Object.assign(d, {
    az: yawNow() + (Math.random() * 2 - 1) * spread, h: -0.2 + Math.random() * 1.3, dist: 3.4 + Math.random() * 3,
    side: Math.random() < 0.5 ? -1 : 1, turnT: 1 + Math.random() * 2, t: Math.random() * 9, born: 0,
    fireT: 1.8 + Math.random() * d.every,
  });
  place(d);
  scene.add(d.g); drones.push(d);
}
function place(d) {
  const far = d.dist + (1 - Math.min(1, d.born / 0.7)) * 8;
  d.g.position.set(Math.sin(d.az) * far, d.h + Math.sin(d.t * 2.1) * 0.12, -Math.cos(d.az) * far);
  d.g.lookAt(0, 0, 0);
  d.g.rotateZ(-d.side * d.speed * 0.35);
}
function burst(pos, material, n) {
  for (let i = 0; i < n; i++) {
    const m = mesh(bitG, i % 3 ? material : SUN); m.position.copy(pos);
    const v = new THREE.Vector3().randomDirection().multiplyScalar(1 + Math.random() * 2.5);
    scene.add(m); bits.push({ m, v, life: 0.7 + Math.random() * 0.4 });
  }
}

// 從準心射出一條線；回傳打到什麼
export function shoot(dmg) {
  camera.getWorldDirection(dir);
  let best = null, near = 1e9;
  const test = (o, r) => {
    const along = o.g.position.dot(dir);
    if (along <= 0 || along > near) return;
    const off = Math.sqrt(Math.max(0, o.g.position.lengthSq() - along * along));
    if (off < r) { best = o; near = along; }
  };
  drones.forEach(d => test(d, d.r));
  bolts.forEach(b => test(b, 0.3));
  if (!best) return null;
  if (!best.kind) { removeBolt(best); burst(best.g.position, RED, 6); return { bolt: true, dist: near }; }
  best.hp -= dmg; best.hitT = 0.1;
  if (best.hp > 0) return { dist: near, dmg };
  burst(best.g.position, best.hull, best.kind === 'tank' ? 40 : 18);
  scene.remove(best.g); drones.splice(drones.indexOf(best), 1);
  sfx.boom();
  return { dist: near, dmg, kill: true, pts: best.pts };
}
function removeBolt(b) { scene.remove(b.g); bolts.splice(bolts.indexOf(b), 1); }

// ---- 選單上的展示 ----
const demo = makeDrone('gunner');
scene.add(demo.g);
export const showDemo = on => { demo.g.visible = on; };

export function step(dt, t, playing) {
  if (demo.g.visible) {
    camera.quaternion.identity();
    const wide = camera.aspect > 1;
    demo.g.position.set(wide ? 1.15 : 0.12, (wide ? 0.1 : 0.16) + Math.sin(t * 1.8) * 0.05, wide ? -2.4 : -2.1 / Math.min(1, camera.aspect * 1.35));
    demo.g.rotation.set(0.12, -0.45 + Math.sin(t * 0.7) * 0.35, 0.08);
    demo.blades.forEach(b => { b.rotation.y += dt * 22; });
  } else applyLook(camera);

  kick = Math.max(0, kick - dt * 7);
  const narrow = camera.aspect < 1;
  hand.position.lerp(v1.set(narrow ? 0.085 : 0.2, (narrow ? -0.16 : -0.14) - dip * 0.22, -0.42 + kick * 0.06), Math.min(1, dt * 14));
  hand.rotation.set(0.06 + kick * 0.12 - dip * 0.7, narrow ? 0.14 : 0.2, 0);
  beam.material.opacity = Math.max(0, beam.material.opacity - dt * 9);
  flash.material.opacity = Math.max(0, flash.material.opacity - dt * 14);
  beam.visible = beam.material.opacity > 0; flash.visible = flash.material.opacity > 0;

  if (playing) {
    for (const d of drones) {
      d.t += dt; d.born += dt; d.turnT -= dt; d.hitT -= dt;
      if (d.turnT < 0) { d.side *= -1; d.turnT = 1 + Math.random() * 2.5; }
      d.az += d.side * d.speed * dt;
      place(d);
      d.blades.forEach(b => { b.rotation.y += dt * 30; });
      d.hull.emissive.set(d.hitT > 0 ? 0xffffff : 0);
      d.fireT -= dt;
      d.eyeMat.color.set(d.fireT < 0.6 && Math.floor(d.fireT * 12) % 2 ? 0xffffff : d.fireT < 0.6 ? 0xff2010 : 0xffd21f); // 開火前眼睛閃爍
      if (d.fireT < 0) {
        d.fireT = d.every * Math.max(0.55, 1 - level * 0.04) * (0.8 + Math.random() * 0.5);
        const g = new THREE.Group(); g.add(mesh(boltG, boltM), mesh(haloG, haloM));
        g.position.copy(d.g.position); scene.add(g);
        bolts.push({ g, dmg: d.dmg, v: Math.min(5.2, 2.6 + level * 0.18) });
        sfx.enemy();
      }
    }
    for (const b of [...bolts]) {
      const L = b.g.position.length();
      b.g.position.multiplyScalar(Math.max(0, L - b.v * dt) / L);
      if (L < 0.5) { removeBolt(b); onHurt(b.dmg); }
    }
  }
  for (const b of [...bits]) {
    b.life -= dt; b.v.y -= 4 * dt;
    b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 9; b.m.rotation.y += dt * 7;
    b.m.scale.setScalar(Math.max(0.01, b.life));
    if (b.life <= 0) { scene.remove(b.m); bits.splice(bits.indexOf(b), 1); }
  }
  renderer.render(scene, camera);
}
resize();
