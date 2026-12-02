// Keyboard + gamepad + mouse-look input with analog smoothing for keyboard driving.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F3', 'F5']);

export class Input {
  constructor(target) {
    this.keys = {};
    this.pressed = new Set();
    this.gpPrev = [];
    this.throttle = 0; this.brake = 0; this.steer = 0; this.handbrake = 0;
    this.look = { yaw: 0, pitch: 0, drag: false };
    this.enabled = true;
    window.addEventListener('keydown', (e) => {
      if (BLOCK.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true; this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.look.drag = false; });
    target.addEventListener('pointerdown', (e) => { if (this.enabled && e.button === 0) { this.look.drag = true; } });
    window.addEventListener('pointerup', () => { this.look.drag = false; });
    window.addEventListener('pointermove', (e) => {
      if (!this.look.drag) return;
      this.look.yaw = clamp(this.look.yaw - e.movementX * 0.004, -1.9, 1.9);
      this.look.pitch = clamp(this.look.pitch - e.movementY * 0.004, -0.6, 0.6);
    });
  }

  down(...codes) { return codes.some((c) => this.keys[c]); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); }

  /** Returns gamepad button edges as pseudo key codes in `this.pressed`. */
  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find((p) => p && p.connected);
    if (!gp) { this.pad = null; return; }
    this.pad = gp;
    const map = { 3: 'PadCamera', 5: 'PadUp', 4: 'PadDown', 9: 'PadPause', 2: 'PadLights', 1: 'PadReset' };
    gp.buttons.forEach((b, i) => {
      const was = this.gpPrev[i] || false;
      if (b.pressed && !was && map[i]) this.pressed.add(map[i]);
      this.gpPrev[i] = b.pressed;
    });
  }

  update(dt, speed, sens = 1) {
    this.pollPad();
    let thrT = 0, brkT = 0, steerT = 0, hb = 0;
    if (this.enabled) {
      if (this.down('KeyW', 'ArrowUp')) thrT = 1;
      if (this.down('KeyS', 'ArrowDown')) brkT = 1;
      if (this.down('KeyD', 'ArrowRight')) steerT += 1;
      if (this.down('KeyA', 'ArrowLeft')) steerT -= 1;
      if (this.down('Space')) hb = 1;
    }
    let analog = false;
    if (this.pad && this.enabled) {
      const g = this.pad;
      const ax = Math.abs(g.axes[0]) > 0.08 ? g.axes[0] : 0;
      if (ax) { steerT = ax; analog = true; }
      const rt = g.buttons[7] ? g.buttons[7].value : 0, lt = g.buttons[6] ? g.buttons[6].value : 0;
      if (rt > 0.03) thrT = Math.max(thrT, rt);
      if (lt > 0.03) brkT = Math.max(brkT, lt);
      if (g.buttons[0] && g.buttons[0].pressed) hb = 1;
    }
    // pedals ramp like feet, not switches
    this.throttle += clamp(thrT - this.throttle, -dt * 4.5, dt * 3.2);
    this.brake += clamp(brkT - this.brake, -dt * 6, dt * 5);
    this.handbrake = hb;
    // steering: analog passes straight through, keyboard is rate limited and speed sensitive
    if (analog) this.steer += (steerT - this.steer) * clamp(dt * 20, 0, 1);
    else {
      const k = sens / (1 + speed / 38);
      const rate = (steerT !== 0 && Math.sign(steerT) !== Math.sign(this.steer) && this.steer !== 0 ? 6 : steerT !== 0 ? 2.6 : 4.2) * k;
      this.steer += clamp(steerT - this.steer, -dt * rate, dt * rate);
    }
    // look returns to centre when released
    if (!this.look.drag) {
      const f = clamp(dt * 4, 0, 1);
      this.look.yaw -= this.look.yaw * f; this.look.pitch -= this.look.pitch * f;
    }
  }
}
