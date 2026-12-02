// Road geometry. The road runs toward -Z; "s" is the distance travelled along it.
// d is the lateral offset from the median: positive = right of travel (our carriageway),
// negative = oncoming carriageway.
export const LANE_W = 3.6;
export const MEDIAN = 0.45;
export const LANES = 3;
export const ROAD_HALF = MEDIAN + LANE_W * LANES + 2.15; // asphalt incl. shoulder (13.4)

export const laneCenter = (i) => MEDIAN + LANE_W * (i + 0.5);

const xr = (s) => 160 * Math.sin(s / 1400) + 60 * Math.sin(s / 520 + 2) + 12 * Math.sin(s / 170 + 1);
const dxr = (s) => (160 / 1400) * Math.cos(s / 1400) + (60 / 520) * Math.cos(s / 520 + 2) + (12 / 170) * Math.cos(s / 170 + 1);
const yr = (s) => 5 * Math.sin(s / 650) + 3 * Math.sin(s / 230 + 1);
const dyr = (s) => (5 / 650) * Math.cos(s / 650) + (3 / 230) * Math.cos(s / 230 + 1);
const X0 = xr(0);
const Y0 = yr(0);

export const roadX = (s) => xr(s) - X0;
export const roadDX = (s) => dxr(s);
export const roadY = (s) => yr(s) - Y0;
export const roadDY = (s) => dyr(s);
export const roadHeading = (s) => Math.atan(dxr(s)); // heading psi (SAE, + = right turn)

/** World point for road coords (s, d). */
export function roadPoint(s, d, out = {}) {
  const dx = dxr(s);
  const n = Math.hypot(1, dx);
  out.x = roadX(s) + d / n;
  out.z = -s + (d * dx) / n;
  out.y = roadY(s);
  out.psi = Math.atan(dx);
  return out;
}

/** Road coords of a world point. */
export function toRoad(x, z, out = {}) {
  let s = -z;
  let n = 1;
  let dx = 0;
  for (let i = 0; i < 3; i++) {
    dx = dxr(s);
    n = Math.hypot(1, dx);
    const px = roadX(s);
    const pz = -s;
    s += ((x - px) * (dx / n) + (z - pz) * (-1 / n)) / n;
  }
  dx = dxr(s);
  n = Math.hypot(1, dx);
  out.s = s;
  out.d = (x - roadX(s)) / n + ((z + s) * dx) / n;
  out.psi = Math.atan(dx);
  out.y = roadY(s);
  out.slope = dyr(s) / n;
  out.nx = 1 / n; // right-of-travel unit vector
  out.nz = dx / n;
  return out;
}
