import * as THREE from '../vendor/three.module.js';
import * as Road from './road.js';

const PALETTE = [0x1b1d22, 0xd7d9dc, 0x8b9096, 0x2c4a7a, 0x7a1d22, 0x33363b, 0xb5b8bd, 0x3e5a45, 0xcfa23a];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function colorize(g, color) {
  g = g.toNonIndexed();
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, x, y, z, color) => colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const wheel = (r, x, y, z) => colorize(new THREE.CylinderGeometry(r, r, 0.26, 12).rotateZ(Math.PI / 2).translate(x, y, z), 0x0d0d0e);
function merge(list) {
  let n = 0; list.forEach((g) => (n += g.attributes.position.count));
  const out = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), color: new Float32Array(n * 3) };
  let o = 0;
  for (const g of list) { for (const k of ['position', 'normal', 'color']) out[k].set(g.attributes[k].array, o * 3); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.BufferAttribute(out[k], 3));
  return g;
}

const KINDS = {
  sedan: { len: 4.6, wid: 1.82, mass: 1500, circles: [-1.3, 0, 1.3] },
  suv: { len: 4.9, wid: 1.95, mass: 2100, circles: [-1.4, 0, 1.4] },
  bus: { len: 12, wid: 2.5, mass: 12000, circles: [-4.6, -2.3, 0, 2.3, 4.6] },
  truck: { len: 13, wid: 2.5, mass: 18000, circles: [-5, -2.5, 0, 2.5, 5] },
};

function build(kind, color) {
  const K = KINDS[kind], L = K.len, W = K.wid, parts = [], lights = [];
  const glass = 0x10151b;
  if (kind === 'sedan') {
    parts.push(box(W, 0.62, L, 0, 0.6, 0, color), box(1.52, 0.5, 2.3, 0, 1.14, 0.2, glass), box(1.5, 0.06, 2.0, 0, 1.41, 0.2, color));
    for (const x of [-0.86, 0.86]) for (const z of [-1.45, 1.45]) parts.push(wheel(0.33, x, 0.33, z));
  } else if (kind === 'suv') {
    parts.push(box(W, 0.78, L, 0, 0.78, 0, color), box(1.8, 0.62, 3.1, 0, 1.45, 0.45, glass), box(1.78, 0.06, 3.0, 0, 1.78, 0.45, color));
    for (const x of [-0.92, 0.92]) for (const z of [-1.55, 1.55]) parts.push(wheel(0.4, x, 0.4, z));
  } else if (kind === 'bus') {
    parts.push(box(W, 2.5, L, 0, 1.75, 0, 0xe6e8e4), box(W + 0.02, 0.95, L - 1.4, 0, 2.35, 0, glass), box(W + 0.03, 0.3, L + 0.02, 0, 1.3, 0, 0x2e9c3f), box(W - 0.2, 0.1, L - 0.4, 0, 3.05, 0, 0xcfd2cd));
    for (const x of [-1.1, 1.1]) for (const z of [-4, 3.3, 4.7]) parts.push(wheel(0.5, x, 0.5, z));
  } else {
    parts.push(box(2.4, 2.5, 2.5, 0, 1.6, -5.2, color), box(2.2, 1.0, 0.1, 0, 2.2, -6.5, glass), box(W, 3.0, 9.6, 0, 2.5, 1.6, 0xdadcdf), box(W - 0.3, 0.3, 10.5, 0, 0.55, 1.3, 0x2a2c30));
    for (const x of [-1.05, 1.05]) for (const z of [-5.2, 3.6, 5.0]) parts.push(wheel(0.5, x, 0.5, z));
  }
  const fz = -L / 2 - 0.01, rz = L / 2 + 0.01, y = kind === 'bus' || kind === 'truck' ? 0.9 : 0.62;
  for (const x of [-W * 0.36, W * 0.36]) { lights.push(box(0.4, 0.13, 0.05, x, y, fz, 0xffffff), box(0.4, 0.13, 0.05, x, y + (kind === 'sedan' ? 0.1 : 0.2), rz, 0xff1d1d)); }
  return { body: merge(parts), lights: merge(lights) };
}

export class Traffic {
  constructor(scene) {
    this.scene = scene; this.cars = []; this.cache = new Map(); this.count = 0; this.view = 1000;
    this.bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
    this.lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.tmp = {};
  }

  geo(kind, ci) {
    const k = kind + ci;
    if (!this.cache.has(k)) this.cache.set(k, build(kind, PALETTE[ci]));
    return this.cache.get(k);
  }

  setNight(n) { this.lightMat.color.setScalar(n > 0 ? 2.6 : 0.85); }

  setCount(n, ps) {
    this.count = n;
    while (this.cars.length > n) { const c = this.cars.pop(); this.scene.remove(c.obj); }
    while (this.cars.length < n) this.spawn(this.makeCar(), ps, true);
  }

  makeCar() {
    const r = Math.random(), kind = r < 0.55 ? 'sedan' : r < 0.8 ? 'suv' : r < 0.88 ? 'bus' : 'truck';
    const ci = Math.floor(Math.random() * PALETTE.length), g = this.geo(kind, ci);
    const obj = new THREE.Group(), body = new THREE.Mesh(g.body, this.bodyMat), li = new THREE.Mesh(g.lights, this.lightMat);
    body.castShadow = kind !== 'sedan'; obj.add(body, li); this.scene.add(obj);
    const K = KINDS[kind];
    return { kind, K, obj, s: 0, d: 0, speed: 20, want: 20, dir: 1, lane: 0, latV: 0, x: 0, z: 0, psi: 0, blocked: 0 };
  }

  spawn(c, ps, initial = false) {
    if (!this.cars.includes(c)) this.cars.push(c);
    const heavy = c.kind === 'bus' || c.kind === 'truck';
    for (let tries = 0; tries < 14; tries++) {
      c.dir = Math.random() < 0.65 ? 1 : -1;
      c.lane = heavy ? 2 : Math.floor(Math.random() * 3);
      c.want = c.dir > 0 ? (heavy ? 19 + Math.random() * 5 : [31 + Math.random() * 7, 25 + Math.random() * 6, 20 + Math.random() * 6][c.lane]) : 24 + Math.random() * 12;
      c.speed = c.want;
      c.s = initial ? ps - 60 + Math.random() * 760 : ps + 650 + Math.random() * 500;
      if (c.dir > 0 && !initial && Math.random() < 0.2) c.s = ps - 150 - Math.random() * 120;
      c.d = (c.dir > 0 ? 1 : -1) * Road.laneCenter(c.lane); c.latV = 0;
      if (Math.abs(c.s - ps) < 45) continue;
      if (this.cars.every((o) => o === c || o.dir !== c.dir || o.lane !== c.lane || Math.abs(o.s - c.s) > 45)) break;
    }
    this.place(c);
  }

  place(c) {
    const p = this.tmp; Road.roadPoint(c.s, c.d, p);
    c.x = p.x; c.z = p.z; c.psi = p.psi + (c.dir < 0 ? Math.PI : 0);
    c.obj.position.set(p.x, p.y, p.z); c.obj.rotation.y = -c.psi - c.latV * 0.01;
  }

  update(dt, ps, pd, pSpeed) {
    for (const c of this.cars) {
      // car following (and lane change when stuck behind someone slower)
      let target = c.want, gapMin = 1e9, leaderSpeed = 0;
      for (const o of this.cars) {
        if (o === c || o.dir !== c.dir || Math.abs(o.d - c.d) > 2.4) continue;
        const gap = (o.s - c.s) * c.dir - (c.K.len + o.K.len) / 2;
        if (gap > 0 && gap < gapMin) { gapMin = gap; leaderSpeed = o.speed; }
      }
      if (c.dir > 0 && Math.abs(pd - c.d) < 2.4) { const gap = ps - c.s - (c.K.len + 4.9) / 2; if (gap > 0 && gap < gapMin) { gapMin = gap; leaderSpeed = Math.max(pSpeed, 0); } }
      if (gapMin < 40) target = Math.min(target, leaderSpeed + (gapMin - 14) * 0.5);
      if (gapMin < 8) target = Math.min(target, leaderSpeed * 0.5);
      c.speed += clamp(target - c.speed, -8 * dt, 2.5 * dt);
      c.blocked = gapMin < 35 && c.speed < c.want - 2.5 ? c.blocked + dt : Math.max(0, c.blocked - dt);
      if (c.blocked > 3.5) {
        const nl = clamp(c.lane + (Math.random() < 0.5 ? -1 : 1), 0, 2), nd = (c.dir > 0 ? 1 : -1) * Road.laneCenter(nl);
        if (nl !== c.lane && this.cars.every((o) => o === c || o.dir !== c.dir || Math.abs(o.d - nd) > 2.4 || Math.abs(o.s - c.s) > 28)) c.lane = nl;
        c.blocked = 0;
      }
      c.s += c.dir * c.speed * dt;
      const laneD = (c.dir > 0 ? 1 : -1) * Road.laneCenter(c.lane);
      c.latV += ((laneD - c.d) * 6 - c.latV * 4) * dt; c.d += c.latV * dt;
      // recycle
      if (c.dir > 0 ? c.s < ps - 380 : c.s < ps - 520) this.spawn(c, ps);
      else if (c.s > ps + 1500) this.spawn(c, ps);
      this.place(c);
      c.obj.visible = Math.abs(c.s - ps) < this.view * 1.05;
    }
  }

  /** Circle based collision against the player vehicle. Returns impact speed (m/s). */
  collide(pl) {
    const L = pl.spec.wheelbase + pl.spec.ovF + pl.spec.ovR, rp = pl.spec.width * 0.47, offs = [-0.29 * L, 0, 0.29 * L];
    const sp = Math.sin(pl.psi), cp = Math.cos(pl.psi);
    const fwdP = [sp, -cp], rightP = [cp, sp];
    let hit = 0;
    for (const c of this.cars) {
      if (Math.abs(c.x - pl.x) > 16 || Math.abs(c.z - pl.z) > 16) continue;
      const fa = [Math.sin(c.psi), -Math.cos(c.psi)];
      for (const po of offs) {
        for (const ao of c.K.circles) {
          const px = pl.x + fwdP[0] * po, pz = pl.z + fwdP[1] * po, ax = c.x + fa[0] * ao, az = c.z + fa[1] * ao, ra = c.K.wid * 0.5;
          let nx = px - ax, nz = pz - az; const dist = Math.hypot(nx, nz), pen = rp + ra - dist;
          if (pen <= 0 || dist < 1e-4) continue;
          nx /= dist; nz /= dist;
          pl.x += nx * pen * 0.9; pl.z += nz * pen * 0.9;
          const vp = pl.worldVel(), va = [fa[0] * c.speed, fa[1] * c.speed];
          const vn = (vp.x - va[0]) * nx + (vp.z - va[1]) * nz;
          if (vn >= 0) continue;
          const mp = pl.spec.mass, ma = c.K.mass, j = (-(1 + 0.22) * vn) / (1 / mp + 1 / ma);
          pl.setWorldVel(vp.x + (j / mp) * nx, vp.z + (j / mp) * nz);
          const cx = ax + nx * ra - pl.x, cz = az + nz * ra - pl.z;
          const xr = cx * fwdP[0] + cz * fwdP[1], yr = cx * rightP[0] + cz * rightP[1];
          const Fx = j * (nx * fwdP[0] + nz * fwdP[1]), Fy = j * (nx * rightP[0] + nz * rightP[1]);
          pl.r += ((xr * Fy - yr * Fx) / pl.Iz) * 0.6;
          const dv = j / ma; // the other car is pushed the opposite way
          c.speed = Math.max(1, c.speed - dv * (nx * fa[0] + nz * fa[1]));
          const rn = roadRight(c); c.latV -= dv * (nx * rn[0] + nz * rn[1]);
          hit = Math.max(hit, -vn);
        }
      }
    }
    return hit;
  }
}

function roadRight(c) { const p = {}; Road.roadPoint(c.s, c.d, p); return [Math.cos(p.psi), Math.sin(p.psi)]; }
