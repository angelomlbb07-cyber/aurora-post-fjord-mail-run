// Small maths helpers shared by the flight model, the world builder and the renderer.
// World axes: +X east, +Y up, +Z south. Heading 0 is north (-Z) and grows toward east.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const DEG = Math.PI / 180;

export function smoothstep(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Deterministic random source so the fjord, villages and forest are the same every visit.
export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Smooth value noise on a hashed lattice; the terrain and cloud shapes are built from it.
export function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const hash = (i, j) => {
    let h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), u),
              lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v);
}

export function fbm(x, z, octaves = 4) {
  let sum = 0, amp = 0.55, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    amp *= 0.5; freq *= 2.1;
  }
  return sum;
}

// Column-major 4x4 matrices, the layout WebGL uniformMatrix4fv expects.
export function mat4Identity() {
  return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
}

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const out = new Float32Array(16);
  out[0] = f / aspect; out[5] = f;
  out[10] = (far + near) / (near - far); out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

export function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// View matrix looking from eye toward target with a chosen up direction (cockpit roll uses it).
export function mat4LookAt(eye, target, up) {
  const fwd = normalize3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  const right = normalize3(cross3(fwd, up));
  const trueUp = cross3(right, fwd);
  const out = mat4Identity();
  out[0] = right[0]; out[4] = right[1]; out[8] = right[2];
  out[1] = trueUp[0]; out[5] = trueUp[1]; out[9] = trueUp[2];
  out[2] = -fwd[0]; out[6] = -fwd[1]; out[10] = -fwd[2];
  out[12] = -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]);
  out[13] = -(trueUp[0] * eye[0] + trueUp[1] * eye[1] + trueUp[2] * eye[2]);
  out[14] = fwd[0] * eye[0] + fwd[1] * eye[1] + fwd[2] * eye[2];
  return out;
}

function mat4Translate(x, y, z) {
  const out = mat4Identity(); out[12] = x; out[13] = y; out[14] = z; return out;
}
function mat4RotX(a) {
  const c = Math.cos(a), s = Math.sin(a), out = mat4Identity();
  out[5] = c; out[6] = s; out[9] = -s; out[10] = c; return out;
}
function mat4RotY(a) {
  const c = Math.cos(a), s = Math.sin(a), out = mat4Identity();
  out[0] = c; out[2] = -s; out[8] = s; out[10] = c; return out;
}
function mat4RotZ(a) {
  const c = Math.cos(a), s = Math.sin(a), out = mat4Identity();
  out[0] = c; out[1] = s; out[4] = -s; out[5] = c; return out;
}
function mat4Scale(x, y, z) {
  const out = mat4Identity(); out[0] = x; out[5] = y; out[10] = z; return out;
}

// Model matrix for an object built nose-toward -Z: yaw from heading, then pitch, then bank.
// Roll is positive when the right wing drops, which is a negative rotation about the nose axis.
export function mat4Aircraft(pos, heading, pitch, roll, scale = 1) {
  let m = mat4Translate(pos[0], pos[1], pos[2]);
  m = mat4Multiply(m, mat4RotY(-heading));
  m = mat4Multiply(m, mat4RotX(pitch));
  m = mat4Multiply(m, mat4RotZ(-roll));
  if (scale !== 1) m = mat4Multiply(m, mat4Scale(scale, scale, scale));
  return m;
}

export function mat4Placed(pos, rotY = 0, scale = 1, rotX = 0, rotZ = 0) {
  let m = mat4Translate(pos[0], pos[1], pos[2]);
  if (rotY) m = mat4Multiply(m, mat4RotY(rotY));
  if (rotX) m = mat4Multiply(m, mat4RotX(rotX));
  if (rotZ) m = mat4Multiply(m, mat4RotZ(rotZ));
  if (scale !== 1) m = mat4Multiply(m, mat4Scale(scale, scale, scale));
  return m;
}

// Rotate a direction by heading/pitch/roll without translation (camera up, nose vector).
export function aircraftDirection(heading, pitch, roll, local) {
  const m = mat4Aircraft([0, 0, 0], heading, pitch, roll);
  return normalize3([
    m[0] * local[0] + m[4] * local[1] + m[8] * local[2],
    m[1] * local[0] + m[5] * local[1] + m[9] * local[2],
    m[2] * local[0] + m[6] * local[1] + m[10] * local[2],
  ]);
}

export function headingVector(heading) {
  return [Math.sin(heading), 0, -Math.cos(heading)];
}

export function distance2D(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}
