import * as THREE from '../vendor/three.module.js';
import { CARS, carById, carLength } from './cars.js';
import { Vehicle } from './physics.js';
import { buildCar } from './carModel.js';
import { loadGlbCar, buildGlbCar } from './glbCar.js';
import { World, QUALITY, TOD } from './world.js';
import { Traffic } from './traffic.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';
import { CameraRig, MODES } from './cameras.js';
import { UI } from './ui.js';
import { loadSettings, saveSettings } from './settings.js';
import * as Road from './road.js';

const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const STEP = 1 / 120;
const TRAFFIC = [0, 12, 24, 38];
const D_MIN = 0.4, D_MAX = Road.ROAD_HALF; // drivable lateral limits (barrier faces)

const settings = loadSettings();
const native = window.hd || null; // Electron bridge (preload.js)

// ---------- renderer / scene ----------
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.08, 5000);
const rig = new CameraRig(camera); rig.baseFov = settings.fov; rig.setMode('orbit');

const world = new World(scene, renderer);
const traffic = new Traffic(scene);
const audio = new GameAudio();
const input = new Input(stage);
const veh = new Vehicle(carById(settings.car));
let car = null;
const glbTemplates = {}; // real glTF cars, keyed by car id
let state = 'loading'; // loading | menu | playing | paused
let camMode = 'interior';
let lights = false, impact = 0, acc = 0, viewShift = 0, viewShiftT = 0;
const roadInfo = {};
const ctrl = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };

function fit() {
  const q = QUALITY[settings.quality];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pr) * settings.resScale);
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
}
window.addEventListener('resize', fit);

// ---------- UI ----------
const ui = new UI(settings, {
  click: () => { audio.init(); audio.click(); },
  start: () => startDrive(),
  preview: () => { if (state !== 'menu') return; enterMenuCamera(); },
  resume: () => resume(),
  restart: () => startDrive(),
  mainMenu: () => toMenu(),
  quit: () => (native ? native.quit() : window.close()),
  carChanged: () => { spawnCar(); saveSettings(settings); },
  setting: (k, v) => applySetting(k, v),
});

function applySetting(k, v) {
  saveSettings(settings);
  switch (k) {
    case 'quality': world.setQuality(QUALITY[v]); fit(); break;
    case 'resScale': fit(); break;
    case 'fov': rig.baseFov = v; break;
    case 'timeOfDay': applyTime(); break;
    case 'fullscreen': setFullscreen(v); break;
    case 'master': case 'engine': case 'music': case 'sfx': audio.setVolumes({ [k]: v }); break;
    case 'transmission': case 'abs': case 'tc': case 'assist': applyDrive(); break;
    case 'traffic': traffic.setCount(state === 'playing' ? TRAFFIC[v] : Math.min(TRAFFIC[v], 6), veh.road ? veh.road.s : 0); break;
    case 'lang': ui.setCtrlHint(); break;
    default: break;
  }
}
function setFullscreen(on) {
  if (native) native.setFullscreen(!!on);
  else if (on && !document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
  else if (!on && document.fullscreenElement) document.exitFullscreen();
}
function applyDrive() {
  veh.options.auto = settings.transmission === 'auto'; veh.options.abs = settings.abs; veh.options.tc = settings.tc; veh.options.assist = settings.assist;
  if (veh.options.auto && veh.gear < 1) veh.gear = 1;
}
function applyTime() {
  world.setTimeOfDay(settings.timeOfDay);
  const t = TOD[settings.timeOfDay] || TOD.day;
  traffic.setNight(t.night); lights = t.dark; if (car) car.setHeadlights(lights);
}

// ---------- car ----------
function spawnCar() {
  const spec = carById(settings.car);
  if (car) { scene.remove(car.root); car.dispose(); }
  veh.setSpec(spec);
  const colour = spec.colors[settings.color] != null ? spec.colors[settings.color] : spec.colors[0];
  car = glbTemplates[spec.id] ? buildGlbCar(spec, glbTemplates[spec.id], colour) : buildCar(spec, colour);
  car.root.traverse((o) => { if (o.isMesh) o.castShadow = o.castShadow !== false; });
  scene.add(car.root);
  car.setHeadlights(lights); car.setView(camMode === 'interior' && state === 'playing');
  if (state !== 'playing') parkCar();
  syncCar(0);
}
function parkCar() { const p = Road.roadPoint(0, 12.25); veh.reset(p.x, p.z, p.psi, 0); applyDrive(); }

function enterMenuCamera() {
  rig.setMode('orbit'); car.setView(false); audio.setInterior(false);
  viewShiftT = ui.current === 'garage' ? -0.17 : 0;
}

// ---------- state changes ----------
async function fade(fn) {
  const shade = $('#shade'); shade.className = 'solid'; await new Promise((r) => setTimeout(r, 320)); await fn();
}

async function startDrive() {
  audio.init();
  await fade(async () => {
    const p = Road.roadPoint(0, Road.laneCenter(1));
    veh.reset(p.x, p.z, p.psi, 25); applyDrive();
    await world.preload(0);
    traffic.setCount(0, 0); traffic.setCount(TRAFFIC[settings.traffic], 0);
    state = 'playing'; camMode = 'interior'; rig.setMode('interior'); car.setView(true); audio.setInterior(true); audio.startEngine();
    viewShiftT = 0; viewShift = 0; camera.clearViewOffset();
    applyTime(); ui.show('none'); ui.showHud(settings.hud); ui.setCtrlHint(); document.body.classList.add('playing');
    toast('cam_interior');
  });
}
function toMenu() {
  state = 'menu'; document.body.classList.remove('playing'); ui.showHud(false); audio.stopEngine();
  parkCar(); traffic.setCount(Math.min(TRAFFIC[settings.traffic], 6), 0); enterMenuCamera();
  ui.show('main'); lights = TOD[settings.timeOfDay].dark; car.setHeadlights(lights);
}
function pause() { if (state !== 'playing') return; state = 'paused'; audio.stopEngine(); ui.show('pause'); document.body.classList.remove('playing'); }
function resume() { if (state !== 'paused') return; state = 'playing'; audio.startEngine(); ui.show('none'); document.body.classList.add('playing'); }
function toast(key) { ui.toast(ui.t(key)); }

function setCam(mode) {
  camMode = mode; rig.setMode(mode); car.setView(mode === 'interior'); audio.setInterior(mode === 'interior'); toast('cam_' + mode);
}

function resetOnRoad() {
  Road.toRoad(veh.x, veh.z, roadInfo);
  const d = clamp(roadInfo.d, 2, 12), lane = Math.round((d - Road.MEDIAN) / Road.LANE_W - 0.5), c = Road.laneCenter(clamp(lane, 0, 2));
  const p = Road.roadPoint(roadInfo.s, c); veh.reset(p.x, p.z, p.psi, 0); applyDrive(); toast('reset');
}

// ---------- driving ----------
function corners(out) {
  const L = veh.spec.wheelbase + veh.spec.ovF + veh.spec.ovR, hl = L / 2, hw = veh.spec.width / 2;
  const sp = Math.sin(veh.psi), cp = Math.cos(veh.psi);
  let i = 0;
  for (const f of [hl, -hl]) for (const r of [-hw, hw]) { out[i++] = { f, r, x: veh.x + sp * f + cp * r, z: veh.z - cp * f + sp * r }; }
  return out;
}
const cn = [];
const tmpR = {};
function wallCollide() {
  corners(cn);
  let worst = null, worstPen = 0;
  for (const c of cn) {
    Road.toRoad(c.x, c.z, tmpR);
    const pen = tmpR.d < D_MIN ? D_MIN - tmpR.d : tmpR.d > D_MAX ? tmpR.d - D_MAX : 0;
    if (pen > worstPen) { worstPen = pen; worst = { c, side: tmpR.d < D_MIN ? 1 : -1, nx: tmpR.nx, nz: tmpR.nz }; }
  }
  if (!worst) return 0;
  const nx = worst.nx * worst.side, nz = worst.nz * worst.side; // pointing away from the wall
  veh.x += nx * worstPen; veh.z += nz * worstPen;
  const v = veh.worldVel({}), vn = v.x * nx + v.z * nz;
  if (vn >= 0) return 0;
  const m = veh.spec.mass, J = -(1.2) * vn * m * 0.8;
  veh.setWorldVel(v.x + (J / m) * nx, v.z + (J / m) * nz);
  const sp = Math.sin(veh.psi), cp = Math.cos(veh.psi);
  const Fx = J * (nx * sp - nz * cp), Fy = J * (nx * cp + nz * sp);
  veh.r += ((worst.c.f * Fy - worst.c.r * Fx) / veh.Iz) * 0.5;
  // scraping along the wall
  const t = veh.worldVel({}); const tx = t.x - (t.x * nx + t.z * nz) * nx, tz = t.z - (t.x * nx + t.z * nz) * nz;
  veh.setWorldVel(t.x - tx * 0.04, t.z - tz * 0.04);
  return -vn;
}

function simulate(dt) {
  acc += dt;
  let hit = 0, n = 0;
  while (acc >= STEP && n++ < 12) {
    Road.toRoad(veh.x, veh.z, roadInfo);
    veh.slope = roadInfo.slope * Math.cos(veh.psi - roadInfo.psi);
    veh.update(STEP, ctrl);
    hit = Math.max(hit, wallCollide());
    acc -= STEP;
  }
  if (n >= 12) acc = 0;
  Road.toRoad(veh.x, veh.z, roadInfo); veh.road = roadInfo;
  hit = Math.max(hit, traffic.collide(veh));
  if (hit > 1.5) { audio.crash(hit); impact = Math.min(1, impact + hit / 12); }
}

let hudT = 0, scrT = 0, fps = 60, fpsT = 0;
const kphToUnit = (k) => (settings.units === 'mph' ? k * 0.621371 : k);

function gearLabel() {
  if (veh.gear === 0) return 'N'; if (veh.gear < 0) return 'R';
  return (veh.options.auto ? 'D' : 'M') + veh.gear;
}

function syncCar(dt) {
  if (!car) return;
  const r = Road.toRoad(veh.x, veh.z, tmpR), dyaw = veh.psi - r.psi;
  const pitch = Math.atan(r.slope * Math.cos(dyaw)) + clamp(veh.ax * 0.0035, -0.05, 0.05);
  const roll = clamp(veh.ay * 0.0055, -0.07, 0.07);
  car.root.position.set(veh.x, r.y, veh.z);
  car.root.rotation.set(pitch, -veh.psi, roll, 'YXZ');
  if (dt > 0) car.animate(dt, veh, veh.brk, veh.gear < 0, lights);
}

function playingFrame(dt) {
  input.update(dt, Math.abs(veh.u), settings.steerSens);
  ctrl.throttle = input.throttle; ctrl.brake = input.brake; ctrl.steer = input.steer; ctrl.handbrake = input.handbrake;
  if (input.hit('KeyC', 'PadCamera')) setCam(MODES[(MODES.indexOf(camMode) + 1) % MODES.length]);
  if (input.hit('KeyE', 'PadUp')) veh.shift(1);
  if (input.hit('KeyQ', 'PadDown')) veh.shift(-1);
  if (input.hit('KeyT')) { settings.transmission = settings.transmission === 'auto' ? 'manual' : 'auto'; applyDrive(); saveSettings(settings); toast('trans_' + settings.transmission); }
  if (input.hit('KeyL', 'PadLights')) { lights = !lights; car.setHeadlights(lights); toast(lights ? 'lights_on' : 'lights_off'); }
  if (input.hit('KeyM')) toast(audio.toggleMusic() ? 'radio_on' : 'radio_off');
  if (input.hit('KeyR', 'PadReset')) resetOnRoad();
  if (input.hit('F3')) { settings.showFps = !settings.showFps; saveSettings(settings); }
  if (input.hit('Escape', 'KeyP', 'PadPause')) { pause(); return; }
  audio.hornOn = input.down('KeyH');

  simulate(dt);
  if (veh.shifted) audio.shift();
  impact *= Math.exp(-dt * 4);
  syncCar(dt);
  const spec = veh.spec;
  rig.update(dt, veh, car, input.look, { shake: settings.cameraShake, impact });
  const nightMix = 0; void nightMix;

  audio.update(dt, { rpm: veh.rpm, throttle: veh.thr, cylinders: spec.cylinders, sound: spec.sound, speed: Math.abs(veh.u), slip: veh.slip, limiter: veh.limiter });
  traffic.update(dt, roadInfo.s, roadInfo.d, veh.u);

  scrT -= dt; if (scrT <= 0 && camMode === 'interior') {
    scrT = 1 / 20;
    const d = { kph: veh.kph, rpm: veh.rpm, redline: spec.redline, gear: gearLabel(), units: settings.units, abs: veh.options.abs, tc: veh.options.tc, lights, mode: veh.options.auto ? 'DRIVE' : 'MANUAL', time: new Date().toTimeString().slice(0, 5) };
    car.updateScreens(d, true);
  }
  hudT -= dt; if (hudT <= 0) {
    hudT = 1 / 30;
    if (settings.hud) {
      ui.drawGauge({ rpm: veh.rpm, rpmMax: spec.redline + 600, redline: spec.redline, speed: kphToUnit(veh.kph), unit: settings.units === 'mph' ? 'mph' : 'km/h', gear: gearLabel() });
      ui.hudFlags({ abs: veh.options.abs, absOn: veh.absActive, tc: veh.options.tc, tcOn: veh.tcActive, lights, manual: !veh.options.auto });
    }
  }
}

function menuFrame(dt) {
  // the parked car idles while traffic flows past
  syncCar(dt);
  const garage = ui.current === 'garage';
  rig.update(dt, veh, car, { yaw: 0, pitch: 0 }, { shake: 0, orbitRadius: garage ? 6.2 : 7.6, impact: 0 });
  traffic.update(dt, 0, 99, 0);
  viewShift += (viewShiftT - viewShift) * clamp(dt * 4, 0, 1);
  if (Math.abs(viewShift) > 0.001) camera.setViewOffset(window.innerWidth, window.innerHeight, viewShift * window.innerWidth, 0, window.innerWidth, window.innerHeight);
  else camera.clearViewOffset();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const limit = settings.fpsLimit;
  if (limit && now - last < 1000 / limit - 1.5) return;
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (dt <= 0) return;
  fpsT += dt; fps += (1 / dt - fps) * 0.1;
  if (fpsT > 0.3) { fpsT = 0; ui.setFps(settings.showFps ? Math.round(fps) + ' FPS' : ''); }
  try {
    if (state === 'playing') playingFrame(dt);
    else if (state === 'menu') menuFrame(dt);
    else if (state === 'paused') { rig.update(0.0001, veh, car, input.look, { shake: 0, impact: 0 }); input.update(dt, 0, 1); if (input.hit('Escape', 'KeyP', 'PadPause')) resume(); }
    if (state !== 'loading') {
      const camPos = camera.position, ps = state === 'playing' || state === 'paused' ? roadInfo.s || 0 : 0;
      world.update(ps, camPos, car.root.position, dt, world.chunks.size < 4 ? 99 : 2);
    }
  } catch (e) { console.error(e); }
  input.endFrame();
  renderer.render(scene, camera);
}

// ---------- boot ----------
async function boot() {
  fit(); ui.applyLang();
  world.setQuality(QUALITY[settings.quality]);
  applyTime();
  audio.setVolumes({ master: settings.master, engine: settings.engine, music: settings.music, sfx: settings.sfx });
  const loadModels = (async () => { // real car models (falls back to the built-in procedural cars if a file is missing)
    for (const c of CARS) if (c.model) { try { glbTemplates[c.id] = await loadGlbCar(new URL('../' + c.model, import.meta.url).href, carLength(c)); } catch (e) { console.warn('model failed', c.id, e); } }
  })();
  await world.preload(0, (f) => ui.setLoading(f * 0.75));
  await loadModels; ui.setLoading(1);
  applyTime();
  spawnCar(); state = 'menu';
  traffic.setCount(Math.min(TRAFFIC[settings.traffic], 6), 0);
  for (let i = 0; i < 4; i++) { rig.update(0.016, veh, car, { yaw: 0, pitch: 0 }, { shake: 0, orbitRadius: 7.6 }); }
  ui.setLoading(1);
  setTimeout(() => { ui.show('main'); enterMenuCamera(); }, 250);
  if (settings.fullscreen && !native) { /* browsers need a user gesture; Electron starts fullscreen itself */ }
  const unlock = () => { audio.init(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  if (native) audio.init();
  requestAnimationFrame(frame);
}
function showBootError(error) {
  console.error('Horizon Drive failed to start:', error);
  const message = $('#load-error');
  const retry = $('#load-retry');
  const hint = $('#screen-loading .muted[data-t="loading"]');
  if (hint) hint.classList.add('hidden');
  if (message) {
    message.textContent = ui.t('loadError');
    message.classList.remove('hidden');
  }
  if (retry) {
    retry.textContent = ui.t('retry');
    retry.classList.remove('hidden');
    retry.onclick = () => window.location.reload();
  }
}

boot().catch(showBootError);
window.__hd = { startDrive, toMenu, veh, scene, camera, renderer, world, traffic, setCam, settings, pause, resume, input, ui };
