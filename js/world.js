import * as THREE from '../vendor/three.module.js';
import * as Road from './road.js';
import { RGBELoader } from '../vendor/addons/RGBELoader.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { mergeGeometries } from '../vendor/addons/BufferGeometryUtils.js';

export const QUALITY = {
  low: { pr: 1, shadows: false, shadowMap: 1024, view: 700, trees: 22, buildings: 3 },
  medium: { pr: 1.25, shadows: true, shadowMap: 1024, view: 1000, trees: 40, buildings: 4 },
  high: { pr: 1.5, shadows: true, shadowMap: 2048, view: 1400, trees: 60, buildings: 6 },
  ultra: { pr: 2, shadows: true, shadowMap: 4096, view: 1800, trees: 90, buildings: 8 },
};

export const TOD = {
  day: { top: 0x7d93b8, horizon: 0xa6b8ce, sun: [0.7656, 0.3209, 0.5576], sunI: 3.4, sunC: 0xffdcb9, hemiS: 0xa6b8ce, hemiG: 0x5d6b46, hemiI: 0.45, fog: 0xa6b8ce, night: 0, clouds: 0.5, exposure: 1.0, dark: false },
  sunset: { top: 0x24356f, horizon: 0xff9355, sun: [0.25, 0.16, -0.95], sunI: 2.6, sunC: 0xff9a58, hemiS: 0xff9f78, hemiG: 0x3a2c3a, hemiI: 0.55, fog: 0xe59a72, night: 0.05, clouds: 0.7, exposure: 1.0, dark: true },
  night: { top: 0x040a1a, horizon: 0x22305a, sun: [0.3, 0.5, -0.6], sunI: 0.9, sunC: 0x9db4ff, hemiS: 0x3a4d86, hemiG: 0x151a26, hemiI: 0.85, fog: 0x0e1730, night: 1, clouds: 0.2, exposure: 1.35, dark: true },
};

const CH = 160; // chunk length (m)
const RH = Road.ROAD_HALF;
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, repeat = true) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

function markingsTexture(aniso) {
  const W = 1024, H = 256, c = cv(W, H), x = c.getContext('2d'); // transparent: asphalt comes from the PBR photo texture
  const px = (d) => ((d + RH) / (2 * RH)) * W;
  for (const sd of [-1, 1]) for (let l = 0; l < Road.LANES; l++) { // worn tyre tracks
    const cx = px(sd * Road.laneCenter(l));
    for (const off of [-0.85, 0.85]) { const gr = x.createLinearGradient(cx + off * 38 - 30, 0, cx + off * 38 + 30, 0); gr.addColorStop(0, 'rgba(8,8,10,0)'); gr.addColorStop(0.5, 'rgba(8,8,10,0.32)'); gr.addColorStop(1, 'rgba(8,8,10,0)'); x.fillStyle = gr; x.fillRect(cx + off * 38 - 30, 0, 60, H); }
  }
  const line = (d, w, dash) => {
    x.fillStyle = 'rgba(236,236,228,0.96)'; const a = px(d) - w / 2;
    if (!dash) x.fillRect(a, 0, w, H); else x.fillRect(a, H * 0.75, w, H * 0.25); // 3 m dash / 9 m gap per 12 m
  };
  for (const sd of [-1, 1]) {
    line(sd * (Road.MEDIAN + 0.12), 6, false);
    line(sd * (Road.MEDIAN + Road.LANE_W), 6, true); line(sd * (Road.MEDIAN + Road.LANE_W * 2), 6, true);
    line(sd * (Road.MEDIAN + Road.LANE_W * 3), 7, false);
  }
  for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(30,30,30,${Math.random() * 0.25})`; x.fillRect(Math.random() * W, Math.random() * H, 2, 2); } // paint wear
  const t = tex(c); t.anisotropy = aniso; return t;
}
function asphaltFallback(aniso) { // only used if the photo texture files are missing
  const c = cv(256, 256), x = c.getContext('2d'); x.fillStyle = '#3b3d41'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const g = 40 + Math.random() * 40; x.fillStyle = `rgba(${g},${g},${g + 4},${Math.random() * 0.4})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  const t = tex(c); t.anisotropy = aniso; return t;
}

function groundTexture() {
  const c = cv(256, 256), x = c.getContext('2d');
  x.fillStyle = '#566f38'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const r = Math.random(); x.fillStyle = r < 0.5 ? `rgba(40,70,28,${Math.random() * 0.4})` : `rgba(130,125,80,${Math.random() * 0.25})`; x.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  const t = tex(c); t.anisotropy = 4; return t;
}
function facadeTextures() {
  const a = cv(128, 256), x = a.getContext('2d'), b = cv(128, 256), y = b.getContext('2d');
  x.fillStyle = '#b9bdc2'; x.fillRect(0, 0, 128, 256); y.fillStyle = '#000'; y.fillRect(0, 0, 128, 256);
  for (let r = 0; r < 16; r++) for (let k = 0; k < 6; k++) {
    x.fillStyle = '#39475a'; x.fillRect(8 + k * 20, 6 + r * 15.5, 13, 9);
    if (Math.random() < 0.35) { y.fillStyle = Math.random() < 0.6 ? '#ffd58a' : '#bcd4ff'; y.fillRect(8 + k * 20, 6 + r * 15.5, 13, 9); }
  }
  return [tex(a), tex(b)];
}
function signTexture(lines) {
  const c = cv(512, 192), x = c.getContext('2d');
  x.fillStyle = '#0a5aa8'; x.fillRect(0, 0, 512, 192); x.strokeStyle = '#fff'; x.lineWidth = 6; x.strokeRect(8, 8, 496, 176);
  x.fillStyle = '#fff'; x.textBaseline = 'middle';
  lines.forEach((l, i) => { x.font = 'bold 44px Tahoma, Arial'; x.textAlign = 'left'; x.fillText(l[0], 28, 56 + i * 68); x.textAlign = 'right'; x.fillText(l[1], 484, 56 + i * 68); });
  return tex(c, false);
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { hdri: { value: null }, useHdri: { value: 0 }, top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() }, night: { value: 0 }, clouds: { value: 0.5 }, time: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 top, horizon, sunDir, sunColor; uniform float night, clouds, time, useHdri; uniform sampler2D hdri; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float h = clamp(d.y, 0., 1.);
        vec3 col = mix(horizon, top, pow(h, 0.5));
        if (d.y < 0.) col = horizon * 0.8;
        float sd = max(dot(d, normalize(sunDir)), 0.);
        col += sunColor * (pow(sd, 700.) * 5. + pow(sd, 14.) * 0.4 + pow(sd, 3.) * 0.1);
        if (d.y > 0.01 && useHdri < 0.5) {
          vec2 uv = d.xz / (d.y + 0.2) * 1.3 + vec2(time * 0.004, 0.);
          float c = smoothstep(0.52 - clouds * 0.2, 0.9, fbm(uv * 1.3));
          vec3 cc = mix(vec3(1.0), horizon * 0.9 + 0.1, 0.35); cc = mix(cc, sunColor * 0.7 + 0.3, pow(sd, 4.) * 0.55);
          col = mix(col, cc * (1. - 0.78 * night), c * clamp(d.y * 4., 0., 1.) * 0.9);
        }
        if (night > 0.01 && d.y > 0.) { vec2 sp = d.xz / (d.y + 0.3) * 260.; vec2 fr = fract(sp) - 0.5; float sz = hash(floor(sp) + 7.3); col += vec3(step(0.9965, hash(floor(sp))) * smoothstep(0.32, 0.0, length(fr)) * (0.5 + sz)) * night * smoothstep(0., 0.25, d.y); }
        if (useHdri > 0.5) { // photographed sky overhead; the HDRI's street-level buildings are replaced by a haze gradient + sun glow
          vec2 huv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1., 1.)) * 0.31830989 + 0.5);
          col = mix(col, texture2D(hdri, huv).rgb, smoothstep(0.38, 0.56, d.y));
        }
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---- geometry helpers ----
function strip(s0, s1, step, offs, ys, uvFn) {
  const n = Math.max(1, Math.round((s1 - s0) / step)), m = offs.length, pos = [], uv = [], idx = [], p = {};
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n;
    for (let j = 0; j < m; j++) { Road.roadPoint(s, offs[j], p); pos.push(p.x, p.y + ys[j], p.z); uv.push(...uvFn(offs[j], s)); }
  }
  for (let k = 0; k < n; k++) for (let j = 0; j < m - 1; j++) {
    const a = k * m + j, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function sweep(profile, dc, s0, s1, step) {
  const n = Math.max(1, Math.round((s1 - s0) / step)), pos = [], p = {}, rows = [];
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n, row = [];
    for (const [d, y] of profile) { Road.roadPoint(s, dc + d, p); row.push([p.x, p.y + y, p.z]); }
    rows.push(row);
  }
  for (let k = 0; k < n; k++) for (let j = 0; j < profile.length; j++) {
    const j2 = (j + 1) % profile.length, a = rows[k][j], b = rows[k][j2], c = rows[k + 1][j], d = rows[k + 1][j2];
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}
const JERSEY = [[-0.33, 0], [0.33, 0], [0.3, 0.25], [0.11, 0.8], [0.11, 0.86], [-0.11, 0.86], [-0.11, 0.8], [-0.3, 0.25]];

export class World {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.chunks = new Map();
    this.q = QUALITY.high;
    this.tod = TOD.day; this.todName = 'day';
    this.time = 0;
    const aniso = (this.aniso = renderer.capabilities.getMaxAnisotropy());
    this.prop = null; this.hdri = null; this.hdriEnv = null;
    this.mat = {
      road: new THREE.MeshStandardMaterial({ map: asphaltFallback(aniso), roughness: 0.92, metalness: 0 }),
      markings: new THREE.MeshStandardMaterial({ map: markingsTexture(aniso), transparent: true, roughness: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ground: new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, envMapIntensity: 0.6 }),
      barrier: new THREE.MeshStandardMaterial({ color: 0xa9a69e, roughness: 0.95, envMapIntensity: 0.5 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.6 }),
      concrete: new THREE.MeshStandardMaterial({ color: 0x9d9b95, roughness: 0.95, envMapIntensity: 0.5 }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }),
      crown: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }),
      lamp: new THREE.MeshBasicMaterial({ color: 0xcfd2d6 }),
    };
    const [fa, fe] = facadeTextures();
    this.mat.building = new THREE.MeshStandardMaterial({ map: fa, roughness: 0.8, emissiveMap: fe, emissive: 0xffffff, emissiveIntensity: 0 });
    this.signs = [signTexture([['القاهرة Cairo', '120'], ['الإسكندرية Alexandria', '195']]), signTexture([['العلمين El Alamein', '60'], ['مطروح Marsa Matruh', '290']])];

    // geometry shared by instanced props
    this.geo = {
      crown: new THREE.IcosahedronGeometry(1, 1), trunk: new THREE.CylinderGeometry(0.16, 0.28, 1, 6).translate(0, 0.5, 0),
      box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      pole: new THREE.CylinderGeometry(0.07, 0.11, 9.2, 8).translate(0, 4.6, 0),
      arm: new THREE.BoxGeometry(5.6, 0.12, 0.12).translate(0, 9.1, 0),
      head: new THREE.BoxGeometry(0.9, 0.1, 0.35),
    };

    // sky + lighting
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMaterial()); this.sky.frustumCulled = false; this.sky.renderOrder = -10; scene.add(this.sky);
    this.envScene = new THREE.Scene(); this.envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.sky.material); this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; scene.add(this.sun, this.sun.target);
    const sc = this.sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(this.hemi);
    this.setQuality(this.q); this.setTimeOfDay('day');
  }

  setQuality(q) {
    this.q = q;
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.scene.fog = new THREE.Fog(this.tod.fog, 120, q.view);
    this.clear();
  }

  setTimeOfDay(name) {
    const t = (this.tod = TOD[name] || TOD.day); this.todName = name;
    const u = this.sky.material.uniforms;
    u.top.value.setHex(t.top); u.horizon.value.setHex(t.horizon); u.sunColor.value.setHex(t.sunC);
    u.sunDir.value.set(...t.sun).normalize(); u.night.value = t.night; u.clouds.value = t.clouds;
    this.sun.color.setHex(t.sunC); this.sun.intensity = t.sunI; this.sunDir = u.sunDir.value.clone();
    this.hemi.color.setHex(t.hemiS); this.hemi.groundColor.setHex(t.hemiG); this.hemi.intensity = t.hemiI;
    if (this.scene.fog) this.scene.fog.color.setHex(t.fog);
    this.scene.background = new THREE.Color(t.fog);
    this.renderer.toneMappingExposure = t.exposure;
    this.mat.building.emissiveIntensity = t.night * 1.4;
    this.mat.lamp.color.setHex(t.night > 0.5 ? 0xffe0a0 : t.night > 0 ? 0xffd9a0 : 0xcfd2d6).multiplyScalar(t.night > 0 ? 2.5 : 1);
    this.mat.crown.color.setScalar(t.night > 0.5 ? 0.35 : 1);
    const real = name === 'day' && this.hdri; // photographed sky + lighting for the day preset
    u.useHdri.value = real ? 1 : 0;
    this.mat.lamp.visible = t.night > 0;
    if (real) { this.scene.environment = this.hdriEnv; }
    else {
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
      this.scene.environment = this.envRT.texture;
    }
  }

  /** Loads the real assets (HDRI sky, PBR asphalt, Kenney road props). Missing files simply fall back to procedural art. */
  async loadAssets(progress) {
    const base = new URL('../assets/', import.meta.url).href, tl = new THREE.TextureLoader(), steps = 4;
    let done = 0; const tick = () => progress && progress(++done / steps);
    try { // HDRI: sky, reflections and ambient light
      const hdr = await new RGBELoader().loadAsync(base + 'hdri/german_town_street_2k.hdr');
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.hdri = hdr; this.hdriEnv = this.pmrem.fromEquirectangular(hdr).texture; this.sky.material.uniforms.hdri.value = hdr;
      try { const meta = await (await fetch(base + 'hdri/german_town_street.json')).json(); TOD.day.sun = meta.sun; } catch (e) { /* keep default sun */ }
    } catch (e) { console.warn('HDRI not loaded', e); }
    tick();
    try { // photographed asphalt (Poly Haven asphalt_02)
      const load = async (f, srgb) => { const t = await tl.loadAsync(base + 'textures/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
      const [diff, nor, rough] = await Promise.all([load('asphalt_diff_2k.jpg', true), load('asphalt_nor_2k.jpg'), load('asphalt_rough_2k.jpg')]);
      const m = this.mat.road; m.map = diff; m.normalMap = nor; m.normalScale.set(1.2, 1.2); m.roughnessMap = rough; m.roughness = 1; m.needsUpdate = true;
      m.onBeforeCompile = (sh) => { // break the tiling: modulate with a large-scale copy of the same texture
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
          #ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D( map, vMapUv );
            float big = texture2D( map, vMapUv * 0.137 + vec2(0.31, 0.57) ).g;
            sampledDiffuseColor.rgb *= 0.8 + 0.55 * big;
            diffuseColor *= sampledDiffuseColor;
          #endif`);
      };
      this.photoRoad = true;
    } catch (e) { console.warn('Asphalt textures not loaded', e); }
    tick();
    try { // Kenney City Kit (Roads) props, merged into one geometry each and baked to real-world size
      const gl = new GLTFLoader(), dir = base + 'props/kenney/';
      const defs = { lamp: ['light-curved-double', Math.PI / 2, 11], sign: ['sign-highway', -Math.PI / 2, 8], pole: ['electricity-pole', 0, 13], cone: ['construction-cone', 0, 9], barrier: ['construction-barrier', 0, 8] };
      this.prop = {};
      for (const [key, [file, rotY, scale]] of Object.entries(defs)) {
        const gltf = await gl.loadAsync(dir + file + '.glb'); gltf.scene.updateMatrixWorld(true);
        const geos = []; gltf.scene.traverse((o) => { if (o.isMesh) { if (!this.mat.kenney) { this.mat.kenney = o.material; this.mat.kenney.side = THREE.DoubleSide; this.mat.kenney.roughness = 0.85; this.mat.kenney.metalness = 0; } const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); if (g.index) g.toNonIndexed && (geos.push(g.toNonIndexed())); else geos.push(g); } });
        const merged = mergeGeometries(geos, false); merged.rotateY(rotY); merged.scale(scale, scale, scale);
        this.prop[key] = merged;
      }
    } catch (e) { console.warn('Kenney props not loaded', e); this.prop = null; }
    tick();
    this.setTimeOfDay(this.todName); // re-apply now that the HDRI exists
    this.clear();
    tick();
  }

  clear() { for (const [, c] of this.chunks) this.disposeChunk(c); this.chunks.clear(); }
  disposeChunk(c) { this.scene.remove(c); c.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose(); }); }

  inst(geo, material, mats, colors, cast = true) {
    const m = new THREE.InstancedMesh(geo, material, mats.length);
    mats.forEach((mx, i) => { m.setMatrixAt(i, mx); if (colors) m.setColorAt(i, colors[i]); });
    m.instanceMatrix.needsUpdate = true; m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = true;
    return m;
  }

  buildChunk(i) {
    const g = new THREE.Group(), s0 = i * CH, s1 = s0 + CH, rng = mulberry(i * 9973 + 17);
    const add = (geo, m, cast, recv = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = recv; g.add(o); return o; };
    const T = 4; // metres per asphalt texture tile
    add(strip(s0, s1, 10, [-RH, 0, RH], [0, 0, 0], this.photoRoad ? (d, s) => [d / T, s / T] : (d, s) => [d / T, s / T]), this.mat.road, false);
    const mk = add(strip(s0, s1, 10, [-RH, 0, RH], [0.012, 0.012, 0.012], (d, s) => [(d + RH) / (2 * RH), s / 12]), this.mat.markings, false); mk.renderOrder = 1;
    const gu = (d, s) => [d / 9, s / 9];
    add(strip(s0, s1, 20, [-400, -18, -RH], [-0.5, -0.5, 0], gu), this.mat.ground, false);
    add(strip(s0, s1, 20, [RH, 18, 400], [0, -0.5, -0.5], gu), this.mat.ground, false);
    for (const dc of [0, RH + 0.35, -(RH + 0.35)]) add(sweep(JERSEY, dc, s0, s1, 10), this.mat.barrier, true);

    const o3 = new THREE.Object3D(), p = {};
    const place = (s, d, y, sx, sy, sz, rotExtra = 0) => { Road.roadPoint(s, d, p); o3.position.set(p.x, p.y + y, p.z); o3.rotation.set(0, -p.psi + rotExtra, 0); o3.scale.set(sx, sy, sz); o3.updateMatrix(); return o3.matrix.clone(); };
    // lamps along the median
    const lampM = [];
    for (let k = 0; k < 4; k++) lampM.push(place(s0 + 20 + k * 40, 0, 0, 1, 1, 1));
    if (this.prop) g.add(this.inst(this.prop.lamp, this.mat.kenney, lampM, null));
    else { g.add(this.inst(this.geo.pole, this.mat.metal, lampM, null)); g.add(this.inst(this.geo.arm, this.mat.metal, lampM, null, false)); }
    const heads = []; for (let k = 0; k < 4; k++) for (const sd of [-1, 1]) heads.push(this.prop ? place(s0 + 20 + k * 40, sd * 1.95, 7.12, 0.7, 1, 1) : place(s0 + 20 + k * 40, sd * 2.6, 9.0, 1, 1, 1));
    g.add(this.inst(this.geo.head, this.mat.lamp, heads, null, false));
    if (this.prop) { // roadside furniture from the Kenney kit
      const poleM = [];
      for (let k = 0; k < 2; k++) for (const sd of [-1, 1]) poleM.push(place(s0 + 25 + k * 80 + (sd > 0 ? 40 : 0), sd * (24 + rng() * 3), -0.5, 1, 1, 1));
      g.add(this.inst(this.prop.pole, this.mat.kenney, poleM, null));
      const mod3 = ((i % 3) + 3) % 3;
      if (mod3 === 1) g.add(this.inst(this.prop.sign, this.mat.kenney, [place(s0 + 60 + rng() * 40, RH + 5.2, -0.3, 1, 1, 1)], null));
      if (((i % 9) + 9) % 9 === 4) { // little roadworks zone on the right shoulder
        const cones = [], bars = [];
        for (let k = 0; k < 12; k++) cones.push(place(s0 + 30 + k * 4, 11.6, 0, 1, 1, 1));
        bars.push(place(s0 + 26, 11.6, 0, 1, 1, 1), place(s0 + 30 + 12 * 4, 11.6, 0, 1, 1, 1));
        g.add(this.inst(this.prop.cone, this.mat.kenney, cones, null)); g.add(this.inst(this.prop.barrier, this.mat.kenney, bars, null));
      }
    }
    // trees
    const tm = [], cm = [], cc = [], col = new THREE.Color();
    for (let k = 0; k < this.q.trees; k++) {
      const s = s0 + rng() * CH, sd = rng() < 0.5 ? -1 : 1, d = sd * (17 + Math.pow(rng(), 2) * 110), h = 5 + rng() * 6, r = 2 + rng() * 2.2;
      tm.push(place(s, d, -0.5, 1, h * 0.55, 1));
      cm.push(place(s, d, -0.5 + h * 0.55 + r * 0.55, r, r * 1.25, r, rng() * 6));
      cc.push(col.setHSL(0.24 + rng() * 0.08, 0.38 + rng() * 0.2, 0.16 + rng() * 0.1).clone());
    }
    g.add(this.inst(this.geo.trunk, this.mat.trunk, tm, null)); g.add(this.inst(this.geo.crown, this.mat.crown, cm, cc));
    // distant city blocks
    const bm = [], bc = [];
    for (let k = 0; k < this.q.buildings; k++) {
      const s = s0 + rng() * CH, sd = rng() < 0.5 ? -1 : 1, d = sd * (120 + rng() * 260), w = 14 + rng() * 18, h = 16 + rng() * 48, dep = 14 + rng() * 16;
      bm.push(place(s, d, -0.5, w, h, dep)); bc.push(col.setHSL(0.08 + rng() * 0.1, 0.1 + rng() * 0.15, 0.55 + rng() * 0.35).clone());
    }
    g.add(this.inst(this.geo.box, this.mat.building, bm, bc));

    // overpass / sign gantry
    const mod = ((i % 11) + 11) % 11;
    if (mod === 5) {
      const sm = s0 + CH / 2, deck = new THREE.Mesh(new THREE.BoxGeometry(2 * (RH + 3), 1.1, 14), this.mat.concrete);
      Road.roadPoint(sm, 0, p); deck.position.set(p.x, p.y + 6.6, p.z); deck.rotation.y = -p.psi; deck.castShadow = deck.receiveShadow = true; g.add(deck);
      for (const d of [0, -RH - 1.6, RH + 1.6]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.3, 6.2, 1.8), this.mat.concrete); Road.roadPoint(sm, d, p); pl.position.set(p.x, p.y + 3.1, p.z); pl.rotation.y = -p.psi; pl.castShadow = pl.receiveShadow = true; g.add(pl); }
    } else if (mod === 2) {
      const sm = s0 + CH / 2;
      for (const sd of [-1, 1]) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 7, 10), this.mat.metal); Road.roadPoint(sm, sd * (RH + 1.4), p); pl.position.set(p.x, p.y + 3.5, p.z); pl.castShadow = true; g.add(pl); }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2 * (RH + 1.4), 0.5, 0.5), this.mat.metal); Road.roadPoint(sm, 0, p); beam.position.set(p.x, p.y + 6.9, p.z); beam.rotation.y = -p.psi; g.add(beam);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.4), new THREE.MeshStandardMaterial({ map: this.signs[(i / 11) % 2 < 1 ? 0 : 1], roughness: 0.5, emissive: 0x112233, emissiveMap: null }));
      Road.roadPoint(sm, Road.laneCenter(1), p); panel.position.set(p.x, p.y + 5.2, p.z + 0.3); panel.rotation.y = -p.psi; g.add(panel);
    }
    return g;
  }

  /** Streams chunks around the player. `budget` = max chunks built this call. */
  update(playerS, camPos, playerPos, dt, budget = 2) {
    this.time += dt;
    this.sky.position.copy(camPos); this.sky.material.uniforms.time.value = this.time;
    this.sun.position.copy(playerPos).addScaledVector(this.sunDir, 150); this.sun.target.position.copy(playerPos);
    const ci = Math.floor(playerS / CH), ahead = Math.ceil(this.q.view / CH) + 1;
    let built = 0;
    for (let i = ci - 2; i <= ci + ahead; i++) {
      if (!this.chunks.has(i) && built < budget) { const c = this.buildChunk(i); this.scene.add(c); this.chunks.set(i, c); built++; }
    }
    for (const [i, c] of this.chunks) if (i < ci - 3 || i > ci + ahead + 2) { this.disposeChunk(c); this.chunks.delete(i); }
    return built;
  }

  /** Synchronously build the first chunks (used while the loading screen is up). */
  async preload(playerS, progress) {
    if (!this.assetsLoaded) { this.assetsLoaded = true; await this.loadAssets((f) => progress && progress(f * 0.5)); }
    const ci = Math.floor(playerS / CH), ahead = Math.ceil(this.q.view / CH) + 1, total = ahead + 3;
    let n = 0;
    for (let i = ci - 2; i <= ci + ahead; i++) {
      if (!this.chunks.has(i)) { const c = this.buildChunk(i); this.scene.add(c); this.chunks.set(i, c); }
      n++; if (progress) progress(0.5 + (n / total) * 0.5); await new Promise((r) => setTimeout(r, 0));
    }
  }
}
