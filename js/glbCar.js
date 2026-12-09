import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { makeScreens } from './carModel.js';

// Loads a real car model (glTF) and turns it into the same API the procedural cars expose:
// spinning/steering wheels, rotating steering wheel, recolourable paint, head/tail lights and a live cluster.
// Model credit: "2018 Bmw M5 F90" by Res1n (CC-BY-4.0) https://sketchfab.com/3d-models/2018-bmw-m5-f90-5478e978bd634337adc8e3dc413fbfa3

const V = THREE.Vector3;
// Everything below is expressed in the *raw* model space of 2018_bmw_m5_f90.glb: +X forward, +Y up, +Z right.
const RAW = {
  wheelMidX: 0.105, midZ: 0.03,
  steer: { c: new V(0.38, 0.92, -0.37), tilt: 20 * Math.PI / 180, R: 0.2, back: -0.075, front: 0.045 },
  hide: /ENGINE|M_Engine|undercarriage|gauge_emissive_001/i,
  wheelNode: /EXT_Tyre|M_Rim_|M_RimBadge|rimsiulver|Rim_Blurred_0|Brake_Disk/i,
  caliperNode: /Brake_Caliper/i,
  glassMat: /EXt_GLASS/i,
  paintMat: /^Carpaint$/i,
  headMat: /LightEmissive|blinkerfront/i,
  tailMat: /^(reartail|rearred|reargfs|redg)$/i,
};

function ensureIndexed(g) {
  if (g.index) return g;
  const n = g.attributes.position.count, a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  g.setIndex(new THREE.BufferAttribute(a, 1));
  return g;
}
function bake(mesh) {
  const g = ensureIndexed(mesh.geometry.clone());
  g.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
  return g;
}
/** Splits an indexed geometry into sub-geometries sharing the vertex buffers. classify() returns -1 (keep) or a bucket id. */
function partition(g, n, classify) {
  const pos = g.attributes.position, idx = g.index.array, buckets = Array.from({ length: n + 1 }, () => []);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const k = classify((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3);
    buckets[k + 1].push(a, b, c);
  }
  return buckets.map((arr) => {
    if (!arr.length) return null;
    const sub = new THREE.BufferGeometry();
    for (const name in g.attributes) sub.setAttribute(name, g.attributes[name]);
    sub.setIndex(new THREE.Uint32BufferAttribute(arr, 1));
    return sub;
  });
}

export async function loadGlbCar(url, onProgress) {
  const gltf = await new GLTFLoader().loadAsync(url, (e) => { if (onProgress && e.total) onProgress(e.loaded / e.total); });
  return prepare(gltf.scene);
}

function prepare(scene) {
  scene.updateMatrixWorld(true);
  const S = RAW.steer, n = new V(-Math.cos(S.tilt), Math.sin(S.tilt), 0);
  const inSteer = (x, y, z) => {
    const dx = x - S.c.x, dy = y - S.c.y, dz = z - S.c.z, along = dx * n.x + dy * n.y + dz * n.z;
    if (along < S.back || along > S.front) return false;
    return dx * dx + dy * dy + dz * dz - along * along < S.R * S.R;
  };
  const quad = (x, _y, z) => (x > RAW.wheelMidX ? 0 : 2) + (z > RAW.midZ ? 1 : 0);

  const tpl = new THREE.Group(); tpl.name = 'm5';
  const body = new THREE.Group(); body.name = 'body';
  const steerParts = [], spinParts = [[], [], [], []], calParts = [[], [], [], []];
  const glass = [], paintMats = new Set(), headMats = new Set(), tailMats = new Set();
  const meshes = []; scene.traverse((o) => { if (o.isMesh) meshes.push(o); });

  for (const m of meshes) {
    const label = m.name + '|' + (m.material && m.material.name);
    if (RAW.hide.test(label)) continue;
    const mat = m.material, mname = (mat && mat.name) || '';
    if (RAW.paintMat.test(mname)) paintMats.add(mat);
    if (RAW.headMat.test(mname)) headMats.add(mat);
    if (RAW.tailMat.test(mname)) tailMats.add(mat);
    const g = bake(m);
    const mk = (geo, parent, list) => { const o = new THREE.Mesh(geo, mat); o.name = m.name; o.castShadow = !RAW.glassMat.test(mname); if (list) list.push(o); if (parent) parent.add(o); return o; };
    if (RAW.wheelNode.test(m.name) || RAW.caliperNode.test(m.name)) {
      const isCal = RAW.caliperNode.test(m.name), parts = partition(g, 4, (x, y, z) => quad(x, y, z));
      parts.slice(1).forEach((geo, i) => { if (geo) mk(geo, null, (isCal ? calParts : spinParts)[i]); });
      continue;
    }
    const parts = partition(g, 1, (x, y, z) => (inSteer(x, y, z) ? 0 : -1));
    if (parts[0]) mk(parts[0], body, RAW.glassMat.test(mname) ? glass : null);          // everything that is not the steering wheel
    if (parts[1]) mk(parts[1], null, steerParts);                                          // steering wheel parts
  }

  // wheel centres from the tyres' bounding boxes
  const centers = spinParts.map((list) => { const b = new THREE.Box3(), p = new V(); list.forEach((o) => { const pos = o.geometry.attributes.position, idx = o.geometry.index.array; for (let i = 0; i < idx.length; i++) b.expandByPoint(p.fromBufferAttribute(pos, idx[i])); }); return b.getCenter(new V()); });
  centers.forEach((c, i) => {
    const pivot = new THREE.Group(); pivot.name = 'wheel' + i; pivot.position.copy(c);
    const spin = new THREE.Group(); spin.name = 'spin' + i; pivot.add(spin);
    spinParts[i].forEach((o) => { o.position.copy(c).negate(); spin.add(o); });
    calParts[i].forEach((o) => { o.position.copy(c).negate(); pivot.add(o); });
    body.add(pivot);
  });
  const steer = new THREE.Group(); steer.name = 'steer'; steer.position.copy(S.c);
  steerParts.forEach((o) => { o.position.copy(S.c).negate(); steer.add(o); });
  body.add(steer);
  tpl.add(body);
  tpl.userData = { glass, paintMats, headMats, tailMats, steerAxis: n, centers };
  return tpl;
}

function emissive(mat, intensity, color = 0xffffff) {
  if (!mat.emissiveMap && mat.map) mat.emissiveMap = mat.map;
  mat.emissive.setHex(color); mat.emissiveIntensity = intensity; mat.needsUpdate = false;
}

/** Same API as carModel.buildCar(): root/tilt/wheels/eye/setView/setColor/setHeadlights/updateScreens/animate. */
export function buildGlbCar(spec, tpl, colorHex) {
  const root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
  const model = tpl.clone(true);
  model.rotation.y = Math.PI / 2; model.position.set(0, -0.015, 0.105); // +X (model front) -> -Z (game front), wheelbase centre on the origin
  tilt.add(model);
  const ud = tpl.userData;
  const wheels = [0, 1, 2, 3].map((i) => ({ pivot: model.getObjectByName('wheel' + i), spin: model.getObjectByName('spin' + i), front: i < 2 }));
  const steerObj = model.getObjectByName('steer');
  // per-car copies of materials we recolour so a rebuild never leaks state
  const paints = [];
  model.traverse((o) => { if (o.isMesh && ud.paintMats.has(o.material)) { if (!o.userData.paint) { o.material = o.material.clone(); } paints.push(o.material); } });
  const glassMeshes = []; model.traverse((o) => { if (o.isMesh && /EXt_GLASS/i.test(o.material.name)) glassMeshes.push(o); });
  const eye = new V(-0.37, 1.09, 0.3);
  const spots = [];
  for (const sd of [-1, 1]) {
    const sp = new THREE.SpotLight(0xfff3dc, 0, 140, 0.5, 0.6, 1.2); sp.position.set(sd * 0.62, 0.7, -2.3); tilt.add(sp);
    const tg = new THREE.Object3D(); tg.position.set(sd * 0.62, 0.2, -30); tilt.add(tg); sp.target = tg; spots.push(sp);
  }
  const scr = makeScreens(spec);
  const interiorGroup = new THREE.Group(); tilt.add(interiorGroup);
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.385, 0.128), new THREE.MeshBasicMaterial({ map: scr.cluster, toneMapped: false }));
  cluster.position.set(-0.37, 0.955, -0.455); cluster.rotation.x = -0.34; interiorGroup.add(cluster);
  const headMats = [...ud.headMats], tailMats = [...ud.tailMats];
  const api = {
    root, tilt, wheels, eye, spots, spec, paint: paints[0], isGlb: true,
    setView(isInterior) { glassMeshes.forEach((m) => (m.visible = !isInterior)); interiorGroup.visible = isInterior; },
    setColor(hex) { paints.forEach((m) => { m.map = null; m.color.setHex(hex); m.needsUpdate = true; }); },
    setHeadlights(on) { headMats.forEach((m) => emissive(m, on ? 1.6 : 0.25)); spots.forEach((p) => (p.intensity = on ? 90 : 0)); },
    updateScreens(d, full) { scr.draw(d); },
    animate(dt, veh, brake, reverse, tl) {
      wheels.forEach((w, i) => { if (!w.spin) return; w.spin.rotation.z -= veh.omega[i] * dt; if (w.front) w.pivot.rotation.y = -veh.steer; });
      if (steerObj) steerObj.quaternion.setFromAxisAngle(ud.steerAxis, -veh.steer * 11);
      const k = brake > 0.05 ? 3.2 : tl ? 1.2 : 0.2;
      tailMats.forEach((m) => emissive(m, k, 0xff2a1a));
    },
    dispose() { paints.forEach((m) => m.dispose()); },
  };
  api.setView(true); api.setColor(colorHex);
  return api;
}
