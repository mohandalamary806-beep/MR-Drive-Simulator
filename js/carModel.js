import * as THREE from '../vendor/three.module.js';

// Car local axes: +x right, +y up, front of the car faces -z. "f" below = distance forward of the wheelbase centre.
const mat = (o) => new THREE.MeshStandardMaterial(o);
const BLACK = () => mat({ color: 0x0b0c0e, roughness: 0.55, metalness: 0.2 });
const CHROME = () => mat({ color: 0xd8dde3, roughness: 0.18, metalness: 1 });

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function canvasTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

function profileGeo(pts, width, bevel) {
  const sh = new THREE.Shape();
  pts.forEach(([f, y], i) => (i ? sh.lineTo(f, y) : sh.moveTo(f, y)));
  sh.closePath();
  const depth = width - bevel * 2;
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 4, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2); // shape x (forward) -> -z, extrusion -> x
  return g;
}

function lowerProfile(sp) {
  const s = sp.shape, fF = sp.wheelbase / 2 + sp.ovF, fR = -(sp.wheelbase / 2 + sp.ovR);
  const R = sp.wheelR, Ra = R + 0.075, cy = R, base = 0.21, dl = Math.asin((cy - base) / Ra);
  const p = [[fR + 0.08, base], [fR, 0.36], [fR, s.tailY - 0.12], [fR + 0.14, s.tailY], [s.bf, s.tailY + 0.02], [s.wf, s.hoodY],
    [fF - 0.4, s.hoodY - 0.1], [fF - 0.05, s.noseY + 0.05], [fF, s.noseY - 0.1], [fF, 0.36], [fF - 0.08, base]];
  const arch = (fc) => { for (let k = 0; k <= 10; k++) { const t = -dl + ((Math.PI + 2 * dl) * k) / 10; p.push([fc + Ra * Math.cos(t), cy + Ra * Math.sin(t)]); } };
  arch(sp.wheelbase / 2); arch(-sp.wheelbase / 2);
  return p;
}

function bar(a, b, t, material) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const m = new THREE.Mesh(new THREE.BoxGeometry(t, t, len), material);
  m.position.copy(a).addScaledVector(d, 0.5); m.lookAt(b);
  return m;
}

function badgeTexture(kind) {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.translate(128, 128);
  if (kind === 'bmw') {
    x.fillStyle = '#0b0b0d'; x.beginPath(); x.arc(0, 0, 124, 0, 7); x.fill();
    x.fillStyle = '#e9edf2'; x.beginPath(); x.arc(0, 0, 92, 0, 7); x.fill();
    x.fillStyle = '#1b6fd0';
    x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 92, Math.PI, Math.PI * 1.5); x.fill();
    x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 92, 0, Math.PI * 0.5); x.fill();
    x.fillStyle = '#e9edf2'; x.font = 'bold 34px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    ['B', 'M', 'W'].forEach((ch, i) => { const a = Math.PI * (1.12 + i * 0.38); x.save(); x.translate(Math.cos(a) * 108, Math.sin(a) * 108); x.rotate(a + Math.PI / 2); x.fillStyle = '#e9edf2'; x.font = 'bold 30px Arial'; x.fillText(ch, 0, 0); x.restore(); });
  } else {
    x.fillStyle = '#16181b'; x.beginPath(); x.arc(0, 0, 124, 0, 7); x.fill();
    x.strokeStyle = '#dfe4ea'; x.lineWidth = 12; x.beginPath(); x.arc(0, 0, 100, 0, 7); x.stroke();
    x.fillStyle = '#dfe4ea'; x.beginPath();
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3; x.lineTo(Math.cos(a) * 98, Math.sin(a) * 98); x.lineTo(Math.cos(a + Math.PI / 3) * 8, Math.sin(a + Math.PI / 3) * 8); }
    x.closePath(); x.fill();
  }
  return canvasTex(c);
}

function carbonTexture() {
  const c = canvas(64, 64), x = c.getContext('2d');
  x.fillStyle = '#16181c'; x.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#262a31' : '#101215'; x.fillRect(i * 8, j * 8, 8, 8); }
  const t = canvasTex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 1); return t;
}

function makeWheel(R, side, caliperColor) {
  const pivot = new THREE.Group(), spin = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.275, 36).rotateZ(Math.PI / 2), mat({ color: 0x101112, roughness: 0.92 }));
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.7, R * 0.7, 0.26, 28).rotateZ(Math.PI / 2), mat({ color: 0x17191c, roughness: 0.4, metalness: 0.8 }));
  spin.add(tire, rim);
  const spokeMat = mat({ color: 0xb9c0c8, roughness: 0.25, metalness: 1 });
  for (let k = 0; k < 10; k++) {
    const g = new THREE.BoxGeometry(0.035, R * 0.62, 0.05); g.translate(0, R * 0.34, 0);
    const m = new THREE.Mesh(g, spokeMat); m.rotation.x = (k * Math.PI * 2) / 10; m.position.x = side * 0.115; spin.add(m);
  }
  const lip = new THREE.Mesh(new THREE.TorusGeometry(R * 0.7, 0.012, 8, 40).rotateY(Math.PI / 2), spokeMat); lip.position.x = side * 0.13; spin.add(lip);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.6, R * 0.6, 0.03, 28).rotateZ(Math.PI / 2), mat({ color: 0x777b82, roughness: 0.4, metalness: 0.9 }));
  disc.position.x = -side * 0.02; spin.add(disc);
  const cal = new THREE.Mesh(new THREE.BoxGeometry(0.06, R * 0.5, R * 0.55), mat({ color: caliperColor, roughness: 0.4 }));
  cal.position.set(side * 0.05, R * 0.2, -R * 0.1);
  pivot.add(spin, cal);
  return { pivot, spin };
}

/** Animated instrument cluster + infotainment textures. */
export function makeScreens(spec) {
  const cc = canvas(768, 256), cx = cc.getContext('2d'), ct = canvasTex(cc);
  const sc = canvas(512, 192), sx = sc.getContext('2d'), st = canvasTex(sc);
  const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
  function dial(x, cxp, cyp, r, frac, ticks, labelEvery, labelFn, redFrom) {
    x.lineWidth = 3; x.strokeStyle = '#2a2f38'; x.beginPath(); x.arc(cxp, cyp, r, A0, A1); x.stroke();
    for (let i = 0; i <= ticks; i++) {
      const a = A0 + ((A1 - A0) * i) / ticks, big = i % labelEvery === 0, red = redFrom != null && i >= redFrom;
      x.strokeStyle = red ? '#ff4a3d' : '#cfd6df'; x.lineWidth = big ? 3 : 1.5;
      x.beginPath(); x.moveTo(cxp + Math.cos(a) * (r - (big ? 14 : 8)), cyp + Math.sin(a) * (r - (big ? 14 : 8))); x.lineTo(cxp + Math.cos(a) * r, cyp + Math.sin(a) * r); x.stroke();
      if (big) { x.fillStyle = red ? '#ff6a5d' : '#e8edf3'; x.font = '600 17px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(labelFn(i), cxp + Math.cos(a) * (r - 30), cyp + Math.sin(a) * (r - 30)); }
    }
    const a = A0 + (A1 - A0) * Math.min(1, Math.max(0, frac));
    x.strokeStyle = '#ff3b30'; x.lineWidth = 4; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cxp - Math.cos(a) * 14, cyp - Math.sin(a) * 14); x.lineTo(cxp + Math.cos(a) * (r - 6), cyp + Math.sin(a) * (r - 6)); x.stroke();
    x.fillStyle = '#10131a'; x.beginPath(); x.arc(cxp, cyp, 9, 0, 7); x.fill();
  }
  return {
    cluster: ct, screen: st,
    draw(d) {
      const x = cx; x.fillStyle = '#05070b'; x.fillRect(0, 0, 768, 256);
      const g = x.createRadialGradient(384, 128, 20, 384, 128, 330); g.addColorStop(0, '#0e131c'); g.addColorStop(1, '#030406'); x.fillStyle = g; x.fillRect(0, 0, 768, 256);
      const mph = d.units === 'mph', maxS = mph ? 220 : 340, sp = d.kph * (mph ? 0.621 : 1);
      dial(x, 150, 132, 108, sp / maxS, maxS / 10, 4, (i) => i * 10, null);
      dial(x, 618, 132, 108, d.rpm / 8000, 16, 2, (i) => i / 2, Math.round((d.redline / 8000) * 16));
      x.fillStyle = '#eaf0f7'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '700 62px Arial'; x.fillText(d.gear, 384, 92);
      x.font = '600 20px Arial'; x.fillStyle = '#8fb7ff'; x.fillText(Math.round(sp) + (mph ? ' mph' : ' km/h'), 384, 142);
      x.fillStyle = '#7e8896'; x.font = '15px Arial'; x.fillText(d.mode, 384, 178);
      x.fillStyle = d.abs ? '#ffb020' : '#2c313a'; x.fillText('ABS', 340, 218); x.fillStyle = d.tc ? '#ffb020' : '#2c313a'; x.fillText('DSC', 384, 218); x.fillStyle = d.lights ? '#4cc3ff' : '#2c313a'; x.fillText('LIGHTS', 440, 218);
      ct.needsUpdate = true;
    },
    drawScreen(d) {
      const x = sx; x.fillStyle = '#0a0d13'; x.fillRect(0, 0, 512, 192);
      x.fillStyle = '#d6dde6'; x.font = '600 22px Arial'; x.textAlign = 'left'; x.fillText(spec.brand + ' ' + spec.name, 24, 38);
      const rows = [['4WD', spec.driveFront > 0], ['4WD Sport', spec.driveFront > 0], ['2WD', spec.driveFront === 0]];
      rows.forEach(([t, on], i) => { x.fillStyle = on ? '#e0e6ee' : '#566070'; x.font = (on ? '600 ' : '') + '20px Arial'; x.fillText(t, 36, 80 + i * 32); if (on) { x.strokeStyle = '#d33'; x.lineWidth = 2; x.strokeRect(22, 62 + i * 32, 190, 26); } });
      x.fillStyle = '#4cc3ff'; x.font = '700 44px Arial'; x.textAlign = 'right'; x.fillText(Math.round(d.kph * (d.units === 'mph' ? 0.621 : 1)), 490, 100);
      x.fillStyle = '#7e8896'; x.font = '16px Arial'; x.fillText(d.units === 'mph' ? 'mph' : 'km/h', 490, 124);
      x.fillText(d.time, 490, 40); st.needsUpdate = true;
    },
  };
}

export function buildCar(spec, colorHex) {
  const s = spec.shape, W = spec.width, fF = spec.wheelbase / 2 + spec.ovF, fR = -(spec.wheelbase / 2 + spec.ovR);
  const root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
  const P = (o, x, y, f) => { o.position.set(x, y, -f); return o; };
  const paint = new THREE.MeshPhysicalMaterial({ color: colorHex, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
  const black = BLACK(), chrome = CHROME();
  const glass = mat({ color: 0x0a0e13, roughness: 0.06, metalness: 0.9, transparent: true, opacity: 0.82 });
  const dark = mat({ color: 0x15171b, roughness: 0.75 }), trim = mat({ color: 0xffffff, map: carbonTexture(), roughness: 0.45 });
  const exterior = new THREE.Group(), interior = new THREE.Group();
  tilt.add(exterior, interior);

  // ---- shared exterior shell ----
  const body = new THREE.Mesh(profileGeo(lowerProfile(spec), W - 0.06, 0.085), paint); body.castShadow = true; body.receiveShadow = true; exterior.add(body);
  const cab = new THREE.Mesh(profileGeo([[s.wf, s.hoodY - 0.03], [s.rf, s.roofY], [s.rr, s.roofY], [s.bf, s.tailY]], 1.46, 0.08), glass); cab.castShadow = true; exterior.add(cab);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.045, s.rf - s.rr + 0.04), paint); P(roof, 0, s.roofY + 0.04, (s.rf + s.rr) / 2); roof.castShadow = true; exterior.add(roof);
  const under = new THREE.Mesh(new THREE.BoxGeometry(W - 0.25, 0.08, fF - fR - 0.5), black); P(under, 0, 0.19, (fF + fR) / 2); tilt.add(under);

  // hood piece visible from the cockpit
  const hoodPts = [[s.wf, 0.45], [s.wf, s.hoodY], [fF - 0.4, s.hoodY - 0.1], [fF - 0.05, s.noseY + 0.05], [fF, s.noseY - 0.1], [fF, 0.45]];
  const hood = new THREE.Mesh(profileGeo(hoodPts, W - 0.06, 0.05), paint); interior.add(hood);
  const bulge = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, (fF - s.wf) * 0.7), paint); P(bulge, 0, s.hoodY - 0.015, (fF + s.wf) / 2 - 0.1); interior.add(bulge);

  // ---- nose, grille, lights ----
  const fz = fF + 0.012;
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(W - 0.18, 0.025, 0.22), black); P(splitter, 0, 0.215, fF - 0.06); tilt.add(splitter);
  const intake = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.13, 0.05), black); P(intake, 0, 0.36, fz - 0.01); tilt.add(intake);
  for (const sd of [-1, 1]) { const si = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.05), black); P(si, sd * (W / 2 - 0.22), 0.42, fz - 0.01); tilt.add(si); }
  if (spec.grille === 'kidney') {
    for (const sd of [-1, 1]) {
      const fr = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.22, 0.04), chrome); P(fr, sd * 0.15, 0.6, fz); fr.rotation.z = sd * -0.08; tilt.add(fr);
      const gr = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.185, 0.05), black); P(gr, sd * 0.15, 0.6, fz + 0.005); gr.rotation.z = sd * -0.08; tilt.add(gr);
      for (let k = 0; k < 6; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.006, 0.02), dark); P(sl, sd * 0.15, 0.53 + k * 0.025, fz + 0.03); tilt.add(sl); }
    }
  } else {
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.2, 0.04), chrome); P(fr, 0, 0.61, fz); tilt.add(fr);
    const gr = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.17, 0.05), black); P(gr, 0, 0.61, fz + 0.005); tilt.add(gr);
    for (let k = -13; k <= 13; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.17, 0.03), chrome); P(sl, k * 0.034, 0.61, fz + 0.03); tilt.add(sl); }
  }
  const bt = badgeTexture(spec.badge);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), new THREE.MeshBasicMaterial({ map: bt }));
  P(badge, 0, spec.badge === 'bmw' ? s.hoodY - 0.1 : 0.7, spec.badge === 'bmw' ? fF - 0.43 : fz + 0.06); badge.rotation.x = spec.badge === 'bmw' ? -Math.PI / 2 + 0.12 : 0; tilt.add(badge);
  const rb = badge.clone(); P(rb, 0, s.tailY - 0.06, fR - 0.015); rb.rotation.set(0, Math.PI, 0); tilt.add(rb);

  const headMat = new THREE.MeshStandardMaterial({ color: 0xdde6ff, emissive: 0xaec8ff, emissiveIntensity: 0.4, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0000, emissive: 0xff1a1a, emissiveIntensity: 0.5, roughness: 0.3 });
  const revMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 });
  const spots = [];
  for (const sd of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.1), headMat); P(hl, sd * (W / 2 - 0.3), 0.71, fF - 0.2); hl.rotation.y = sd * 0.35; tilt.add(hl);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.06), headMat); P(drl, sd * (W / 2 - 0.28), 0.65, fF - 0.17); drl.rotation.y = sd * 0.35; tilt.add(drl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.05), tailMat); P(tl, sd * (W / 2 - 0.34), s.tailY - 0.1, fR - 0.01); tilt.add(tl);
    const rv = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.05), revMat); P(rv, sd * 0.42, 0.55, fR - 0.01); tilt.add(rv);
    const sp = new THREE.SpotLight(0xfff3dc, 0, 140, 0.5, 0.6, 1.2); P(sp, sd * 0.6, 0.7, fF - 0.2); tilt.add(sp);
    const tg = new THREE.Object3D(); P(tg, sd * 0.6, 0.2, fF + 30); tilt.add(tg); sp.target = tg; spots.push(sp);
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 16).rotateX(Math.PI / 2), chrome); P(ex, sd * 0.5, 0.28, fR + 0.03); tilt.add(ex);
    const ex2 = ex.clone(); P(ex2, sd * 0.37, 0.28, fR + 0.03); tilt.add(ex2);
  }
  const tbar = new THREE.Mesh(new THREE.BoxGeometry(W - 0.9, 0.025, 0.04), tailMat); P(tbar, 0, s.tailY - 0.1, fR - 0.01); tilt.add(tbar);
  const diff = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.14, 0.12), black); P(diff, 0, 0.3, fR + 0.03); tilt.add(diff);
  for (const sd of [-1, 1]) { const sk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, fF - fR - 1.6), black); P(sk, sd * (W / 2 - 0.02), 0.27, 0); tilt.add(sk); }
  if (s.spoiler === 'wing') {
    const wg = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.03, 0.34), black); P(wg, 0, s.tailY + 0.2, fR + 0.45); wg.castShadow = true; tilt.add(wg);
    for (const sd of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.06), black); P(st, sd * 0.45, s.tailY + 0.1, fR + 0.5); tilt.add(st); }
  } else { const lp = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.035, 0.12), black); P(lp, 0, s.tailY + 0.025, fR + 0.12); tilt.add(lp); }

  // mirrors
  const mirrors = [];
  for (const sd of [-1, 1]) {
    const mg = new THREE.Group();
    const mh = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.07, 0.15), paint); const mm = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.06, 0.01), mat({ color: 0x59656f, roughness: 0.05, metalness: 1 }));
    mm.position.z = 0.076; mg.add(mh, mm); P(mg, sd * (W / 2 + 0.03), s.hoodY + 0.06, s.wf - 0.28); mg.rotation.y = sd * -0.12; tilt.add(mg); mirrors.push(mg);
  }

  // ---- wheels ----
  const wheels = [];
  const caliper = spec.badge === 'bmw' ? 0x1c6fd0 : 0xd22b1f;
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sd, fr]) => {
    const w = makeWheel(spec.wheelR, sd, caliper);
    P(w.pivot, sd * (spec.track / 2), spec.wheelR, fr * (spec.wheelbase / 2)); tilt.add(w.pivot);
    w.pivot.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    wheels.push({ pivot: w.pivot, spin: w.spin, front: fr > 0 });
  });

  // ---- cockpit (interior view only) ----
  const eyeF = s.rf - 0.25, eyeY = s.roofY - 0.34, wheelF = eyeF + 0.52, dashY = s.hoodY - 0.015, drvX = -0.36;
  const leather = mat({ color: 0x23262c, roughness: 0.72 }), panel = mat({ color: 0x30343b, roughness: 0.65 }), pillar = mat({ color: 0x2a2d33, roughness: 0.85, side: THREE.DoubleSide });
  const dashD = s.wf - wheelF, dashC = (wheelF + 0.1 + s.wf + 0.1) / 2;
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.34, dashD), leather); P(dash, 0, dashY - 0.17, dashC); interior.add(dash);
  const dtop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.34), leather); P(dtop, 0, dashY + 0.005, wheelF + 0.3); interior.add(dtop);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.014, 0.2), leather); P(visor, drvX, dashY + 0.118, wheelF + 0.2); interior.add(visor);
  for (const sd of [-1, 1]) { const ck = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.12, 0.14), leather); P(ck, drvX + sd * 0.215, dashY + 0.06, wheelF + 0.2); interior.add(ck); }
  const dstrip = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.045, 0.01), trim); P(dstrip, 0, dashY - 0.1, wheelF + 0.14 - 0.02); interior.add(dstrip);
  for (const [vx, vy] of [[-0.78, 0.2], [0.0, 0.2], [0.55, 0.2]]) { /* vents */
    const vn = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.012), dark); P(vn, vx === 0 ? -0.02 : vx, dashY - 0.14, wheelF + 0.145); interior.add(vn);
  }
  const scr = makeScreens(spec);
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.14), new THREE.MeshBasicMaterial({ map: scr.cluster, toneMapped: false }));
  P(cluster, drvX, dashY + 0.05, wheelF + 0.18); cluster.rotation.x = -0.3; interior.add(cluster);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.128), new THREE.MeshBasicMaterial({ map: scr.screen, toneMapped: false }));
  P(screen, 0.2, dashY + 0.12, wheelF + 0.18); screen.rotation.x = -0.18; interior.add(screen);
  const sbox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.15, 0.03), black); P(sbox, 0.2, dashY + 0.115, wheelF + 0.205); interior.add(sbox);
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 1.5), panel); P(tunnel, 0, 0.5, eyeF - 0.1); interior.add(tunnel);
  const cons = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.5), trim); P(cons, 0, 0.66, eyeF + 0.25); interior.add(cons);
  const climate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.3), panel); P(climate, 0.12, dashY - 0.25, wheelF + 0.3); interior.add(climate);
  const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.1, 12), chrome); P(gear, 0, 0.7, eyeF + 0.1); interior.add(gear);
  // steering wheel
  const sw = new THREE.Group(), swTilt = new THREE.Group(), swRot = new THREE.Group(); sw.add(swTilt); swTilt.add(swRot);
  P(sw, drvX, eyeY - 0.27, wheelF); swTilt.rotation.x = -0.38;
  const rimMat = mat({ color: 0x1c1e22, roughness: 0.5 });
  swRot.add(new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.021, 14, 44), rimMat));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 8, 40), chrome); ring.position.z = 0.02; swRot.add(ring);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.035, 28).rotateX(Math.PI / 2), rimMat); swRot.add(hub);
  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.04, 28), new THREE.MeshBasicMaterial({ map: bt })); logo.position.z = 0.019; swRot.add(logo);
  const spokeM = mat({ color: 0x9aa1ab, roughness: 0.3, metalness: 0.9 });
  for (const sd of [-1, 1]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.02), spokeM); sp.position.set(sd * 0.115, -0.005, 0); swRot.add(sp); const bt2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.024, 0.01), mat({ color: 0xd62020, roughness: 0.4 })); bt2.position.set(sd * 0.06, 0.07, 0.012); swRot.add(bt2); }
  const sp3 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.02), spokeM); sp3.position.set(0, -0.1, 0); swRot.add(sp3);
  const pad = mat({ color: 0xc9ced6, roughness: 0.25, metalness: 1 });
  for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.09, 0.01), pad); p.position.set(sd * 0.13, 0.0, -0.03); swTilt.add(p); }
  interior.add(sw);
  // seats
  for (const sx of [drvX, 0.36]) {
    const cu = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.52), leather); P(cu, sx, 0.46, eyeF - 0.18); interior.add(cu);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 0.12), leather); P(bk, sx, 0.82, eyeF - 0.46); bk.rotation.x = -0.18; interior.add(bk);
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.1), leather); P(hd, sx, 1.22, eyeF - 0.52); interior.add(hd);
  }
  const rear = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.5, 0.18), leather); P(rear, 0, 0.78, s.rr - 0.1); interior.add(rear);
  const rseat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 0.5), leather); P(rseat, 0, 0.46, s.rr + 0.3); interior.add(rseat);
  // cabin shell: floor, doors, pillars, headliner
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, s.wf - s.rr + 0.2), mat({ color: 0x0a0b0d, roughness: 1 })); P(floor, 0, 0.34, (s.wf + s.rr) / 2); interior.add(floor);
  const fw = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 0.04), panel); P(fw, 0, 0.7, s.wf + 0.04); interior.add(fw);
  for (const sd of [-1, 1]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, s.wf - s.rr - 0.1), panel); P(door, sd * 0.82, 0.7, (s.wf + s.rr) / 2); interior.add(door);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.7), trim); P(arm, sd * 0.77, 0.9, eyeF - 0.15); interior.add(arm);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, s.wf - s.rr - 0.3), pillar); P(sill, sd * 0.83, s.hoodY - 0.02, (s.wf + s.rr) / 2 - 0.1); interior.add(sill);
    interior.add(((a, b) => bar(a, b, 0.085, pillar))(new THREE.Vector3(sd * 0.77, s.hoodY - 0.01, -(s.wf - 0.02)), new THREE.Vector3(sd * 0.69, s.roofY - 0.02, -s.rf))); // A pillar
    interior.add(((a, b) => bar(a, b, 0.06, pillar))(new THREE.Vector3(sd * 0.7, s.roofY - 0.02, -s.rf), new THREE.Vector3(sd * 0.69, s.roofY - 0.02, -s.rr))); // roof rail
    interior.add(((a, b) => bar(a, b, 0.08, pillar))(new THREE.Vector3(sd * 0.78, s.hoodY - 0.01, -(eyeF - 0.55)), new THREE.Vector3(sd * 0.7, s.roofY - 0.02, -(eyeF - 0.5)))); // B pillar
    interior.add(((a, b) => bar(a, b, 0.1, pillar))(new THREE.Vector3(sd * 0.76, s.tailY, -(s.bf + 0.05)), new THREE.Vector3(sd * 0.68, s.roofY - 0.02, -s.rr))); // C pillar
  }
  const liner = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.03, s.rf - s.rr + 0.15), mat({ color: 0x1b1c20, roughness: 1 })); P(liner, 0, s.roofY - 0.03, (s.rf + s.rr) / 2); interior.add(liner);
  const wsHead = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 0.07), pillar); P(wsHead, 0, s.roofY - 0.04, s.rf - 0.02); interior.add(wsHead);
  const rvm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.065, 0.035), black); P(rvm, 0, s.roofY - 0.12, s.rf - 0.1); interior.add(rvm);
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.02), black); P(stalk, 0, s.roofY - 0.08, s.rf - 0.06); interior.add(stalk);

  const eye = new THREE.Vector3(drvX, eyeY, -eyeF);

  const api = {
    root, tilt, wheels, eye, spots, paint, spec, mirrors,
    setView(isInterior) { interior.visible = isInterior; exterior.visible = !isInterior; },
    setColor(hex) { paint.color.setHex(hex); },
    setHeadlights(on) { headMat.emissiveIntensity = on ? 2.2 : 0.4; spots.forEach((p) => (p.intensity = on ? 90 : 0)); },
    updateScreens(d, full) { scr.draw(d); if (full) scr.drawScreen(d); },
    animate(dt, veh, brake, reverse, tl) {
      wheels.forEach((w, i) => { w.spin.rotation.x -= veh.omega[i] * dt; if (w.front) w.pivot.rotation.y = -veh.steer; });
      swRot.rotation.z = -veh.steer * 11;
      tailMat.emissiveIntensity = brake > 0.05 ? 3.2 : tl ? 1.4 : 0.5;
      revMat.emissiveIntensity = reverse ? 2.5 : 0;
    },
    dispose() { root.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); },
  };
  api.setView(true);
  return api;
}
