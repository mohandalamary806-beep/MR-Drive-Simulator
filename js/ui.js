import { I18N } from './settings.js';
import { CARS, carById } from './cars.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const SCHEMA = [
  { tab: 'graphics', key: 'quality', type: 'select', opts: ['low', 'medium', 'high', 'ultra'] },
  { tab: 'graphics', key: 'resScale', type: 'range', min: 0.5, max: 1.5, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { tab: 'graphics', key: 'fov', type: 'range', min: 55, max: 110, step: 1, fmt: (v) => v + '°' },
  { tab: 'graphics', key: 'timeOfDay', type: 'select', opts: ['day', 'sunset', 'night'] },
  { tab: 'graphics', key: 'cameraShake', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { tab: 'graphics', key: 'fpsLimit', type: 'select', opts: [0, 30, 60, 120], label: (o) => (o === 0 ? 'unlimited' : o) },
  { tab: 'graphics', key: 'showFps', type: 'toggle' },
  { tab: 'graphics', key: 'fullscreen', type: 'toggle' },
  { tab: 'audio', key: 'master', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) },
  { tab: 'audio', key: 'engine', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) },
  { tab: 'audio', key: 'music', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) },
  { tab: 'audio', key: 'sfx', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) },
  { tab: 'gameplay', key: 'transmission', type: 'select', opts: ['auto', 'manual'] },
  { tab: 'gameplay', key: 'abs', type: 'toggle' },
  { tab: 'gameplay', key: 'tc', type: 'toggle' },
  { tab: 'gameplay', key: 'assist', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { tab: 'gameplay', key: 'steerSens', type: 'range', min: 0.5, max: 2, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  { tab: 'gameplay', key: 'traffic', type: 'select', opts: [0, 1, 2, 3], label: (o) => 't' + o },
  { tab: 'gameplay', key: 'units', type: 'select', opts: ['kmh', 'mph'] },
  { tab: 'gameplay', key: 'hud', type: 'toggle' },
  { tab: 'gameplay', key: 'lang', type: 'select', opts: ['en', 'ar'], label: (o) => (o === 'en' ? 'English' : 'العربية'), raw: true },
];
const KEYS = [['W / ↑', 'k_throttle'], ['S / ↓', 'k_brake'], ['A D / ← →', 'k_steer'], ['Space', 'k_hand'], ['C', 'k_cam'], ['Mouse drag', 'k_look'], ['E / Q', 'k_shift'], ['T', 'k_trans'], ['L', 'k_lights'], ['H', 'k_horn'], ['R', 'k_reset'], ['M', 'k_music'], ['Esc / P', 'k_pause'], ['F3', 'k_fps'], ['F11', 'k_full']];

export class UI {
  constructor(settings, cb) {
    this.s = settings; this.cb = cb; this.tab = 'graphics'; this.current = 'loading'; this.prev = 'main'; this.carIdx = Math.max(0, CARS.findIndex((c) => c.id === settings.car));
    this.toastT = 0; this.updState = { state: 'idle' }; this.version = '';
    this.gauge = $('#gauge').getContext('2d');
    $('#upd-open').onclick = () => cb.update && cb.update.openReleases();
    this.buildTabs(); this.applyLang(); this.buildGarage();
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      cb.click && cb.click(); this.go(b.dataset.go);
    });
    document.addEventListener('keydown', (e) => {
      if (!['main', 'garage', 'pause', 'settings'].includes(this.current)) return;
      const btns = $$('#screen-' + this.current + ' button:not(.round), #screen-' + this.current + ' select').filter((b) => b.offsetParent);
      const i = btns.indexOf(document.activeElement);
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { const n = (i + (e.code === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length; btns[n].focus(); }
      if (e.code === 'ArrowLeft' && this.current === 'garage') this.cycleCar(-1);
      if (e.code === 'ArrowRight' && this.current === 'garage') this.cycleCar(1);
      if (e.code === 'Escape' && this.current === 'settings') this.go('back');
    });
  }

  t(k) { return (I18N[this.s.lang] && I18N[this.s.lang][k]) || I18N.en[k] || k; }

  applyLang() {
    document.documentElement.lang = this.s.lang; document.documentElement.dir = this.s.lang === 'ar' ? 'rtl' : 'ltr';
    $$('[data-t]').forEach((el) => (el.textContent = this.t(el.dataset.t)));
    this.buildTabs(); this.buildSettings(); this.renderGarage();
    if (this.current === 'update') this.renderUpdate(this.updState);
  }

  show(name) {
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    this.current = name;
    $('#shade').className = name === 'loading' ? 'solid' : name === 'main' || name === 'garage' ? 'menu' : name === 'none' ? 'off' : 'dim';
    const first = $('#screen-' + name + ' button:not(.round):not(.back)'); if (first && name !== 'settings') setTimeout(() => first.focus({ preventScroll: true }), 30);
  }

  go(what) {
    const cb = this.cb;
    switch (what) {
      case 'start': cb.start(); break;
      case 'garage': this.show('garage'); cb.preview(); break;
      case 'main': this.show('main'); cb.preview(); break;
      case 'settings': this.prev = this.current; this.show('settings'); break;
      case 'update': this.prev = this.current; this.show('update'); this.openUpdate(); break;
      case 'back': this.show(this.prev || 'main'); break;
      case 'resume': cb.resume(); break;
      case 'restart': cb.restart(); break;
      case 'mainmenu': cb.mainMenu(); break;
      case 'quit': cb.quit(); break;
    }
  }

  // ---------- settings ----------
  buildTabs() {
    const el = $('#tabs'); el.innerHTML = '';
    for (const tab of ['graphics', 'audio', 'gameplay', 'controls', 'credits']) {
      const b = document.createElement('button'); b.textContent = this.t(tab); b.className = tab === this.tab ? 'on' : '';
      b.onclick = () => { this.tab = tab; this.buildTabs(); this.buildSettings(); this.cb.click && this.cb.click(); };
      el.appendChild(b);
    }
  }
  buildSettings() {
    const body = $('#settings-body'); body.innerHTML = '';
    if (this.tab === 'credits') {
      const g = document.createElement('div'); g.className = 'credits';
      g.innerHTML = `<div><b>BMW M5 F90</b><br>“2018 Bmw M5 F90” by Res1n — CC BY 4.0<br><span class="u">sketchfab.com/Res1n</span></div>
        <div><b>Road props</b><br>City Kit (Roads) by Kenney — CC0<br><span class="u">kenney.nl</span></div>
        <div><b>Asphalt &amp; sky</b><br>asphalt_02 and german_town_street by Poly Haven — CC0<br><span class="u">polyhaven.com</span></div>
        <div><b>Engine</b><br>three.js (MIT) · Electron (MIT)</div>
        <div class="muted">BMW, Mercedes-Benz and AMG are trademarks of their respective owners. Non-commercial fan project.</div>`;
      body.appendChild(g); return;
    }
    if (this.tab === 'controls') {
      const g = document.createElement('div'); g.className = 'keys';
      KEYS.forEach(([k, a]) => { g.insertAdjacentHTML('beforeend', `<kbd>${k}</kbd><span>${this.t(a)}</span>`); });
      body.appendChild(g); const p = document.createElement('p'); p.className = 'muted pad'; p.textContent = this.t('k_pad'); body.appendChild(p); return;
    }
    for (const it of SCHEMA.filter((x) => x.tab === this.tab)) {
      const row = document.createElement('label'); row.className = 'row';
      const name = document.createElement('span'); name.textContent = this.t(it.key); row.appendChild(name);
      const val = this.s[it.key]; let ctl;
      if (it.type === 'range') {
        const wrap = document.createElement('div'); wrap.className = 'rng';
        ctl = document.createElement('input'); ctl.type = 'range'; ctl.min = it.min; ctl.max = it.max; ctl.step = it.step; ctl.value = val;
        const out = document.createElement('output'); out.textContent = it.fmt(+val);
        const fill = () => ctl.style.setProperty('--p', ((ctl.value - it.min) / (it.max - it.min)) * 100 + '%'); fill();
        ctl.oninput = () => { out.textContent = it.fmt(+ctl.value); fill(); this.change(it.key, +ctl.value); };
        wrap.append(ctl, out); row.appendChild(wrap);
      } else if (it.type === 'select') {
        ctl = document.createElement('select');
        it.opts.forEach((o) => { const op = document.createElement('option'); op.value = o; const l = it.label ? it.label(o) : o; op.textContent = it.raw ? l : this.t(String(l)); if (String(o) === String(val)) op.selected = true; ctl.appendChild(op); });
        ctl.onchange = () => { const v = typeof it.opts[0] === 'number' ? +ctl.value : ctl.value; this.change(it.key, v); };
        row.appendChild(ctl);
      } else {
        ctl = document.createElement('button'); ctl.type = 'button'; ctl.className = 'toggle' + (val ? ' on' : ''); ctl.setAttribute('role', 'switch'); ctl.setAttribute('aria-checked', !!val);
        ctl.innerHTML = '<i></i>';
        ctl.onclick = (e) => { e.preventDefault(); const v = !this.s[it.key]; ctl.classList.toggle('on', v); ctl.setAttribute('aria-checked', v); this.change(it.key, v); this.cb.click && this.cb.click(); };
        row.appendChild(ctl);
      }
      body.appendChild(row);
    }
  }
  change(key, v) { this.s[key] = v; if (key === 'lang') this.applyLang(); this.cb.setting(key, v); }

  // ---------- garage ----------
  buildGarage() {
    $('#g-prev').onclick = () => this.cycleCar(-1); $('#g-next').onclick = () => this.cycleCar(1);
    this.renderGarage();
  }
  cycleCar(d) {
    this.carIdx = (this.carIdx + d + CARS.length) % CARS.length; this.s.color = 0; this.s.car = CARS[this.carIdx].id;
    this.renderGarage(); this.cb.carChanged(); this.cb.click && this.cb.click();
  }
  renderGarage() {
    const c = CARS[this.carIdx]; if (!c) return;
    $('#g-brand').textContent = c.brand; $('#g-name').textContent = c.name; $('#g-tag').textContent = c.tag;
    const mx = { hp: 700, torque: 900, zero: 6, top: 330, weight: 2300 };
    const stat = (label, text, frac) => `<div class="stat"><span>${label}</span><b>${text}</b><i style="--f:${Math.round(frac * 100)}%"></i></div>`;
    const peak = Math.round(c.peakTorque);
    $('#g-stats').innerHTML =
      stat(this.t('power'), c.hp + ' hp', c.hp / mx.hp) + stat(this.t('torque'), peak + ' Nm', peak / mx.torque) +
      stat(this.t('zero'), c.zeroTo100.toFixed(1) + ' s', 1 - (c.zeroTo100 - 2.5) / 3.5) + stat(this.t('top'), c.maxKph + ' km/h', c.maxKph / mx.top) +
      stat(this.t('weight'), c.mass + ' kg', c.mass / mx.weight) + stat(this.t('drivetrain'), c.driveFront > 0 ? this.t('awd') : this.t('rwd'), c.driveFront > 0 ? 0.9 : 0.6);
    const sw = $('#g-colors'); sw.innerHTML = '';
    c.colors.forEach((hex, i) => {
      const b = document.createElement('button'); b.className = 'sw' + (i === this.s.color ? ' on' : ''); b.style.background = '#' + hex.toString(16).padStart(6, '0'); b.setAttribute('aria-label', this.t('color') + ' ' + (i + 1));
      b.onclick = () => { this.s.color = i; this.renderGarage(); this.cb.carChanged(); this.cb.click && this.cb.click(); };
      sw.appendChild(b);
    });
  }

  // ---------- updates ----------
  setVersion(v) { this.version = v; const el = $('#ver'); if (el) el.textContent = 'v' + v; }
  openUpdate() {
    const s = this.updState.state;
    if (!this.cb.hasNative) { this.renderUpdate({ state: 'nobrowser' }); return; }
    if (['available', 'downloading', 'ready'].includes(s)) this.renderUpdate(this.updState);
    else { this.renderUpdate({ state: 'checking' }); this.cb.update.check(); }
  }
  setUpdateState(s) {
    this.updState = s;
    const b = $('.menu button[data-go=update]'); if (b) b.classList.toggle('has-update', ['available', 'downloading', 'ready'].includes(s.state));
    if (this.current === 'update') this.renderUpdate(s);
  }
  renderUpdate(s) {
    const t = (k) => this.t(k), text = $('#upd-text'), bar = $('#upd-bar'), wrap = bar.parentElement, prim = $('#upd-primary'), open = $('#upd-open'), notes = $('#upd-notes');
    wrap.classList.remove('busy'); bar.style.width = '0%'; notes.textContent = ''; prim.style.display = 'none'; open.style.display = 'none'; prim.disabled = false;
    $('#upd-ver').textContent = this.version ? `${t('upd_current')}: v${this.version}` : '';
    const recheck = () => { this.renderUpdate({ state: 'checking' }); this.cb.update.check(); };
    switch (s.state) {
      case 'checking': wrap.classList.add('busy'); text.textContent = t('upd_checking'); break;
      case 'available': text.textContent = `${t('upd_available')} (v${s.version})`; notes.textContent = s.notes || ''; prim.textContent = t('upd_install'); prim.style.display = ''; prim.onclick = () => { prim.disabled = true; this.cb.update.download(); }; break;
      case 'downloading': bar.style.width = (s.percent || 0) + '%'; text.textContent = `${t('upd_downloading')} ${s.percent || 0}%`; break;
      case 'ready': bar.style.width = '100%'; text.textContent = t('upd_ready'); clearTimeout(this.instT); this.instT = setTimeout(() => this.cb.update.install(), 1500); break;
      case 'uptodate': text.textContent = t('upd_uptodate'); prim.textContent = t('upd_check'); prim.style.display = ''; prim.onclick = recheck; break;
      case 'portable': text.textContent = t('upd_portable'); open.style.display = ''; break;
      case 'dev': text.textContent = t('upd_dev'); if (s.url) open.style.display = ''; break;
      case 'nobrowser': text.textContent = t('upd_nobrowser'); break;
      case 'error': text.textContent = `${t('upd_error')} ${s.message || ''}`; prim.textContent = t('upd_retry'); prim.style.display = ''; prim.onclick = recheck; if (s.url) open.style.display = ''; break;
      default: text.textContent = '';
    }
  }

  // ---------- HUD ----------
  toast(text, ms = 1800) { const el = $('#toast'); el.textContent = text; el.classList.add('show'); clearTimeout(this.toastT); this.toastT = setTimeout(() => el.classList.remove('show'), ms); }
  setLoading(f) { $('#loadbar').style.width = Math.round(f * 100) + '%'; }
  showHud(v) { $('#hud').classList.toggle('hidden', !v); }
  hudFlags(f) {
    $('#f-abs').className = f.abs ? (f.absOn ? 'act' : 'on') : ''; $('#f-tc').className = f.tc ? (f.tcOn ? 'act' : 'on') : '';
    $('#f-lights').textContent = f.lights ? '💡' : ''; $('#f-trans').textContent = f.manual ? 'M' : 'A';
  }
  setFps(txt) { $('#fps').textContent = txt; }
  setCtrlHint() { $('#ctrlhint').textContent = this.t('ctrlHint'); }

  drawGauge(d) {
    const x = this.gauge, W = 280, cx = 140, cy = 140, r = 112;
    x.clearRect(0, 0, W, W);
    const g = x.createRadialGradient(cx, cy, 20, cx, cy, 138); g.addColorStop(0, 'rgba(14,18,28,0.55)'); g.addColorStop(1, 'rgba(8,10,18,0.78)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, 132, 0, 7); x.fill();
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, f = Math.min(1, d.rpm / d.rpmMax);
    x.lineCap = 'round'; x.lineWidth = 11; x.strokeStyle = 'rgba(255,255,255,0.1)'; x.beginPath(); x.arc(cx, cy, r, a0, a1); x.stroke();
    const grad = x.createLinearGradient(30, 220, 250, 60); grad.addColorStop(0, '#4be38a'); grad.addColorStop(0.6, '#ffd24a'); grad.addColorStop(1, '#ff4a3d');
    x.strokeStyle = d.rpm > d.redline ? '#ff4a3d' : grad; x.beginPath(); x.arc(cx, cy, r, a0, a0 + (a1 - a0) * f); x.stroke();
    x.fillStyle = '#eef2f8'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '700 64px "Bahnschrift","Segoe UI",Arial'; x.fillText(Math.round(d.speed), cx, cy - 8);
    x.font = '600 15px "Bahnschrift","Segoe UI",Arial'; x.fillStyle = '#9fb0c8'; x.fillText(d.unit, cx, cy + 32);
    x.font = '700 30px "Bahnschrift","Segoe UI",Arial'; x.fillStyle = '#ffb34a'; x.fillText(d.gear, cx, cy + 70);
    x.font = '13px "Bahnschrift","Segoe UI",Arial'; x.fillStyle = '#9fb0c8'; x.fillText(Math.round(d.rpm / 10) * 10 + ' rpm', cx, cy - 56);
    const bar = $('#shiftbar'); const n = 10; if (!bar.children.length) for (let i = 0; i < n; i++) bar.appendChild(document.createElement('i'));
    const lit = Math.max(0, Math.floor(((d.rpm / d.redline - 0.72) / 0.28) * n));
    [...bar.children].forEach((el, i) => { el.className = i < lit ? (i > 7 ? 'r' : i > 4 ? 'y' : 'g') : ''; });
  }
}

export { carById };
