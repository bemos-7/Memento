import * as THREE from 'three';

const TAU = Math.PI * 2;
const LIGHT = new THREE.Vector3(-0.42, 0.86, 0.55).normalize();

/* deterministic prng so every reload is the same rose */
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => {
  const x = clamp((v - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

/**
 * A rose petal as a curved annular band that wraps around the flower axis.
 * u = across the petal, v = base -> rim.
 */
function petalBand({ angle, r0, r1, y0, y1, halfAngle, cup, arch, droop, twist, notch, roll, rimCurl, flare, ruffleY, ruffleR, phase }) {
  return (u, v) => {
    const s = clamp(v, 0, 1);
    const spread = 0.32 + 0.68 * smoothstep(0, 0.35, s);
    const ang = angle + u * halfAngle * spread + twist * s;
    const ease = s * s * (3 - 2 * s);
    const rimMask = smoothstep(0.75, 1, s);

    const rr =
      r0 +
      (r1 - r0) * s -
      cup * u * u * (0.1 + 0.9 * s) -
      notch * (1 - Math.abs(u)) * Math.pow(s, 4) +
      flare * smoothstep(0.78, 1, s) +
      ruffleR * Math.sin(u * 4.0 + phase) * rimMask;

    const y =
      y0 +
      (y1 - y0) * ease +
      arch * Math.sin(Math.PI * s) * (1 - u * u * 0.7) -
      droop * u * u * s * s +
      roll * u * s -
      rimCurl * rimMask * (1 - 0.35 * u * u) +
      ruffleY * Math.sin(u * 5.5 + phase) * rimMask;

    return new THREE.Vector3(Math.cos(ang) * rr, y, Math.sin(ang) * rr);
  };
}

function stemCenter(t) {
  return {
    x: 0.10 * Math.sin(t * 2.4) + 0.025 * Math.sin(t * 7.0),
    y: -0.10 - t * 1.55,
    z: 0.055 * Math.cos(t * 3.1) - 0.055,
  };
}

function leafSurface({ angle, origin, len, wid, droop, lift, roll }) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);

  return (u, v) => {
    const vv = clamp(v, 0, 1);
    const w = wid * Math.pow(Math.sin(Math.PI * Math.pow(vv, 0.85)), 0.8) * (0.55 + 0.45 * vv);
    const x = u * w;
    const z = len * vv;
    const y = -droop * len * vv * vv + lift * wid * u * u;

    const xr = x * cr - y * sr;
    const yr = x * sr + y * cr;

    return new THREE.Vector3(
      origin.x + xr * ca + z * sa,
      origin.y + yr,
      origin.z - xr * sa + z * ca,
    );
  };
}

export function buildRose() {
  const rand = mulberry32(0x0d1a1ce5);
  const pos = [];
  const col = [];
  const glyph = [];
  const size = [];
  const delay = [];
  const seed = [];
  const scatter = [];

  const c = new THREE.Color();

  const glyphSpec = () => {
    const r = rand();
    if (r < 0.46) return [5, 2.7 + rand() * 3.0]; // glowing dot
    if (r < 0.65) return [0, 7.4 + rand() * 4.0];
    if (r < 0.80) return [1, 7.4 + rand() * 4.0];
    if (r < 0.90) return [2, 8.2 + rand() * 4.2];
    if (r < 0.96) return [3, 8.2 + rand() * 4.2];
    return [4, 8.6 + rand() * 4.0];
  };

  function emit(x, y, z, color, g, s) {
    pos.push(x, y, z);
    col.push(color.r, color.g, color.b);
    glyph.push(g);
    size.push(s);
    delay.push(clamp(0.55 * rand() + 0.45 * ((y + 2.2) / 3.0), 0, 1));
    seed.push(rand());

    const a = rand() * TAU;
    const rr = 1.5 + Math.pow(rand(), 0.7) * 2.7;
    scatter.push(Math.cos(a) * rr, -0.35 + (rand() - 0.5) * 3.2, Math.sin(a) * rr);
  }

  /* ------------------------------------------------------------- petals */
  /* layered rings of petals, inner rings tighter and taller, outer rings
     opening wider and lower — the classic cabbage-rose arrangement */
  const PETAL_RINGS = [
    { n: 5, r0: 0.04, r1: 0.22, y0: 0.10, y1: 1.05, half: 0.66, cup: 0.15, curl: -0.02, twist: 0.26 },
    { n: 8, r0: 0.10, r1: 0.40, y0: 0.06, y1: 1.00, half: 0.50, cup: 0.14, curl: -0.03, twist: 0.16 },
    { n: 10, r0: 0.20, r1: 0.56, y0: 0.03, y1: 0.92, half: 0.40, cup: 0.12, curl: -0.04, twist: 0.05 },
    { n: 13, r0: 0.32, r1: 0.72, y0: 0.00, y1: 0.80, half: 0.34, cup: 0.10, curl: -0.05, twist: -0.06 },
  ];

  for (let ring = 0; ring < PETAL_RINGS.length; ring++) {
    const spec = PETAL_RINGS[ring];
    const n = spec.n;
    const offset = ring * 0.62 + 0.35;

    for (let j = 0; j < n; j++) {
      const angle = offset + (j / n) * TAU + (rand() - 0.5) * 0.14;
      const alt = j % 2 === 0 ? 1 : -1;

      const r0 = spec.r0 * (0.94 + rand() * 0.12);
      const r1 = spec.r1 * (0.92 + rand() * 0.14) * (1 + 0.03 * alt);
      const y0 = spec.y0 + (rand() - 0.5) * 0.04;
      const y1 = spec.y1 * (0.95 + rand() * 0.10) + 0.03 * alt;
      const halfAngle = spec.half * (0.94 + rand() * 0.12);
      const cup = spec.cup;
      const arch = 0.04;
      const droop = 0.04 + 0.05 * (ring / (PETAL_RINGS.length - 1));
      const twist = spec.twist * (0.7 + rand() * 0.6);
      const notch = 0.008 + 0.006 * ring;
      const roll = (rand() - 0.5) * 0.26;
      const rimCurl = spec.curl * (0.7 + rand() * 0.7);
      const flare = 0.02 + 0.02 * ring;
      const ruffleY = (0.006 + 0.010 * ring) * (0.6 + rand() * 0.8);
      const ruffleR = (0.004 + 0.006 * ring) * (0.6 + rand() * 0.8);
      const phase = rand() * TAU;
      const tone = 0.55 + rand() * 0.55;

      const surf = petalBand({
        angle,
        r0,
        r1,
        y0,
        y1,
        halfAngle,
        cup,
        arch,
        droop,
        twist,
        notch,
        roll,
        rimCurl,
        flare,
        ruffleY,
        ruffleR,
        phase,
      });

      const area = (r1 - r0) * r1 * halfAngle * 2;
      const count = Math.round(180 + 900 * area);

      for (let k = 0; k < count; k++) {
        let u = rand() * 2 - 1;
        let v;
        const mode = rand();

        if (mode < 0.26) {
          // crisp rim
          v = 0.86 + rand() * 0.14;
          u = (rand() * 2 - 1) * 0.96;
        } else if (mode < 0.42) {
          // petal side edges
          v = 0.12 + rand() * 0.86;
          u = (rand() < 0.5 ? -1 : 1) * (0.88 + rand() * 0.12);
        } else {
          // petal body
          v = 0.10 + 0.90 * Math.pow(rand(), 0.85);
        }

        const p = surf(u, v);
        const e = 0.02;
        const du = surf(u + e, v).sub(surf(u - e, v));
        const dv = surf(u, v + e).sub(surf(u, v - e));
        const shade = 0.38 + 0.72 * Math.abs(du.cross(dv).normalize().dot(LIGHT));

        const sparkle = rand() < 0.004;
        const rim = smoothstep(0.90, 1.0, v) * 0.22;
        const depth = 0.30 + 0.70 * smoothstep(0.08, 0.55, v);
        const edgeDark = 1 - 0.45 * Math.pow(Math.abs(u), 3.5);
        const crease = 1 - 0.10 * smoothstep(0.68, 0.88, v) * (1 - smoothstep(0.88, 1.0, v));
        let l = (0.24 + v * 0.12 + rim + (rand() - 0.5) * 0.04) * tone * shade * depth * edgeDark * crease;
        if (sparkle) l = 0.74;
        l = clamp(l, 0.04, 0.68);

        c.setHSL(0.972 + rand() * 0.016, 0.9 + rand() * 0.1, l);

        const [g, s] = glyphSpec();
        emit(p.x, p.y, p.z, c, g, sparkle ? s * 1.6 : s);
      }
    }
  }

  /* ------------------------------------------------------- spiral centre */
  {
    const turns = 3.1;
    const steps = 1500;
    for (let i = 0; i < steps; i++) {
      const s = i / steps;
      const th = s * turns * TAU + 0.4;
      const r = 0.012 + 0.135 * Math.pow(s, 0.92);
      const y = 0.42 + 0.50 * Math.pow(s, 0.8);
      const w = 0.014 + 0.05 * s;
      const off = (rand() * 2 - 1) * w;
      const px = Math.cos(th) * r - Math.sin(th) * off;
      const pz = Math.sin(th) * r + Math.cos(th) * off;
      const l = 0.26 + 0.34 * s + (rand() - 0.5) * 0.06;
      c.setHSL(0.975, 0.92, clamp(l, 0.08, 0.62));
      const [g, s2] = glyphSpec();
      emit(px, y, pz, c, g, s2 * 0.85);
    }
  }

  /* ---------------------------------------------------------- receptacle */
  for (let i = 0; i < 480; i++) {
    const a = rand() * TAU;
    const phi = Math.acos(2 * rand() - 1);
    const r = 0.13 + rand() * 0.02;
    const x = Math.sin(phi) * Math.cos(a) * r;
    const z = Math.sin(phi) * Math.sin(a) * r * 0.9;
    const y = -0.10 + Math.cos(phi) * r * 0.9;
    c.setHSL(0.975, 0.9, 0.20 + rand() * 0.07);
    const [g, s] = glyphSpec();
    emit(x, y, z, c, g, s * 0.8);
  }

  /* -------------------------------------------------------------- sepals */
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * TAU + 0.45;
    const surf = leafSurface({
      angle,
      origin: new THREE.Vector3(0, -0.03, 0),
      len: 0.17 + rand() * 0.03,
      wid: 0.06,
      droop: 0.7,
      lift: 0.35,
      roll: 0.25,
    });
    for (let k = 0; k < 120; k++) {
      const u = rand() * 2 - 1;
      const v = rand();
      const p = surf(u, v);
      c.setHSL(0.975, 0.9, 0.16 + rand() * 0.05);
      const [g, s] = glyphSpec();
      emit(p.x, p.y, p.z, c, g, s * 0.8);
    }
  }

  /* ---------------------------------------------------------------- stem */
  for (let i = 0; i < 1500; i++) {
    const t = rand();
    const center = stemCenter(t);
    const radius = 0.045 * (1 - 0.18 * t) * (1 + 0.15 * Math.sin(t * 9));
    const a = rand() * TAU;
    const rr = radius * (0.72 + 0.28 * rand());
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    const shade = 0.7 + 0.45 * Math.max(0, nx * LIGHT.x + nz * LIGHT.z);

    c.setHSL(0.972, 0.9, (0.17 + rand() * 0.06) * shade);
    const [g, s] = glyphSpec();
    emit(center.x + nx * rr, center.y, center.z + nz * rr, c, g, s * 0.74);
  }

  /* -------------------------------------------------------------- leaves */
  const leafSpecs = [
    { t: 0.42, angle: 2.30, len: 0.40, wid: 0.105, droop: 0.55, lift: 0.5, roll: 0.45 },
    { t: 0.64, angle: 5.05, len: 0.32, wid: 0.085, droop: 0.65, lift: 0.5, roll: -0.45 },
  ];

  for (const spec of leafSpecs) {
    const center = stemCenter(spec.t);
    const surf = leafSurface({
      angle: spec.angle,
      origin: new THREE.Vector3(center.x, center.y, center.z),
      len: spec.len,
      wid: spec.wid,
      droop: spec.droop,
      lift: spec.lift,
      roll: spec.roll,
    });

    for (let k = 0; k < 550; k++) {
      let u = rand() * 2 - 1;
      const v = rand();
      if (rand() < 0.1) u = (rand() < 0.5 ? -1 : 1) * (0.9 + rand() * 0.1);
      const p = surf(u, v);

      const l = (0.18 + v * 0.04 + (1 - Math.abs(u)) * 0.045 + (rand() - 0.5) * 0.04) * 0.95;
      c.setHSL(0.973, 0.92, clamp(l, 0.07, 0.34));
      const [g, s] = glyphSpec();
      emit(p.x, p.y, p.z, c, g, s * 0.74);
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    glyphs: new Float32Array(glyph),
    sizes: new Float32Array(size),
    delays: new Float32Array(delay),
    seeds: new Float32Array(seed),
    scatters: new Float32Array(scatter),
    count: glyph.length,
  };
}
