// The fjord itself: terrain height field, water, forest, villages, the home ice strip,
// the stranded cabin and the clouds. Everything is baked into flat-shaded triangle meshes
// with dawn lighting in the vertex colours, so the renderer only has to push triangles.
import { clamp, lerp, smoothstep, seededRandom, fbm, normalize3 } from './glmath.js';

export const WORLD_SIZE = 6400;          // metres, square, centred on the origin
export const WATER_Y = 0;
const SUN_DIR = normalize3([0.72, 0.34, -0.35]);   // low dawn sun in the east-north-east

export const RUNWAY = { x: 880, z: 1050, heading: 0, length: 620, width: 34, y: 26 };
export const VILLAGES = [
  { name: 'Bjornvik', x: -520, z: -420, y: 16, houses: 16, seed: 11 },
  { name: 'Solsund', x: 640, z: -1280, y: 14, houses: 13, seed: 23 },
  { name: 'Nordlys', x: -760, z: -2050, y: 20, houses: 18, seed: 37 },
];
export const CABIN = { name: 'Stranded cabin', x: 980, z: -1980, y: 34 };
const PADS = [
  { x: RUNWAY.x, z: RUNWAY.z, y: RUNWAY.y, rx: 300, rz: 520 },
  ...VILLAGES.map((v) => ({ x: v.x, z: v.z, y: v.y, rx: 240, rz: 240 })),
  { x: CABIN.x, z: CABIN.z, y: CABIN.y, rx: 190, rz: 190 },
];

// The fjord channel winds north; its centre line at a given z.
export function channelCentreX(z) {
  return 420 * Math.sin(z * 0.00075) + 180 * Math.sin(z * 0.00023 + 1.7);
}

export function terrainHeight(x, z) {
  const fromChannel = Math.abs(x - channelCentreX(z));
  const shore = smoothstep(250, 1550, fromChannel);
  let h = -24 + Math.pow(shore, 1.7) * 560;
  h += (fbm(x * 0.0011 + 7, z * 0.0011 - 3) - 0.42) * 300 * shore;
  h += (fbm(x * 0.006, z * 0.006) - 0.5) * 46 * shore;
  const edge = smoothstep(2250, 3150, Math.max(Math.abs(x), Math.abs(z)));
  h += edge * 420;
  // Flattened pads for the strip, the villages and the cabin so buildings sit level.
  for (const pad of PADS) {
    const d = Math.hypot((x - pad.x) / pad.rx, (z - pad.z) / pad.rz);
    if (d < 1.6) h = lerp(pad.y, h, smoothstep(0.55, 1.6, d));
  }
  return h;
}

// Accumulates flat-shaded triangles with baked dawn light. Colours may exceed 1 for
// things that glow (windows, runway lights, rings): the shader passes them through.
export class MeshBuilder {
  constructor() { this.positions = []; this.colors = []; }
  tri(a, b, c, color, glow = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = normalize3([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
    const lit = glow > 0 ? glow : 0.52 + 0.62 * Math.max(0, n[0] * SUN_DIR[0] + n[1] * SUN_DIR[1] + n[2] * SUN_DIR[2]);
    for (const p of [a, b, c]) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(color[0] * lit, color[1] * lit, color[2] * lit);
    }
  }
  quad(a, b, c, d, color, glow = 0) { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }
  // Axis-aligned or yaw-rotated box centred at (x,y,z) with full sizes (sx,sy,sz).
  box(x, y, z, sx, sy, sz, color, rotY = 0, glow = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    const corner = (lx, ly, lz) => [x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos];
    const c = [
      corner(-hx, -hy, -hz), corner(hx, -hy, -hz), corner(hx, -hy, hz), corner(-hx, -hy, hz),
      corner(-hx, hy, -hz), corner(hx, hy, -hz), corner(hx, hy, hz), corner(-hx, hy, hz),
    ];
    const faces = [[0,1,2,3],[7,6,5,4],[0,4,5,1],[1,5,6,2],[2,6,7,3],[3,7,4,0]];
    for (const f of faces) this.quad(c[f[0]], c[f[1]], c[f[2]], c[f[3]], color, glow);
  }
  cone(x, y, z, radius, height, color, sides = 7) {
    const apex = [x, y + height, z];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      this.tri([x + Math.cos(a0) * radius, y, z + Math.sin(a0) * radius],
               [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius], apex, color);
    }
  }
  // Pitched roof prism sitting on a box top.
  roof(x, y, z, sx, sy, sz, color, rotY = 0) {
    const hx = sx / 2, hz = sz / 2;
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    const p = (lx, ly, lz) => [x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos];
    const a = p(-hx, 0, -hz), b = p(hx, 0, -hz), c = p(hx, 0, hz), d = p(-hx, 0, hz);
    const e = p(0, sy, -hz), f = p(0, sy, hz);
    this.quad(a, b, e, e, color); this.quad(c, d, f, f, color);
    this.quad(b, c, f, e, color); this.quad(d, a, e, f, color);
  }
  build() {
    return { positions: new Float32Array(this.positions), colors: new Float32Array(this.colors) };
  }
}

const SNOW = [0.93, 0.96, 1.05], ROCK = [0.42, 0.44, 0.52], PINE_DARK = [0.10, 0.30, 0.26];
const SHORE = [0.55, 0.58, 0.55], ICE = [0.78, 0.88, 0.98];

function terrainColour(x, z, h, slope) {
  const jitter = 0.92 + fbm(x * 0.02, z * 0.02) * 0.16;
  let c;
  if (h < 2.5) c = SHORE;
  else if (h > 300 || slope > 0.85) c = SNOW;
  else if (slope > 0.55) c = ROCK;
  else if (h > 150) c = [0.62, 0.70, 0.82];
  else c = [0.30, 0.48, 0.42];
  if (h > 60 && slope <= 0.55 && h <= 300) c = [lerp(c[0], SNOW[0], 0.45), lerp(c[1], SNOW[1], 0.45), lerp(c[2], SNOW[2], 0.45)];
  return [c[0] * jitter, c[1] * jitter, c[2] * jitter];
}

export function buildTerrainMesh() {
  const b = new MeshBuilder();
  const steps = 140, half = WORLD_SIZE / 2, cell = WORLD_SIZE / steps;
  const heights = [];
  for (let j = 0; j <= steps; j++) {
    heights.push([]);
    for (let i = 0; i <= steps; i++) {
      heights[j].push(terrainHeight(-half + i * cell, -half + j * cell));
    }
  }
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      const x0 = -half + i * cell, z0 = -half + j * cell;
      const h00 = heights[j][i], h10 = heights[j][i + 1], h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / cell;
      const colour = terrainColour(x0 + cell / 2, z0 + cell / 2, (h00 + h11) / 2, slope);
      b.quad([x0, h00, z0], [x0 + cell, h10, z0], [x0 + cell, h11, z0 + cell], [x0, h01, z0 + cell], colour);
    }
  }
  return b.build();
}

export function buildWaterMesh() {
  const b = new MeshBuilder();
  const steps = 72, half = WORLD_SIZE / 2, cell = WORLD_SIZE / steps;
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      const x0 = -half + i * cell, z0 = -half + j * cell;
      const sparkle = 0.85 + fbm(x0 * 0.01, z0 * 0.004) * 0.5;
      const c = [0.05 * sparkle, 0.30 * sparkle, 0.42 * sparkle];
      b.quad([x0, WATER_Y, z0], [x0 + cell, WATER_Y, z0], [x0 + cell, WATER_Y, z0 + cell], [x0, WATER_Y, z0 + cell], c, 0.9);
    }
  }
  // Broken ice floes drifting on the fjord.
  const rand = seededRandom(99);
  for (let i = 0; i < 130; i++) {
    const z = -3000 + rand() * 6000;
    const x = channelCentreX(z) + (rand() - 0.5) * 420;
    const r = 14 + rand() * 42;
    b.cone(x, WATER_Y + 0.4, z, r, 1.6 + rand() * 2.2, ICE, 6);
  }
  return b.build();
}

export function buildForestMesh() {
  const b = new MeshBuilder();
  const rand = seededRandom(4242);
  let placed = 0;
  for (let tries = 0; tries < 9000 && placed < 1150; tries++) {
    const x = (rand() - 0.5) * 5800, z = (rand() - 0.5) * 5800;
    const h = terrainHeight(x, z);
    if (h < 4 || h > 210) continue;
    if (PADS.some((p) => Math.hypot(x - p.x, z - p.z) < p.rx * 0.75)) continue;
    const trunk = 2.2 + rand() * 1.6, crown = 9 + rand() * 10;
    b.box(x, h + trunk / 2, z, 0.9, trunk, 0.9, [0.30, 0.20, 0.14]);
    const tint = 0.8 + rand() * 0.5;
    b.cone(x, h + trunk, z, crown * 0.34, crown, [PINE_DARK[0] * tint, PINE_DARK[1] * tint, PINE_DARK[2] * tint], 7);
    b.cone(x, h + trunk + crown * 0.55, z, crown * 0.20, crown * 0.6, [0.85, 0.90, 0.98], 7);
    placed++;
  }
  return b.build();
}

const HOUSE_PAINT = [[0.72, 0.22, 0.16], [0.90, 0.62, 0.18], [0.20, 0.42, 0.62], [0.92, 0.88, 0.80], [0.35, 0.55, 0.38]];
const WINDOW_GLOW = [1.9, 1.35, 0.55];

function buildHouse(b, x, y, z, rotY, paint, scale = 1) {
  const w = 13 * scale, d = 11 * scale, h = 8 * scale;
  b.box(x, y + h / 2, z, w, h, d, paint, rotY);
  b.roof(x, y + h, z, w * 1.12, 5.5 * scale, d * 1.12, [0.24, 0.20, 0.22], rotY);
  b.roof(x, y + h + 4.4 * scale, z, w * 0.7, 1.6 * scale, d * 1.14, SNOW, rotY);
  const cos = Math.cos(rotY), sin = Math.sin(rotY);
  for (const lx of [-w * 0.28, w * 0.28]) {
    const wx = x + lx * cos + (d / 2 + 0.15) * sin, wz = z - lx * sin + (d / 2 + 0.15) * cos;
    b.box(wx, y + h * 0.55, wz, 2.2 * scale, 2.6 * scale, 0.3, WINDOW_GLOW, rotY, 1.15);
  }
  b.box(x + (w * 0.3) * cos, y + h + 6.4 * scale, z - (w * 0.3) * sin, 1.6, 4.4, 1.6, [0.45, 0.38, 0.36], rotY);
}

export function buildVillagesMesh() {
  const b = new MeshBuilder();
  for (const village of VILLAGES) {
    const rand = seededRandom(village.seed);
    for (let i = 0; i < village.houses; i++) {
      const angle = rand() * Math.PI * 2, dist = 26 + rand() * 120;
      const x = village.x + Math.cos(angle) * dist, z = village.z + Math.sin(angle) * dist;
      buildHouse(b, x, terrainHeight(x, z) - 0.4, z, rand() * Math.PI,
        HOUSE_PAINT[Math.floor(rand() * HOUSE_PAINT.length)], 0.85 + rand() * 0.5);
    }
    // Lamp posts ring the mail pad so the drop zone reads from the air.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = village.x + Math.cos(a) * 46, z = village.z + Math.sin(a) * 46;
      const y = terrainHeight(x, z);
      b.box(x, y + 3.4, z, 0.5, 6.8, 0.5, [0.2, 0.2, 0.24]);
      b.box(x, y + 7.1, z, 1.7, 1.7, 1.7, WINDOW_GLOW, 0, 1.5);
    }
    // The painted mail pad itself.
    b.cone(village.x, village.y + 0.25, village.z, 30, 0.5, [0.85, 0.30, 0.16], 24);
    b.cone(village.x, village.y + 0.55, village.z, 19, 0.5, [0.96, 0.94, 0.88], 24);
    b.cone(village.x, village.y + 0.85, village.z, 8, 0.5, [0.85, 0.30, 0.16], 24);
  }
  // The stranded cabin: one house, a wood pile, and its rescue flare pad.
  buildHouse(b, CABIN.x, CABIN.y - 0.4, CABIN.z, 0.6, [0.55, 0.30, 0.18], 1.15);
  b.cone(CABIN.x - 55, CABIN.y + 0.3, CABIN.z + 30, 26, 0.6, [0.95, 0.45, 0.10], 24);
  b.cone(CABIN.x - 55, CABIN.y + 0.7, CABIN.z + 30, 13, 0.6, [0.98, 0.95, 0.90], 24);
  return b.build();
}

export function buildRunwayMesh() {
  const b = new MeshBuilder();
  const { x, z, length, width, y } = RUNWAY;
  const top = y + 0.35;
  b.box(x, y, z, width + 26, 0.7, length + 60, [0.80, 0.86, 0.94]);            // packed-snow apron
  b.box(x, top, z, width, 0.25, length, [0.16, 0.19, 0.26]);                  // dark strip
  for (let i = 0; i < 12; i++) {                                              // centreline dashes
    b.box(x, top + 0.18, z - length / 2 + 34 + i * 50, 1.6, 0.12, 24, [0.98, 0.98, 0.95], 0, 1.0);
  }
  for (const endZ of [z - length / 2 + 12, z + length / 2 - 12]) {            // threshold bars
    for (let i = -2; i <= 2; i++) b.box(x + i * 6.4, top + 0.18, endZ, 3.2, 0.12, 17, [0.98, 0.98, 0.95], 0, 1.0);
  }
  for (let i = 0; i <= 12; i++) {                                             // edge lights
    const lz = z - length / 2 + (i / 12) * length;
    for (const side of [-1, 1]) {
      b.box(x + side * (width / 2 + 5), top + 1.1, lz, 1.5, 2.2, 1.5, [1.8, 1.25, 0.45], 0, 1.6);
    }
  }
  for (let i = 0; i < 4; i++) {                                               // approach light row, south end
    b.box(x, top + 1.4, z + length / 2 + 26 + i * 30, 2.0, 2.0, 2.0, [1.9, 1.9, 1.7], 0, 1.7);
  }
  // Hangar, tower and fuel drums beside the strip.
  const hx = x + 95, hz = z + 150;
  b.box(hx, y + 11, hz, 58, 22, 44, [0.30, 0.42, 0.55]);
  b.roof(hx, y + 22, hz, 62, 13, 48, [0.20, 0.26, 0.34]);
  b.box(hx - 29.4, y + 9, hz, 0.6, 17, 34, [0.85, 0.45, 0.14], 0, 0.95);
  b.box(x + 78, y + 17, z - 60, 15, 34, 15, [0.88, 0.86, 0.80]);
  b.box(x + 78, y + 37.5, z - 60, 19, 7, 19, [0.12, 0.30, 0.42], 0, 1.05);
  b.roof(x + 78, y + 41, z - 60, 21, 6, 21, [0.72, 0.22, 0.16]);
  const rand = seededRandom(7);
  for (let i = 0; i < 9; i++) {
    b.cone(x - 62 - rand() * 26, y + 0.4, z + 90 + rand() * 90, 3.4, 7.5,
      HOUSE_PAINT[Math.floor(rand() * HOUSE_PAINT.length)], 9);
  }
  // Windsock pole; the sock itself is drawn live so it can swing with the wind.
  b.box(x - 46, y + 9, z - 190, 0.8, 18, 0.8, [0.9, 0.9, 0.92]);
  return b.build();
}

export function buildCloudMesh() {
  const b = new MeshBuilder();
  const rand = seededRandom(2026);
  for (let i = 0; i < 46; i++) {
    const cx = (rand() - 0.5) * 5600, cz = (rand() - 0.5) * 5600;
    const cy = 520 + rand() * 340, puffs = 4 + Math.floor(rand() * 4);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (rand() - 0.5) * 260, pz = cz + (rand() - 0.5) * 130;
      const r = 55 + rand() * 85;
      b.cone(px, cy + (rand() - 0.5) * 26, pz, r, r * 0.42, [1.02, 0.94, 0.96], 8);
      b.cone(px, cy - r * 0.30, pz, r * 0.8, r * 0.34, [0.72, 0.76, 0.90], 8);
    }
  }
  return b.build();
}

// A golden target ring: torus built from tube segments, nose axis along local Z.
export function buildRingMesh(radius = 46, tube = 3.2, glowColour = [1.85, 1.25, 0.35]) {
  const b = new MeshBuilder();
  const around = 28, across = 8;
  const point = (i, j) => {
    const a = (i / around) * Math.PI * 2, t = (j / across) * Math.PI * 2;
    const ringR = radius + Math.cos(t) * tube;
    return [Math.cos(a) * ringR, Math.sin(a) * ringR, Math.sin(t) * tube];
  };
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < across; j++) {
      b.quad(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1), glowColour, 1.25);
    }
  }
  // Four pennant flags so the ring reads as a gate, not a halo.
  for (const a of [0.4, 2.0, 3.6, 5.2]) {
    const fx = Math.cos(a) * radius, fy = Math.sin(a) * radius;
    b.tri([fx, fy, 0], [fx + Math.cos(a) * 17, fy + Math.sin(a) * 17, 0],
          [fx - Math.sin(a) * 9, fy + Math.cos(a) * 9, 0], [0.90, 0.25, 0.18], 1.1);
  }
  return b.build();
}

export function buildCrateMesh() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 3.4, 3.4, 3.4, [0.62, 0.44, 0.26]);
  b.box(0, 0, 0, 3.7, 0.8, 3.7, [0.85, 0.30, 0.16], 0, 0.95);
  b.cone(0, 5.2, 0, 6.4, 3.4, [0.96, 0.55, 0.14], 10);        // parachute canopy
  for (const [lx, lz] of [[-5, -5], [5, -5], [5, 5], [-5, 5]]) {
    b.box(lx * 0.55, 3.4, lz * 0.55, 0.22, 4.4, 0.22, [0.15, 0.15, 0.18]);
  }
  return b.build();
}

export function isOnRunway(x, z) {
  return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 8 &&
         Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 14;
}

export function clampToWorld(v) { return clamp(v, -WORLD_SIZE / 2 + 60, WORLD_SIZE / 2 - 60); }
