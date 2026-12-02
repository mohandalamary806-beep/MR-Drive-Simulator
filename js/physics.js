// Vehicle dynamics (SAE axes: x forward, y right, yaw rate r positive = turning right).
// 4 wheels with load transfer, saturating tyre curve + friction ellipse, tyre relaxation,
// turbo engine torque curve, automatic/manual gearbox, ABS / traction control, aero, slope.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
export const GRAV = 9.81;
const RHO = 1.2;

function torqueAt(spec, rpm) {
  const p = spec.torque;
  if (rpm <= p[0][0]) return spec.peakTorque * p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (rpm <= p[i][0]) {
      const t = (rpm - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      return spec.peakTorque * lerp(p[i - 1][1], p[i][1], t);
    }
  }
  return 0;
}

export class Vehicle {
  constructor(spec) {
    this.setSpec(spec);
    this.options = { auto: true, abs: true, tc: true, assist: 0.5 };
    this.reset(0, 0, 0, 0);
  }

  setSpec(spec) {
    this.spec = spec;
    const L = spec.wheelbase;
    this.b = L * spec.fw; // CG -> rear axle
    this.a = L - this.b; // CG -> front axle
    this.Iz = 0.85 * spec.mass * this.a * this.b;
    const t = spec.track / 2;
    this.wheels = [
      { x: this.a, y: -t, front: true },
      { x: this.a, y: t, front: true },
      { x: -this.b, y: -t, front: false },
      { x: -this.b, y: t, front: false },
    ];
  }

  reset(x, z, psi, speed = 0) {
    this.x = x; this.z = z; this.psi = psi;
    this.u = speed; this.v = 0; this.r = 0;
    this.steer = 0; this.gear = 1; this.rpm = this.spec.idle;
    const g = this.spec.gears; for (let i = g.length - 1; i >= 0; i--) { if ((speed / this.spec.wheelR) * 9.549 * g[i] * this.spec.final < this.spec.redline * 0.6) { this.gear = i + 1; break; } }
    if (speed > 1) this.rpm = Math.max(this.spec.idle, (speed / this.spec.wheelR) * 9.549 * this.gearRatio());
    this.shiftTimer = 0; this.revTimer = 0; this.fwdTimer = 0;
    this.ax = 0; this.ay = 0; this.slope = 0;
    this.fyLag = [0, 0, 0, 0];
    this.omega = [0, 1, 2, 3].map(() => speed / this.spec.wheelR); // wheel angular speeds (rad/s)
    this.spin = [0, 0, 0, 0];
    this.slip = 0; this.absActive = false; this.tcActive = false; this.limiter = false;
    this.thr = 0; this.brk = 0; this.shifted = false;
  }

  get kph() { return Math.abs(this.u) * 3.6; }
  get gearCount() { return this.spec.gears.length; }
  get headingTheta() { return -this.psi; } // three.js yaw
  worldVel(out = {}) {
    const c = Math.cos(this.psi), s = Math.sin(this.psi);
    out.x = this.u * s + this.v * c;
    out.z = -this.u * c + this.v * s;
    return out;
  }
  setWorldVel(vx, vz) {
    const c = Math.cos(this.psi), s = Math.sin(this.psi);
    this.u = vx * s - vz * c;
    this.v = vx * c + vz * s;
  }

  shift(dir) {
    if (this.options.auto) return;
    const n = this.spec.gears.length;
    if (dir > 0 && this.gear < n) {
      if (this.gear === -1 && Math.abs(this.u) > 2) return;
      this.gear++; this.shiftTimer = 0.18; this.shifted = true;
    } else if (dir < 0 && this.gear > -1) {
      if (this.gear <= 1 && Math.abs(this.u) > 2) return;
      this.gear--; this.shiftTimer = 0.18; this.shifted = true;
    }
  }

  gearRatio(g = this.gear) {
    if (g === 0) return 0;
    return g < 0 ? -this.spec.reverse * this.spec.final : this.spec.gears[g - 1] * this.spec.final;
  }

  update(dt, inp) {
    const s = this.spec, m = s.mass, L = s.wheelbase, R = s.wheelR, opt = this.options;
    const u = this.u, v = this.v, r = this.r;
    const spd = Math.abs(u);
    this.shifted = false;

    // ---------- pedals & automatic reverse ----------
    let thr = clamp(inp.throttle, 0, 1), brk = clamp(inp.brake, 0, 1);
    if (opt.auto) {
      if (this.gear >= 0) {
        if (this.gear === 0) this.gear = 1;
        if (brk > 0.1 && thr < 0.05 && spd < 0.8) { this.revTimer += dt; if (this.revTimer > 0.4) { this.gear = -1; this.revTimer = 0; } } else this.revTimer = 0;
      } else {
        const t = brk; brk = thr; thr = t;
        if (brk > 0.1 && thr < 0.05 && spd < 0.8) { this.fwdTimer += dt; if (this.fwdTimer > 0.3) { this.gear = 1; this.fwdTimer = 0; } } else this.fwdTimer = 0;
      }
    }
    this.thr = thr; this.brk = brk;
    const hb = clamp(inp.handbrake, 0, 1);

    // ---------- steering ----------
    const maxSteer = 0.56 / (1 + Math.pow(spd / 16, 2));
    let target = Math.sign(inp.steer) * Math.pow(Math.abs(inp.steer), 1.15) * maxSteer;
    if (opt.assist > 0 && spd > 5) target += clamp(v / Math.max(spd, 4), -0.5, 0.5) * 0.9 * opt.assist * (u > 0 ? 1 : 0);
    const lim = maxSteer * 1.4;
    target = clamp(target, -lim, lim);
    const rate = 2.2 * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
    const del = this.steer;

    // ---------- engine & gearbox ----------
    const ratio = this.gearRatio();
    const ratioAbs = Math.abs(ratio);
    const drvOmega = this.omega[2] * 0.5 + this.omega[3] * 0.5; // rear (or driven) wheel speed
    const frontShare = s.driveFront;
    const avgDriven = frontShare > 0 ? lerp(drvOmega, (this.omega[0] + this.omega[1]) * 0.5, frontShare) : drvOmega;
    const wheelRpm = Math.abs(avgDriven) * 9.549 * ratioAbs;
    let tgt;
    if (this.gear === 0) tgt = s.idle + thr * (s.redline - s.idle) * 0.95;
    else if (this.shiftTimer > 0) tgt = Math.max(s.idle, wheelRpm * 0.9 + thr * 400);
    else if ((this.gear === 1 || this.gear === -1) && wheelRpm < s.launchRpm) tgt = Math.max(wheelRpm, s.idle + (s.launchRpm - s.idle) * thr);
    else tgt = Math.max(wheelRpm, s.idle);
    this.rpm += (tgt - this.rpm) * (1 - Math.exp(-dt * (tgt > this.rpm ? 10 : 6)));
    this.rpm = clamp(this.rpm, s.idle * 0.9, s.redline + 400);

    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (opt.auto && this.gear >= 1 && this.shiftTimer <= 0) {
      const n = s.gears.length;
      const up = lerp(s.redline * 0.42, s.redline * 0.93, thr);
      const dn = 1300 + thr * 2000;
      if (this.rpm > up && this.gear < n && wheelRpm * (s.gears[this.gear] / s.gears[this.gear - 1]) > 1500) { this.gear++; this.shiftTimer = 0.22; this.shifted = true; }
      else if (this.gear > 1 && this.rpm < dn) {
        const after = wheelRpm * (s.gears[this.gear - 2] / s.gears[this.gear - 1]);
        if (after < s.redline * 0.88) { this.gear--; this.shiftTimer = 0.2; this.shifted = true; }
      }
    }

    let T = 0;
    const overRev = this.rpm > s.redline;
    this.limiter = overRev && thr > 0.5;
    if (this.shiftTimer <= 0 && this.gear !== 0) {
      const cut = clamp((s.redline + 250 - this.rpm) / 250, 0, 1);
      T = torqueAt(s, this.rpm) * thr * cut;
      if (thr < 0.05) T -= s.peakTorque * 0.1 * (this.rpm / s.redline) * (this.gear > 0 ? 1 : 0.4); // engine braking
    }
    let Fdrive = (T * ratio * 0.9) / R;
    if (spd * 3.6 > s.maxKph && Fdrive > 0 && u > 0) Fdrive *= clamp(1 - (spd * 3.6 - s.maxKph) / 4, 0, 1);
    if (this.gear < 0 && Fdrive < 0 && u < 0) Fdrive *= clamp(1 - (spd - 9) / 3, 0, 1); // reverse speed limit ~40 km/h

    // ---------- aero, resistance, slope ----------
    const q = 0.5 * RHO * u * u;
    const Fdrag = -Math.sign(u) * q * s.cd * s.area;
    const down = q * s.cl * s.area;
    const Frr = -clamp(u / 0.5, -1, 1) * 0.013 * m * GRAV;
    const Fslope = -m * GRAV * this.slope;

    // ---------- per-wheel loads ----------
    const staticF = m * GRAV * s.fw, staticR = m * GRAV * (1 - s.fw);
    const lt = (m * this.ax * s.cgH) / L; // longitudinal transfer
    const latT = (m * this.ay * s.cgH) / s.track * 0.5; // lateral transfer per axle (50/50 roll stiffness)
    const FzAxle = [staticF - lt + down * 0.4, staticR + lt + down * 0.6];
    const Fz = [FzAxle[0] / 2 + latT, FzAxle[0] / 2 - latT, FzAxle[1] / 2 + latT, FzAxle[1] / 2 - latT].map((z) => Math.max(z, 150));

    // ---------- tyres ----------
    const MU_LONG = 1.18; // tyres grip a little harder longitudinally than laterally
    const cD = Math.cos(del), sD = Math.sin(del);
    const FbTotal = brk * m * GRAV * 1.35;
    const Fmax = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const mu = this.wheels[i].front ? s.gripF : s.gripR;
      Fmax[i] = mu * Fz[i] * clamp(1 - 0.08 * (Fz[i] / ((m * GRAV) / 4) - 1), 0.75, 1.12);
    }
    // torque split with grip-aware redistribution (AWD sends the surplus to the axle that can use it)
    const fs = s.driveFront;
    const tcLimit = opt.tc ? 0.93 - 0.25 * clamp(Math.abs(this.ay) / 10, 0, 1) : 0.97;
    const capF = (Fmax[0] + Fmax[1]) * MU_LONG * tcLimit, capR = (Fmax[2] + Fmax[3]) * MU_LONG * tcLimit;
    let dF = Math.abs(Fdrive) * fs, dR = Math.abs(Fdrive) * (1 - fs);
    if (fs > 0 && fs < 1) {
      if (dR > capR) { const x = Math.min(dR - capR, Math.max(0, capF - dF)); dR -= x; dF += x; }
      else if (dF > capF) { const x = Math.min(dF - capF, Math.max(0, capR - dR)); dF -= x; dR += x; }
    }
    const dSign = Math.sign(Fdrive);

    let sumFx = 0, sumFy = 0, Mz = 0, maxSlip = 0;
    this.absActive = false; this.tcActive = false;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const front = w.front;
      const vx = u - r * w.y, vy = v + r * w.x;
      const vl = front ? vx * cD + vy * sD : vx;
      const vt = front ? -vx * sD + vy * cD : vy;
      const FmL = Fmax[i] * MU_LONG; // longitudinal limit
      const usable = FmL * 0.97;

      // drive
      let Fd = dSign * (front ? dF : dR) / 2;
      let spinning = false, over = 0;
      if (Math.abs(Fd) > usable * (opt.tc ? tcLimit / 0.97 : 1)) {
        over = Math.abs(Fd) / usable - 1;
        if (opt.tc) { this.tcActive = true; Fd = dSign * FmL * tcLimit; } else { spinning = true; Fd = dSign * FmL * 0.88; }
      }
      // brakes
      const sgn = clamp(vl / 0.6, -1, 1);
      const Fb = (FbTotal * (front ? 0.65 : 0.35)) / 2;
      const hbF = !front ? (hb * m * GRAV * 0.9) / 2 : 0;
      let locked = false;
      let brake = Fb + hbF;
      if (hbF > 0 && brake > usable * 0.8) { locked = true; brake = FmL * 0.8; }
      else if (brake > usable) {
        if (opt.abs) { brake = usable * 0.92; this.absActive = true; } else { locked = true; brake = FmL * 0.82; }
      }
      brake = Math.min(brake, (Math.abs(vl) / dt) * (m / 4));
      const Fxw = Fd - sgn * brake;

      // lateral (Pacejka-like), friction ellipse, relaxation
      const alpha = Math.atan2(vt, Math.max(Math.abs(vl), 3));
      let ell = Math.sqrt(Math.max(0.0144, 1 - Math.pow(Fxw / FmL, 2)));
      if (locked) ell = Math.min(ell, 0.35);
      const target = -Fmax[i] * Math.sin(1.5 * Math.atan(11 * alpha)) * ell;
      this.fyLag[i] += (target - this.fyLag[i]) * clamp((Math.max(Math.abs(vl), 3) * dt) / 0.55, 0, 1);
      const Fyw = this.fyLag[i];

      sumFx += front ? Fxw * cD - Fyw * sD : Fxw;
      const Fyb = front ? Fxw * sD + Fyw * cD : Fyw;
      sumFy += Fyb;
      Mz += w.x * Fyb - w.y * (front ? Fxw * cD - Fyw * sD : Fxw);

      // visual wheel speed + slip metric
      const spinT = spinning ? over * (Math.max(Math.abs(vl), 2) / R) * 1.2 : 0;
      this.spin[i] += (clamp(spinT, 0, 120) * dSign - this.spin[i]) * clamp(dt * 12, 0, 1);
      this.omega[i] = locked ? 0 : vl / R + this.spin[i];
      const sm = Math.max(Math.abs(alpha) / 0.16, locked ? 1 : 0, Math.abs(this.spin[i]) > 8 ? 1 : 0);
      if (sm > maxSlip) maxSlip = sm;
    }
    this.slip = maxSlip;

    // ---------- integrate ----------
    const Fx = sumFx + Fdrag + Frr + Fslope;
    const Fy = sumFy - clamp(v, -30, 30) * 12; // small lateral aero damping
    const axB = Fx / m, ayB = Fy / m;
    this.ax += (axB - this.ax) * clamp(dt * 10, 0, 1);
    this.ay += (ayB - this.ay) * clamp(dt * 10, 0, 1);
    const du = axB + v * r;
    const dv = ayB - u * r;
    const dr = Mz / this.Iz - r * 0.15 * (1 + spd * 0.01);
    this.u += du * dt; this.v += dv * dt; this.r += dr * dt;
    if (spd < 0.25 && thr < 0.02 && Math.abs(this.v) < 0.6) { this.u *= 0.93; this.v *= 0.9; this.r *= 0.85; }
    this.psi += this.r * dt;
    const c = Math.cos(this.psi), sn = Math.sin(this.psi);
    this.x += (this.u * sn + this.v * c) * dt;
    this.z += (-this.u * c + this.v * sn) * dt;
  }
}
