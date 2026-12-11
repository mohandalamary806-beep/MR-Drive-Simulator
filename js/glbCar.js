import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { makeScreens } from './carModel.js';

// Loads a real car model (glTF) and turns it into the same API the procedural cars expose:
// spinning/steering wheels, rotating steering wheel, recolourable paint, head/tail lights and a live cluster.
// Model credit: "BMW M5 CS (F90)" by fvrenbld (CC-BY-4.0) https://sketchfab.com/3d-models/bmw-m5-cs-f90-8f74fb3420e24213aaeea33dc99450a3

const V = THREE.Vector3;
// The model must be +X forward, +Y up, +Z right. Its units and origin don't matter: prepare() rescales it to the
// car's real length and puts the wheelbase centre on the origin with the tyres on the ground.
// Part names refer to *material* names inside m5.glb (its node names are just Object_N).
const MODEL = {
  paintMat: /^DoorColor/i,
  glassMat: /^Windowrf/i,
  lensMat: /^Miscb1Mtl/i,              // head and tail light covers share one material
  headMat: /^Misca0021/i,              // daytime running lights
  tailMat: /^(Miscb20051|Brakelight)/i,
  tyreMat: /^Meshestires/i,
  spinMat: /^(Meshes|Miscdoorr|Hubrr|Hubrf0011)/i, // only the triangles inside a wheel cylinder spin
  steerMat: /^Steeringwheel00[123]1/i,
  roofMat: /^Bodyshell/i,
  hide: /^(Minion|VehicleMobilePhone|Meshpart)/i, // dashboard toy + phone holder that block the driver's view
  phoneMat: /^(LicensePlate1|Part\d)/i,           // the phone body is mixed into these materials, so it is cut out by position
};
const PHONE = { min: new V(0.42, 0.93, -0.32), max: new V(0.6, 1.2, -0.17) };
// Steering wheel hub, in metres after normalisation.
const STEER = { c: new V(0.29, 0.816, -0.392), tilt: 22 * Math.PI / 180 };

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

export async function loadGlbCar(url, length, onProgress) {
  const gltf = await new GLTFLoader().loadAsync(url, (e) => { if (onProgress && e.total) onProgress(e.loaded / e.total); });
  return prepare(gltf.scene, length);
}

function tune(mat) {
  const name = mat.name || '';
  if (MODEL.paintMat.test(name)) { mat.metalness = 0.55; mat.roughness = 0.28; }
  else if (MODEL.glassMat.test(name)) { mat.color.setHex(0x0b1219); mat.opacity = 0.6; mat.transparent = true; mat.depthWrite = false; mat.roughness = 0.05; }
  else if (MODEL.roofMat.test(name)) { mat.color.setHex(0x101114); mat.roughness = 0.35; mat.metalness = 0.3; }
  else if (MODEL.headMat.test(name)) mat.color.setHex(0xd9b84a);
  else if (mat.color.r + mat.color.g + mat.color.b < 0.01) mat.color.setHex(0x141519); // textures are missing: lift pure black so shapes stay readable
}

function prepare(scene, length) {
  scene.updateMatrixWorld(true);
  const meshes = []; scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  new Set(meshes.map((m) => m.material)).forEach(tune);

  // normalise scale and origin
  const parts = meshes.map((m) => ({ name: m.name, mat: m.material, g: bake(m) }));
  const all = new THREE.Box3(), tyres = new THREE.Box3(), p = new V();
  for (const { g, mat } of parts) {
    const pos = g.attributes.position, idx = g.index.array;
    for (let i = 0; i < idx.length; i++) { all.expandByPoint(p.fromBufferAttribute(pos, idx[i])); if (MODEL.tyreMat.test(mat.name)) tyres.expandByPoint(p); }
  }
  const ref = tyres.isEmpty() ? all : tyres, mid = ref.getCenter(new V());
  const k = length / (all.max.x - all.min.x);
  const norm = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -ref.min.y, -mid.z));
  parts.forEach(({ g }) => g.applyMatrix4(norm));

  // wheel centres from the tyres, one box per corner: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right
  const quad = (x, z) => (x > 0 ? 0 : 2) + (z > 0 ? 1 : 0);
  const boxes = [0, 1, 2, 3].map(() => new THREE.Box3());
  for (const { g, mat } of parts) {
    if (!MODEL.tyreMat.test(mat.name)) continue;
    const pos = g.attributes.position, idx = g.index.array;
    for (let i = 0; i < idx.length; i++) { p.fromBufferAttribute(pos, idx[i]); boxes[quad(p.x, p.z)].expandByPoint(p); }
  }
  const centers = boxes.map((b) => b.getCenter(new V()));
  const radius = (boxes[0].max.y - boxes[0].min.y) / 2, halfW = (boxes[0].max.z - boxes[0].min.z) / 2;
  const wheelOf = (x, y, z) => {
    const i = quad(x, z), c = centers[i];
    return Math.hypot(x - c.x, y - c.y) <= radius * 1.02 && Math.abs(z - c.z) <= halfW * 1.25 ? i : -1;
  };

  const tpl = new THREE.Group(); tpl.name = 'm5';
  const body = new THREE.Group(); body.name = 'body';
  const steerParts = [], spinParts = [[], [], [], []];
  const paintMats = new Set(), headMats = new Set(), tailMats = new Set();
  let headLens = null, tailLens = null;

  for (const { name, mat, g: geo0 } of parts) {
    const mname = mat.name || '';
    if (MODEL.hide.test(mname)) continue;
    let g = geo0;
    if (MODEL.phoneMat.test(mname)) {
      g = partition(geo0, 1, (x, y, z) => (x > PHONE.min.x && x < PHONE.max.x && y > PHONE.min.y && y < PHONE.max.y && z > PHONE.min.z && z < PHONE.max.z ? 0 : -1))[0];
      if (!g) continue;
    }
    const mk = (geo, material, parent, list) => { const o = new THREE.Mesh(geo, material); o.name = name; o.castShadow = !MODEL.glassMat.test(mname); if (list) list.push(o); if (parent) parent.add(o); };
    if (MODEL.paintMat.test(mname)) paintMats.add(mat);
    if (MODEL.headMat.test(mname)) headMats.add(mat);
    if (MODEL.tailMat.test(mname)) tailMats.add(mat);
    if (MODEL.steerMat.test(mname)) { mk(g, mat, null, steerParts); continue; }
    if (MODEL.lensMat.test(mname)) {
      if (!headLens) {
        headLens = mat.clone(); headLens.color.setHex(0xdfe8f0); headLens.opacity = 0.35; headLens.depthWrite = false;
        tailLens = mat.clone(); tailLens.color.setHex(0x8c0d0a); tailLens.opacity = 0.85;
        headMats.add(headLens); tailMats.add(tailLens);
      }
      const [rest, front, rear] = partition(g, 2, (x) => (x > 1.6 ? 0 : x < -1.6 ? 1 : -1));
      if (rest) mk(rest, mat, body);
      if (front) mk(front, headLens, body);
      if (rear) mk(rear, tailLens, body);
      continue;
    }
    if (MODEL.spinMat.test(mname)) {
      const [rest, ...wheelGeos] = partition(g, 4, wheelOf);
      if (rest) mk(rest, mat, body);
      wheelGeos.forEach((geo, i) => { if (geo) mk(geo, mat, null, spinParts[i]); });
      continue;
    }
    mk(g, mat, body);
  }

  centers.forEach((c, i) => {
    const pivot = new THREE.Group(); pivot.name = 'wheel' + i; pivot.position.copy(c);
    const spin = new THREE.Group(); spin.name = 'spin' + i; pivot.add(spin);
    spinParts[i].forEach((o) => { o.position.copy(c).negate(); spin.add(o); });
    body.add(pivot);
  });
  const steer = new THREE.Group(); steer.name = 'steer'; steer.position.copy(STEER.c);
  steerParts.forEach((o) => { o.position.copy(STEER.c).negate(); steer.add(o); });
  body.add(steer);
  tpl.add(body);
  const steerAxis = new V(-Math.cos(STEER.tilt), Math.sin(STEER.tilt), 0);
  tpl.userData = { paintMats, headMats, tailMats, steerAxis };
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
  model.rotation.y = Math.PI / 2; // +X (model front) -> -Z (game front)
  tilt.add(model);
  const ud = tpl.userData;
  const wheels = [0, 1, 2, 3].map((i) => ({ pivot: model.getObjectByName('wheel' + i), spin: model.getObjectByName('spin' + i), front: i < 2 }));
  const steerObj = model.getObjectByName('steer');
  // per-car copies of materials we recolour so a rebuild never leaks state
  const paints = [];
  model.traverse((o) => { if (o.isMesh && ud.paintMats.has(o.material)) { if (!o.userData.paint) { o.material = o.material.clone(); } paints.push(o.material); } });
  const glassMeshes = []; model.traverse((o) => { if (o.isMesh && MODEL.glassMat.test(o.material.name)) glassMeshes.push(o); });
  const eye = new V(-0.39, 1.09, 0.3);
  const spots = [];
  for (const sd of [-1, 1]) {
    const sp = new THREE.SpotLight(0xfff3dc, 0, 140, 0.5, 0.6, 1.2); sp.position.set(sd * 0.62, 0.7, -2.3); tilt.add(sp);
    const tg = new THREE.Object3D(); tg.position.set(sd * 0.62, 0.2, -30); tilt.add(tg); sp.target = tg; spots.push(sp);
  }
  const scr = makeScreens(spec);
  const interiorGroup = new THREE.Group(); tilt.add(interiorGroup);
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.385, 0.128), new THREE.MeshBasicMaterial({ map: scr.cluster, toneMapped: false }));
  cluster.position.set(-0.39, 0.955, -0.455); cluster.rotation.x = -0.34; interiorGroup.add(cluster);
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
