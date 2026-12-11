import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { makeScreens } from './carModel.js';

// Loads the bundled M5 glTF and exposes the same car API as the procedural model:
// animated wheels, recolourable paint, head/tail lights and a live instrument cluster.
// Model credit: "2018 Bmw M5 F90" by Res1n (CC-BY-4.0) https://sketchfab.com/3d-models/2018-bmw-m5-f90-5478e978bd634337adc8e3dc413fbfa3

const V = THREE.Vector3;
// The bundled M5 asset is exported at a different scale and with a large world offset.
// prepare() recentres it, places its wheels on y=0 and scales its length to the physics car.
// After GLTFLoader applies the asset's scene transform, its axes are already +X forward,
// +Y up and +Z across the car.
const RAW = {
  targetLength: 4.95,
  wheelMidX: 0,
  midZ: 0,
  hide: /ENGINEBLOCK|FUELTANK|undercarriage|gauge_emissive_001/i,
  wheelNode: /Meshestires|Meshesrotor|Hubrf|Hubrr|Brake_Disk/i,
  caliperNode: /Brake_Caliper|Caliper/i,
  glassMat: /Window|Glass/i,
  paintMat: /Bodyshell|Bonnet|Boot|DoorColor/i,
  headMat: /Indicatorrf|Headlight|FrontLight/i,
  tailMat: /Brakelight|RearTail|RearLight/i,
};

function ensureIndexed(g) {
  if (g.index) return g;
  const n = g.attributes.position.count, a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  g.setIndex(new THREE.BufferAttribute(a, 1));
  return g;
}
function bake(mesh, normalizeMatrix) {
  const g = ensureIndexed(mesh.geometry.clone());
  g.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
  // Convert the source asset's offset / oversized coordinates into the game car's local space.
  g.applyMatrix4(normalizeMatrix);
  g.computeVertexNormals();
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

  // This GLB was exported with its car around Z=-50 and roughly four times too large.
  // Normalize the whole scene using its actual transformed bounds instead of assuming
  // the coordinates/names from a different M5 export.
  const sourceBounds = new THREE.Box3().setFromObject(scene);
  const sourceSize = sourceBounds.getSize(new V());
  if (!Number.isFinite(sourceSize.x) || sourceSize.x < 1 || sourceSize.y < 0.5 || sourceSize.z < 1) {
    throw new Error('The BMW model has invalid dimensions.');
  }
  const sourceCenter = sourceBounds.getCenter(new V());
  const scale = RAW.targetLength / sourceSize.x;
  const translate = new THREE.Matrix4().makeTranslation(-sourceCenter.x, -sourceBounds.min.y, -sourceCenter.z);
  const normalizeMatrix = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(translate);
  const quad = (x, _y, z) => (x > RAW.wheelMidX ? 0 : 2) + (z > RAW.midZ ? 1 : 0);

  const tpl = new THREE.Group(); tpl.name = 'm5';
  const body = new THREE.Group(); body.name = 'body';
  const spinParts = [[], [], [], []], calParts = [[], [], [], []];
  const glass = [], paintMats = new Set(), headMats = new Set(), tailMats = new Set();
  const meshes = []; scene.traverse((o) => { if (o.isMesh) meshes.push(o); });

  for (const m of meshes) {
    const label = m.name + '|' + (m.material && m.material.name);
    if (RAW.hide.test(label)) continue;
    const mat = m.material, mname = (mat && mat.name) || '';
    if (RAW.paintMat.test(mname)) paintMats.add(mat);
    if (RAW.headMat.test(mname)) headMats.add(mat);
    if (RAW.tailMat.test(mname)) tailMats.add(mat);
    const g = bake(m, normalizeMatrix);
    const mk = (geo, parent, list) => { const o = new THREE.Mesh(geo, mat); o.name = m.name; o.castShadow = !RAW.glassMat.test(mname); if (list) list.push(o); if (parent) parent.add(o); return o; };
    if (RAW.wheelNode.test(label) || RAW.caliperNode.test(label)) {
      const isCal = RAW.caliperNode.test(label), parts = partition(g, 4, (x, y, z) => quad(x, y, z));
      parts.slice(1).forEach((geo, i) => { if (geo) mk(geo, null, (isCal ? calParts : spinParts)[i]); });
      continue;
    }
    // The bundled asset merges several interior pieces under generic Object_* names;
    // keep those meshes intact rather than cutting the steering wheel using stale coordinates.
    mk(g, body, RAW.glassMat.test(mname) ? glass : null);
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
  tpl.add(body);
  tpl.userData = { glass, paintMats, headMats, tailMats, centers };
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
  // per-car copies of materials we recolour so a rebuild never leaks state
  const paints = [];
  model.traverse((o) => { if (o.isMesh && ud.paintMats.has(o.material)) { if (!o.userData.paint) { o.material = o.material.clone(); } paints.push(o.material); } });
  const glassMeshes = []; model.traverse((o) => { if (o.isMesh && RAW.glassMat.test((o.material && o.material.name) || '')) glassMeshes.push(o); });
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
      const k = brake > 0.05 ? 3.2 : tl ? 1.2 : 0.2;
      tailMats.forEach((m) => emissive(m, k, 0xff2a1a));
    },
    dispose() { paints.forEach((m) => m.dispose()); },
  };
  api.setView(true); api.setColor(colorHex);
  return api;
}
