// WebGL renderer: one flat-shaded mesh program with distance fog, and a sky program
// that paints the dawn gradient, stars, the low sun and moving aurora ribbons.
// No library — the whole scene is a handful of baked meshes drawn each frame.
import { mat4Perspective, mat4LookAt, mat4Multiply, normalize3, cross3 } from './glmath.js';

const MESH_VERT = `
attribute vec3 aPos; attribute vec3 aColour;
uniform mat4 uMvp; uniform vec3 uCamPos;
varying vec3 vColour; varying float vDist;
void main() {
  vec4 world = vec4(aPos, 1.0);
  gl_Position = uMvp * world;
  vColour = aColour;
  vDist = distance(aPos, uCamPos);
}`;
const MESH_FRAG = `
precision mediump float;
varying vec3 vColour; varying float vDist;
uniform vec3 uFogColour; uniform float uAlpha;
void main() {
  float fog = 1.0 - exp(-vDist * 0.00016);
  vec3 c = mix(vColour, uFogColour, clamp(fog, 0.0, 0.92));
  gl_FragColor = vec4(c, uAlpha);
}`;
// Model-space meshes (plane, rings, crates) need their model matrix folded in; the
// uniform uModel does that while uMvp carries view-projection for world meshes.
const MODEL_VERT = `
attribute vec3 aPos; attribute vec3 aColour;
uniform mat4 uMvp; uniform mat4 uModel; uniform vec3 uCamPos;
varying vec3 vColour; varying float vDist;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  gl_Position = uMvp * world;
  vColour = aColour;
  vDist = distance(world.xyz, uCamPos);
}`;

const SKY_VERT = `
attribute vec2 aClip; varying vec2 vClip;
void main() { vClip = aClip; gl_Position = vec4(aClip, 0.999, 1.0); }`;
const SKY_FRAG = `
precision highp float;
varying vec2 vClip;
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd;
uniform float uTanFov; uniform float uAspect; uniform float uTime;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
void main() {
  vec3 dir = normalize(uFwd + uRight * vClip.x * uTanFov * uAspect + uUp * vClip.y * uTanFov);
  float h = clamp(dir.y, -0.12, 1.0);
  // Dawn gradient: ember horizon in the east, deep blue overhead.
  vec3 zenith = vec3(0.045, 0.10, 0.24);
  vec3 horizon = vec3(0.55, 0.62, 0.78);
  vec3 colour = mix(horizon, zenith, pow(clamp(h * 1.7, 0.0, 1.0), 0.72));
  vec3 sunDir = normalize(vec3(0.72, 0.10, -0.35));
  float sunAmount = max(dot(dir, sunDir), 0.0);
  colour += vec3(1.0, 0.48, 0.18) * pow(sunAmount, 9.0) * 0.75;
  colour += vec3(1.0, 0.72, 0.38) * pow(sunAmount, 90.0) * 1.1;
  colour += vec3(1.0, 0.85, 0.60) * smoothstep(0.9993, 0.9997, sunAmount) * 2.2;
  // Stars fading near the horizon and the dawn glow.
  vec3 cell = floor(dir * 220.0);
  float star = step(0.9975, hash(cell)) * smoothstep(0.12, 0.45, dir.y) * (1.0 - pow(sunAmount, 3.0));
  colour += vec3(0.9, 0.95, 1.0) * star * (0.55 + 0.45 * sin(uTime * 2.0 + hash(cell + 7.0) * 40.0));
  // Aurora: two rippling curtains, green below and violet above, strongest to the north.
  float north = clamp(-dir.z, 0.0, 1.0);
  float band = sin(dir.x * 5.2 + uTime * 0.11 + sin(dir.z * 3.1 - uTime * 0.07) * 1.6);
  float curtain = exp(-pow((dir.y - 0.34 - band * 0.075) * 4.6, 2.0));
  float rays = 0.62 + 0.38 * sin(atan(dir.x, -dir.z) * 46.0 + uTime * 0.35 + band * 2.4);
  float aurora = curtain * rays * (0.25 + 0.75 * north) * smoothstep(0.03, 0.20, dir.y);
  colour += vec3(0.10, 0.95, 0.52) * aurora * 0.62;
  colour += vec3(0.42, 0.22, 0.85) * aurora * smoothstep(0.34, 0.62, dir.y) * 0.5;
  float band2 = sin(dir.x * 3.4 - uTime * 0.08 + 2.2);
  float curtain2 = exp(-pow((dir.y - 0.55 - band2 * 0.06) * 5.5, 2.0));
  colour += vec3(0.08, 0.75, 0.72) * curtain2 * (0.2 + 0.8 * north) * 0.30;
  gl_FragColor = vec4(colour, 1.0);
}`;

function compileProgram(gl, vertSrc, fragSrc) {
  const make = (type, src) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, make(gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error('program: ' + gl.getProgramInfoLog(program));
  }
  const uniforms = {}, attribs = {};
  const nU = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nU; i++) {
    const info = gl.getActiveUniform(program, i);
    uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  const nA = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < nA; i++) {
    const info = gl.getActiveAttrib(program, i);
    attribs[info.name] = gl.getAttribLocation(program, info.name);
  }
  return { program, uniforms, attribs };
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true });
  if (!gl) throw new Error('WebGL is not available in this browser');
  const worldProg = compileProgram(gl, MESH_VERT, MESH_FRAG);
  const modelProg = compileProgram(gl, MODEL_VERT, MESH_FRAG);
  const skyProg = compileProgram(gl, SKY_VERT, SKY_FRAG);
  const skyQuad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyQuad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);

  function uploadMesh(mesh) {
    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    const colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.STATIC_DRAW);
    return { posBuf, colBuf, count: mesh.positions.length / 3 };
  }

  function bindMesh(prog, mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
    gl.enableVertexAttribArray(prog.attribs.aPos);
    gl.vertexAttribPointer(prog.attribs.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.colBuf);
    gl.enableVertexAttribArray(prog.attribs.aColour);
    gl.vertexAttribPointer(prog.attribs.aColour, 3, gl.FLOAT, false, 0, 0);
  }

  const FOG = [0.52, 0.60, 0.76];
  let viewProj = null, camPos = [0, 0, 0], camBasis = null;

  function beginFrame(camera, fovY, time) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    camPos = camera.eye;
    const aspect = canvas.width / canvas.height;
    const proj = mat4Perspective(fovY, aspect, 0.4, 9000);
    const view = mat4LookAt(camera.eye, camera.target, camera.up);
    viewProj = mat4Multiply(proj, view);
    const fwd = normalize3([camera.target[0] - camera.eye[0],
      camera.target[1] - camera.eye[1], camera.target[2] - camera.eye[2]]);
    const right = normalize3(cross3(fwd, camera.up));
    const up = cross3(right, fwd);
    camBasis = { right, up, fwd };
    // Sky first, depth write off, pinned to the far plane.
    gl.depthMask(false);
    gl.useProgram(skyProg.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyQuad);
    gl.enableVertexAttribArray(skyProg.attribs.aClip);
    gl.vertexAttribPointer(skyProg.attribs.aClip, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(skyProg.uniforms.uRight, right);
    gl.uniform3fv(skyProg.uniforms.uUp, up);
    gl.uniform3fv(skyProg.uniforms.uFwd, fwd);
    gl.uniform1f(skyProg.uniforms.uTanFov, Math.tan(fovY / 2));
    gl.uniform1f(skyProg.uniforms.uAspect, aspect);
    gl.uniform1f(skyProg.uniforms.uTime, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  function drawWorldMesh(mesh, alpha = 1) {
    const prog = worldProg;
    gl.useProgram(prog.program);
    bindMesh(prog, mesh);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniform3fv(prog.uniforms.uCamPos, camPos);
    gl.uniform3fv(prog.uniforms.uFogColour, FOG);
    gl.uniform1f(prog.uniforms.uAlpha, alpha);
    if (alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
  }

  function drawModelMesh(mesh, modelMatrix, alpha = 1) {
    const prog = modelProg;
    gl.useProgram(prog.program);
    bindMesh(prog, mesh);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniformMatrix4fv(prog.uniforms.uModel, false, modelMatrix);
    gl.uniform3fv(prog.uniforms.uCamPos, camPos);
    gl.uniform3fv(prog.uniforms.uFogColour, FOG);
    gl.uniform1f(prog.uniforms.uAlpha, alpha);
    if (alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
  }

  return { gl, uploadMesh, beginFrame, drawWorldMesh, drawModelMesh,
           cameraBasis: () => camBasis };
}
