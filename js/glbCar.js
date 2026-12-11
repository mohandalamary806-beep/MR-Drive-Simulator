import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { makeScreens } from './carModel.js';

// Loads a real car model (glTF) and turns it into the same API the procedural cars expose:
// spinning/steering wheels, rotating steering wheel, recolourable paint, head/tail lights and a live cluster.
// Model credit: "2018 BMW M5 (F90)" by OUTPISTON (CC BY-NC-SA 4.0) https://sketchfab.com/3d-models/2018-bmw-m5-f90-7e76fd2d8b6d4d29b3da2b87936f826d

const V = THREE.Vector3;
// m5.glb is Y-up, in metres, nose towards +Z and the driver on +X. prepare() turns it into the frame used below
// (+X forward, +Y up, +Z right), rescales it to the car's real length and puts the wheelbase centre on the origin
// with the tyres on the ground. Parts are found by *material* name (its node names are just Object_N).
const MODEL = {
  paintMat: /_ext$/,                    // body panels: a white texture, so a colour multiply recolours it
  glassMat: /_windows$/,                // windows and light covers
  lightMat: /_lights$/,                 // head + tail lights (one atlas, split by position)
  tyreMat: /_tyre$/,
  spinMat: /_(tyre|wheel|rotor)$/,      // everything that rolls with the wheel
  caliperMat: /_misc$/,                 // only the triangles inside a wheel are calipers
  steerNode: 'Object_138',              // the steering wheel
};
const STEER_TILT = 18 * Math.PI / 180;  // steering column angle
const ENDS = 1.9;                       // |x| beyond this is a head/tail light or light cover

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

function prepare(scene, length) {
  scene.updateMatrixWorld(true);
  const meshes = []; scene.traverse((o) => { if (o.isMesh) meshes.push(o); });

  // bake every mesh into one frame: file (x, y, z) -> (z, y, -x), i.e. nose +Z -> +X and the right side -X -> +Z
  const turn = new THREE.Matrix4().makeRotationY(Math.PI / 2);
  const parts = meshes.map((m) => ({ name: m.name, mat: m.material, g: bake(m).applyMatrix4(turn) }));

  // scale and origin from the tyres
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
  const insideWheel = (x, y, z) => {
    const i = quad(x, z), c = centers[i];
    return Math.hypot(x - c.x, y - c.y) <= radius * 1.02 && Math.abs(z - c.z) <= halfW * 1.6 ? i : -1;
  };

  // materials: tune what the file got wrong for a game
  const tune = (mat) => {
    const name = mat.name || '';
    if (MODEL.paintMat.test(name)) { mat.metalness = 0.4; mat.roughness = 0.22; }
    else if (MODEL.glassMat.test(name)) { mat.transmission = 0; mat.color.setHex(0x0b1219); mat.opacity = 0.5; mat.transparent = true; mat.depthWrite = false; mat.roughness = 0.05; }
  };
  new Set(parts.map((q) => q.mat)).forEach(tune);

  const tpl = new THREE.Group(); tpl.name = 'm5';
  const body = new THREE.Group(); body.name = 'body';
  const steerParts = [], spinParts = [[], [], [], []], calParts = [[], [], [], []];
  const paintMats = new Set(), headMats = new Set(), tailMats = new Set();
  let headLights = null, tailLights = null, clearLens = null;

  for (const { name, mat, g } of parts) {
    const mname = mat.name || '';
    const mk = (geo, material, parent, list) => { const o = new THREE.Mesh(geo, material); o.name = name; o.castShadow = !MODEL.glassMat.test(mname); if (list) list.push(o); if (parent) parent.add(o); return o; };
    if (name === MODEL.steerNode) { mk(g, mat, null, steerParts); continue; }
    if (MODEL.paintMat.test(mname)) paintMats.add(mat);

    if (MODEL.spinMat.test(mname)) { // each wheel part sits on exactly one corner
      partition(g, 4, (x, _y, z) => quad(x, z)).slice(1).forEach((geo, i) => { if (geo) mk(geo, mat, null, spinParts[i]); });
      continue;
    }
    if (MODEL.caliperMat.test(mname)) {
      const [rest, ...cal] = partition(g, 4, insideWheel);
      if (rest) mk(rest, mat, body);
      cal.forEach((geo, i) => { if (geo) mk(geo, mat, null, calParts[i]); });
      continue;
    }
    if (MODEL.lightMat.test(mname)) { // head lights at the nose, tail lights at the back, the rest stays as it is
      if (!headLights) {
        headLights = mat.clone(); tailLights = mat.clone();
        for (const m of [headLights, tailLights]) m.emissiveMap = m.map;
        headMats.add(headLights); tailMats.add(tailLights);
      }
      const [rest, head, tail] = partition(g, 2, (x) => (x > ENDS ? 0 : x < -ENDS ? 1 : -1));
      if (rest) mk(rest, mat, body);
      if (head) mk(head, headLights, body);
      if (tail) mk(tail, tailLights, body);
      continue;
    }
    if (MODEL.glassMat.test(mname)) { // light covers stay almost clear so the lamps behind them show
      if (!clearLens) { clearLens = mat.clone(); clearLens.color.setHex(0xdfe8f0); clearLens.opacity = 0.16; }
      const [win, lens] = partition(g, 1, (x) => (Math.abs(x) > ENDS ? 0 : -1));
      if (win) mk(win, mat, body);
      if (lens) mk(lens, clearLens, body);
      continue;
    }
    mk(g, mat, body);
  }

  centers.forEach((c, i) => {
    const pivot = new THREE.Group(); pivot.name = 'wheel' + i; pivot.position.copy(c);
    const spin = new THREE.Group(); spin.name = 'spin' + i; pivot.add(spin);
    spinParts[i].forEach((o) => { o.position.copy(c).negate(); spin.add(o); });
    calParts[i].forEach((o) => { o.position.copy(c).negate(); pivot.add(o); });
    body.add(pivot);
  });
  const steerBox = new THREE.Box3(); steerParts.forEach((o) => { o.geometry.computeBoundingBox(); steerBox.union(o.geometry.boundingBox); });
  const hub = steerBox.getCenter(new V());
  const steer = new THREE.Group(); steer.name = 'steer'; steer.position.copy(hub);
  steerParts.forEach((o) => { o.position.copy(hub).negate(); steer.add(o); });
  body.add(steer);
  tpl.add(body);
  const steerAxis = new V(-Math.cos(STEER_TILT), Math.sin(STEER_TILT), 0);
  tpl.userData = { paintMats, headMats, tailMats, steerAxis, hub };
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
    setColor(hex) { paints.forEach((m) => { m.color.setHex(hex); m.needsUpdate = true; }); },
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
