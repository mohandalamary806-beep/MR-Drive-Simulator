import * as THREE from '../vendor/three.module.js';
import * as Road from './road.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const MODES = ['interior', 'chase', 'cinematic'];

function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

export class CameraRig {
  constructor(camera) {
    this.camera = camera; this.mode = 'interior'; this.baseFov = 75;
    this.chaseYaw = 0; this.orbit = 0; this.shot = 0; this.shotT = 0; this.shotPos = new THREE.Vector3();
    this.noise = 0; this.fov = 75;
    this._v = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._p = {};
  }

  setMode(m) { this.mode = m; this.shotT = 0; }

  /** veh = physics Vehicle, car = carModel API (root already positioned for this frame). */
  update(dt, veh, car, look, opt) {
    const cam = this.camera, root = car.root, spd = Math.abs(veh.u);
    root.updateMatrixWorld(true);
    const theta = -veh.psi, fwd = new THREE.Vector3(-Math.sin(theta), 0, -Math.cos(theta)), right = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta));
    const pos = root.position;
    this.noise += dt * (20 + spd);
    const shake = (opt.shake * clamp(spd / 70, 0, 1) + (opt.impact || 0) * 0.8) * 0.004;
    let tFov = this.baseFov;

    if (this.mode === 'interior') {
      const eye = car.tilt.localToWorld(this._v.copy(car.eye));
      eye.x += Math.sin(this.noise * 1.3) * shake; eye.y += Math.sin(this.noise * 1.9) * shake;
      // slight head movement with g-forces
      const lat = clamp(-veh.ay * 0.004, -0.05, 0.05), lon = clamp(-veh.ax * 0.003, -0.04, 0.04);
      eye.addScaledVector(right, lat).addScaledVector(fwd, lon);
      cam.position.copy(eye);
      this._e.set(root.rotation.x * 0.7 + look.pitch + veh.ax * 0.0015, root.rotation.y + look.yaw - veh.steer * 0.25, root.rotation.z * 0.45, 'YXZ');
      cam.quaternion.setFromEuler(this._e);
      tFov = this.baseFov + clamp(spd * 0.05, 0, 6);
    } else if (this.mode === 'chase') {
      const vel = veh.worldVel({});
      const velYaw = Math.atan2(-vel.x, -vel.z); // three yaw of the velocity direction
      const tgt = spd > 6 ? theta + angleDiff(velYaw, theta) * 0.35 : theta;
      this.chaseYaw += angleDiff(tgt, this.chaseYaw) * (1 - Math.exp(-dt * 5)) + 0;
      const dist = 7.4 + spd * 0.02, h = 2.2 + spd * 0.004;
      const back = new THREE.Vector3(Math.sin(this.chaseYaw), 0, Math.cos(this.chaseYaw));
      const want = this._v.copy(pos).addScaledVector(back, dist); want.y = pos.y + h;
      cam.position.lerp(want, 1 - Math.exp(-dt * 9));
      cam.position.x += Math.sin(this.noise) * shake * 2;
      const look = new THREE.Vector3().copy(pos).addScaledVector(fwd, 5); look.y = pos.y + 1.1;
      cam.lookAt(look);
      tFov = this.baseFov - 8 + clamp(spd * 0.14, 0, 14);
    } else if (this.mode === 'cinematic') {
      this.shotT -= dt;
      if (this.shotT <= 0) {
        this.shot = (this.shot + 1 + Math.floor(Math.random() * 2)) % 5; this.shotT = 4 + Math.random() * 3;
        if (this.shot === 2) { // roadside camera ahead of the car
          const s = veh.road ? veh.road.s : -veh.z; Road.roadPoint(s + 50 + Math.random() * 25, Road.ROAD_HALF + 2.5 + Math.random() * 2, this._p);
          this.shotPos.set(this._p.x, this._p.y + 1.1 + Math.random() * 1.2, this._p.z);
        }
        this.shotSide = Math.random() < 0.5 ? -1 : 1;
      }
      const t = 4 - this.shotT;
      const target = this._v.copy(pos); target.y += 0.8;
      const aim = new THREE.Vector3().copy(target);
      switch (this.shot) {
        case 0: cam.position.copy(pos).addScaledVector(fwd, 5.2 + t * 0.4).addScaledVector(right, this.shotSide * 2.6); cam.position.y = pos.y + 0.55; tFov = 55; break;
        case 1: cam.position.copy(pos).addScaledVector(fwd, -11 - t * 0.5); cam.position.y = pos.y + 3.6; tFov = 48; break;
        case 2: cam.position.copy(this.shotPos); tFov = 28; break;
        case 3: cam.position.copy(pos).addScaledVector(fwd, 2.5).addScaledVector(right, 0.25); cam.position.y = pos.y + 0.42; aim.copy(pos).addScaledVector(fwd, 40); aim.y = pos.y + 0.8; tFov = 82; break;
        default: cam.position.copy(pos).addScaledVector(right, this.shotSide * 4.6).addScaledVector(fwd, Math.sin(t * 0.7) * 2.5); cam.position.y = pos.y + 1.0; tFov = 42;
      }
      cam.lookAt(aim);
    } else { // orbit: main menu / garage
      this.orbit += dt * 0.25;
      const r = opt.orbitRadius || 7, a = 2.7 + Math.sin(this.orbit) * 1.0; // sweeps across the front of the car
      cam.position.set(pos.x + Math.sin(a) * r, pos.y + 1.6 + Math.sin(a * 0.7) * 0.4, pos.z + Math.cos(a) * r);
      const l = new THREE.Vector3(pos.x, pos.y + 0.65, pos.z).addScaledVector(right, opt.orbitShift || 0); cam.lookAt(l); tFov = 40;
    }
    this.fov += (tFov - this.fov) * clamp(dt * 3, 0, 1);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
}
