// Aurora Post — Fjord Mail Run. Boot, game state, camera work and the main loop.
// The world, plane, missions, HUD, input and sound each live in their own module;
// this file wires them together and judges objectives, landings and the final score.
import { clamp, lerp, DEG, mat4Aircraft, mat4Placed, mat4Perspective, mat4LookAt,
         mat4Multiply, aircraftDirection, headingVector } from './glmath.js';
import { buildTerrainMesh, buildWaterMesh, buildForestMesh, buildVillagesMesh,
         buildRunwayMesh, buildCloudMesh, buildRingMesh, buildCrateMesh, MeshBuilder,
         terrainHeight, isOnRunway, RUNWAY, CABIN, WATER_Y } from './world.js';
import { buildPlaneMesh, buildPropellerMesh, buildPropDiscMesh, createFlightState,
         stepFlight, forwardVector, altitudeAboveGround } from './plane.js';
import { createRenderer } from './render.js';
import { MISSIONS, createMissionRun, currentObjective, checkRingPass, stepCrates,
         scoreDrop, landingBonus, finalScoreLines } from './missions.js';
import { drawHud } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { applyShotScene } from './shots.js';

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hudCtx = hudCanvas.getContext('2d');
const menuEl = document.getElementById('menu');
const bannerEl = document.getElementById('banner');
const toastEl = document.getElementById('toast');
const endEl = document.getElementById('endcard');
const statusEl = document.getElementById('status');

const renderer = createRenderer(glCanvas);
const meshes = {
  terrain: renderer.uploadMesh(buildTerrainMesh()),
  water: renderer.uploadMesh(buildWaterMesh()),
  forest: renderer.uploadMesh(buildForestMesh()),
  villages: renderer.uploadMesh(buildVillagesMesh()),
  runway: renderer.uploadMesh(buildRunwayMesh()),
  clouds: renderer.uploadMesh(buildCloudMesh()),
  ring: renderer.uploadMesh(buildRingMesh()),
  ringDone: renderer.uploadMesh(buildRingMesh(46, 2.2, [0.35, 1.7, 0.75])),
  crate: renderer.uploadMesh(buildCrateMesh()),
  plane: renderer.uploadMesh(buildPlaneMesh()),
  propeller: renderer.uploadMesh(buildPropellerMesh()),
  propDisc: renderer.uploadMesh(buildPropDiscMesh()),
  smoke: renderer.uploadMesh(buildSmokeMesh()),
  windsock: renderer.uploadMesh(buildWindsockMesh()),
  lightCone: renderer.uploadMesh(buildLightConeMesh()),
};

function buildSmokeMesh() {
  const b = new MeshBuilder();
  b.cone(0, -6, 0, 7, 12, [0.92, 0.55, 0.30], 9);
  b.cone(0, 2, 0, 9, 14, [0.85, 0.82, 0.85], 9);
  return b.build();
}
function buildWindsockMesh() {
  const b = new MeshBuilder();
  b.cone(0, 0, 0, 2.6, 11, [0.95, 0.50, 0.12], 9);
  b.cone(0, 4.2, 0, 1.9, 6.5, [0.96, 0.94, 0.90], 9);
  return b.build();
}
function buildLightConeMesh() {
  const b = new MeshBuilder();
  const sides = 14;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    b.tri([0, 0, 0],
      [Math.cos(a0) * 15, Math.sin(a0) * 15 - 7, -95],
      [Math.cos(a1) * 15, Math.sin(a1) * 15 - 7, -95], [1.0, 0.92, 0.70], 0.9);
  }
  return b.build();
}

const input = createInput(glCanvas);
const audio = createAudio();
const query = new URLSearchParams(location.search);
const shotName = query.get('shot');

const game = {
  mode: 'menu',                 // menu | playing | ended
  missionId: 'rings',
  flight: createFlightState(),
  run: createMissionRun('rings'),
  cameraMode: 'chase',
  cameraEye: [RUNWAY.x - 90, RUNWAY.y + 42, RUNWAY.z + 330],
  cameraTarget: [RUNWAY.x, RUNWAY.y + 8, RUNWAY.z],
  paused: false,
  time: 0,
  bannerUntil: 0,
  toastUntil: 0,
  warning: '',
  warningCooldown: 0,
  prevPos: [0, 0, 0],
  shotFrozen: false,
  startMission,
  snapCamera,
};
window.__aurora = game;

function showBanner(title, sub = '', seconds = 4.2) {
  bannerEl.innerHTML = '';
  bannerEl.append(document.createTextNode(title));
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    bannerEl.append(small);
  }
  bannerEl.style.display = 'block';
  game.bannerUntil = game.time + seconds;
  statusEl.textContent = `${title}. ${sub}`;
}

function showToast(text, seconds = 2.8) {
  toastEl.textContent = text;
  toastEl.style.display = 'block';
  game.toastUntil = game.time + seconds;
}

function refreshBestScores() {
  for (const id of Object.keys(MISSIONS)) {
    const best = localStorage.getItem(`aurora-post-best-${id}`);
    const el = document.getElementById(`best-${id}`);
    if (el) el.textContent = best ? `Best score: ${best}` : 'Not flown yet';
  }
}

function startMission(id, forShot = false) {
  game.missionId = id;
  game.flight = createFlightState();
  game.flight.fuel = MISSIONS[id].fuel;
  game.run = createMissionRun(id);
  game.mode = 'playing';
  game.paused = false;
  game.cameraMode = 'chase';
  menuEl.style.display = 'none';
  endEl.style.display = 'none';
  snapCamera();
  if (!forShot) {
    audio.ensureStarted();
    showBanner(MISSIONS[id].title,
      `${MISSIONS[id].briefing}  Hold Shift to throttle up, pull ↓ to rotate at 55 kt.`, 5.5);
  }
}

function backToMenu() {
  game.mode = 'menu';
  game.flight = createFlightState();
  game.run = createMissionRun(game.missionId);
  menuEl.style.display = 'block';
  endEl.style.display = 'none';
  bannerEl.style.display = 'none';
  refreshBestScores();
}

function endSortie(failed, reason) {
  if (game.mode === 'ended') return;
  game.mode = 'ended';
  game.run.finished = !failed;
  game.run.failed = failed;
  game.run.failReason = reason;
  const { lines, total } = finalScoreLines(game.run, game.flight);
  game.run.score = total;
  document.getElementById('end-title').textContent =
    failed ? reason : `${game.run.def.title} complete`;
  const linesEl = document.getElementById('end-lines');
  linesEl.innerHTML = '';
  for (const line of lines) {
    const row = document.createElement('div');
    row.textContent = line.label;
    const b = document.createElement('b');
    b.textContent = line.points;
    row.append(b);
    linesEl.append(row);
  }
  const totalRow = document.createElement('div');
  totalRow.textContent = 'Total score';
  const tb = document.createElement('b');
  tb.textContent = total;
  totalRow.append(tb);
  linesEl.append(totalRow);
  endEl.style.display = 'block';
  bannerEl.style.display = 'none';
  statusEl.textContent = document.getElementById('end-title').textContent;
  if (failed) audio.crash(); else audio.success();
  if (!failed) {
    const key = `aurora-post-best-${game.missionId}`;
    if (total > Number(localStorage.getItem(key) || 0)) localStorage.setItem(key, String(total));
  }
}

function advanceObjective(points, label, toast) {
  game.run.log.push({ label, points });
  game.run.score += points;
  game.run.index++;
  game.run.objectiveSince = game.run.elapsed;
  if (toast) showToast(toast);
  const next = currentObjective(game.run);
  if (!next && game.run.def.finishAtLastObjective) {
    endSortie(false);
  } else if (next) {
    showBanner(next.label, next.kind === 'land' ? 'Line up on the lit strip, flaps down with F, gentle sink.' : '', 3.2);
  }
}

function dropCrate() {
  const run = game.run, f = game.flight;
  const objective = currentObjective(run);
  if (f.onGround) { showToast('You are on the ground — brake with B, drop crates from the air'); return; }
  if (!objective || objective.kind !== 'drop') { showToast('No drop due right now'); return; }
  if (run.cratesLeft <= 0) { showToast('No crates left aboard'); return; }
  run.cratesLeft--;
  const fwd = forwardVector(f);
  run.cratesInAir.push({
    x: f.pos[0], y: f.pos[1] - 3, z: f.pos[2],
    vx: fwd[0] * f.speed * 0.5, vz: fwd[2] * f.speed * 0.5, vy: -1, swing: 0,
  });
  audio.dropWhistle();
  showToast(`Crate away — ${run.cratesLeft} left`);
}

function handleFlightEvents(events) {
  const f = game.flight, run = game.run;
  for (const event of events) {
    if (event === 'liftoff') showToast('Airborne — climb out over the fjord');
    if (event === 'crash') { f.hull = 0; endSortie(true, 'Crashed'); }
    if (event === 'splash') { audio.thud(); showToast('Skis dug into the water — hull damaged'); }
    if (event === 'hard-landing') { audio.thud(); showToast('Heavy arrival — hull damaged'); }
    if (event === 'touchdown' || event === 'touchdown-runway') {
      audio.thud();
      const objective = currentObjective(run);
      if (objective && objective.kind === 'land' && event === 'touchdown-runway' && f.airborneOnce) {
        const bonus = landingBonus(f.touchdownSink, true);
        showToast(`${bonus.verdict} — roll to a stop`);
        run.pendingLanding = bonus;
      } else if (event === 'touchdown') {
        showToast('Down in the snow — throttle up and pull to take off again');
      }
    }
    if (f.hull <= 0 && game.mode === 'playing') endSortie(true, 'Airframe written off');
  }
}

function updateObjectives(dt) {
  const run = game.run, f = game.flight;
  const objective = currentObjective(run);
  if (!objective) return;
  if (objective.kind === 'ring') {
    const result = checkRingPass(objective, game.prevPos, f.pos);
    if (result.passed) {
      const points = result.centre ? 800 : 500;
      audio.ringChime(result.centre);
      advanceObjective(points, result.centre ? `${objective.label} centre` : objective.label,
        result.centre ? `Centre hit! +${points}` : `Through the ring +${points}`);
      return;
    }
    // Flew well past a ring without threading it: it stays live, turn back for it.
    if (run.elapsed - run.objectiveSince > 75) {
      showToast('The gold marker still points at your ring — turn back for it');
      run.objectiveSince = run.elapsed;
    }
  }
  if (objective.kind === 'land' && f.onGround && f.airborneOnce &&
      isOnRunway(f.pos[0], f.pos[2]) && f.speed < 7 && run.pendingLanding) {
    const bonus = run.pendingLanding;
    run.pendingLanding = null;
    advanceObjective(bonus.points, bonus.verdict, `${bonus.verdict} +${bonus.points}`);
    if (!currentObjective(run)) endSortie(false);
  }
  const landed = stepCrates(run, dt, run.def.wind,
    (x, z) => Math.max(terrainHeight(x, z), WATER_Y));
  for (const crate of landed) {
    const obj = currentObjective(run);
    if (obj && obj.kind === 'drop') {
      const scored = scoreDrop(obj, crate);
      if (scored.points >= 180) {
        audio.ringChime(scored.points >= 900);
        advanceObjective(scored.points, `${obj.label}: ${scored.verdict}`,
          `${scored.verdict} (${Math.round(scored.miss)} m) +${scored.points}`);
      } else if (run.cratesLeft <= 0 && run.cratesInAir.length === 0) {
        endSortie(true, 'The mail never arrived');
      } else {
        showToast(`${scored.verdict} (${Math.round(scored.miss)} m off) — ${run.cratesLeft} crates left, go again`);
      }
    }
  }
}

function thermalLift(f) {
  // Rising air over the village rooftops and the sunlit east slopes.
  let lift = 0;
  for (const place of [...MISSIONS.mail.objectives.slice(0, 3), CABIN]) {
    const d = Math.hypot(f.pos[0] - place.x, f.pos[2] - place.z);
    if (d < 210 && f.pos[1] < 320) lift = Math.max(lift, 1.5 * (1 - d / 210));
  }
  return lift;
}

function stepGame(dt) {
  const f = game.flight, run = game.run;
  run.elapsed += dt;
  game.prevPos = [...f.pos];
  const controls = input.readControls();
  const gust = Math.sin(game.time * 0.9) * 0.05 + Math.sin(game.time * 2.7) * 0.03;
  const events = stepFlight(f, controls, dt,
    { wind: run.def.wind, gust: f.onGround ? 0 : gust, lift: thermalLift(f) });
  handleFlightEvents(events);
  if (game.mode === 'playing') updateObjectives(dt);
  if (f.fuel <= 0 && f.onGround && f.speed < 4 && game.mode === 'playing') {
    endSortie(true, 'Out of fuel');
  }
  // Warnings, in the order a pilot would want them.
  game.warningCooldown -= dt;
  const agl = altitudeAboveGround(f);
  let warning = '';
  if (f.stalled) warning = 'STALL';
  else if (!f.onGround && agl < 26 && f.verticalSpeed < -3.5) warning = 'SINK RATE';
  else if (f.fuel < 15) warning = 'LOW FUEL';
  else if (f.hull < 40) warning = 'HULL DAMAGE';
  if (warning && warning !== game.warning && game.warningCooldown <= 0) {
    audio.warning();
    game.warningCooldown = 2.4;
  }
  game.warning = warning;
  audio.update(f.rpm, f.speed);
}

function desiredCamera() {
  const f = game.flight;
  if (game.mode === 'menu') {
    const a = game.time * 0.07;
    return {
      eye: [RUNWAY.x + Math.sin(a) * 120, RUNWAY.y + 46, RUNWAY.z + 190 + Math.cos(a) * 70],
      target: [RUNWAY.x, RUNWAY.y + 10, RUNWAY.z + 60],
      up: [0, 1, 0],
    };
  }
  if (game.cameraMode === 'cockpit') {
    const fwd = aircraftDirection(f.heading, f.pitch, f.roll, [0, 0, -1]);
    const up = aircraftDirection(f.heading, f.pitch, f.roll, [0, 1, 0]);
    const eye = [f.pos[0] + fwd[0] * 4.6, f.pos[1] + 2.55, f.pos[2] + fwd[2] * 4.6];
    return { eye, target: [eye[0] + fwd[0] * 120, eye[1] + fwd[1] * 120 - 7, eye[2] + fwd[2] * 120], up };
  }
  const back = headingVector(f.heading + Math.PI);
  const eye = [f.pos[0] + back[0] * 34, f.pos[1] + 11.5, f.pos[2] + back[2] * 34];
  const ahead = headingVector(f.heading);
  return {
    eye,
    target: [f.pos[0] + ahead[0] * 46, f.pos[1] + 3.5 + Math.sin(f.pitch) * 26, f.pos[2] + ahead[2] * 46],
    up: [0, 1, 0],
  };
}

function snapCamera() {
  const cam = desiredCamera();
  game.cameraEye = [...cam.eye];
  game.cameraTarget = [...cam.target];
}

function updateCamera(dt) {
  const cam = desiredCamera();
  if (game.cameraMode === 'cockpit' && game.mode !== 'menu') {
    game.cameraEye = cam.eye;
    game.cameraTarget = cam.target;
    game.cameraUp = cam.up;
    return;
  }
  const k = Math.min(1, dt * 3.4);
  for (let i = 0; i < 3; i++) {
    game.cameraEye[i] = lerp(game.cameraEye[i], cam.eye[i], k);
    game.cameraTarget[i] = lerp(game.cameraTarget[i], cam.target[i], k);
  }
  // Never let the chase camera dip under the snow.
  const floorY = Math.max(terrainHeight(game.cameraEye[0], game.cameraEye[2]), WATER_Y) + 3.2;
  game.cameraEye[1] = Math.max(game.cameraEye[1], floorY);
  game.cameraUp = [0, 1, 0];
}

function projectObjective(camera, fovY) {
  const objective = currentObjective(game.run);
  if (!objective || game.mode !== 'playing') return null;
  const aspect = glCanvas.clientWidth / glCanvas.clientHeight;
  const mvp = mat4Multiply(mat4Perspective(fovY, aspect, 0.4, 9000),
    mat4LookAt(camera.eye, camera.target, camera.up));
  const p = [objective.x, objective.y + (objective.kind === 'ring' ? 0 : 26), objective.z];
  const clip = [0, 1, 2, 3].map((r) =>
    mvp[r] * p[0] + mvp[4 + r] * p[1] + mvp[8 + r] * p[2] + mvp[12 + r]);
  const behind = clip[3] <= 0;
  const nx = behind ? -clip[0] / Math.abs(clip[3] || 1) : clip[0] / clip[3];
  const ny = behind ? -0.4 : clip[1] / clip[3];
  return {
    x: (nx * 0.5 + 0.5) * glCanvas.clientWidth,
    y: (0.5 - ny * 0.5) * glCanvas.clientHeight,
    behind,
  };
}

function drawScene(camera, fovY) {
  renderer.beginFrame(camera, fovY, game.time);
  renderer.drawWorldMesh(meshes.terrain);
  renderer.drawWorldMesh(meshes.water, 0.93);
  renderer.drawWorldMesh(meshes.forest);
  renderer.drawWorldMesh(meshes.villages);
  renderer.drawWorldMesh(meshes.runway);
  // Rescue flare smoke over the cabin, drifting with the wind.
  for (let i = 0; i < 5; i++) {
    const rise = ((game.time * 7 + i * 17) % 85);
    const sway = Math.sin(game.time * 0.8 + i) * 3;
    renderer.drawModelMesh(meshes.smoke, mat4Placed(
      [CABIN.x - 55 + game.run.def.wind[0] * rise * 0.14 + sway,
       CABIN.y + 8 + rise, CABIN.z + 30 + game.run.def.wind[1] * rise * 0.14],
      i * 1.3, 0.7 + rise / 55), 0.34);
  }
  // Windsock streaming downwind beside the strip.
  const wind = game.run.def.wind;
  const sockHeading = Math.atan2(wind[0], -wind[1]);
  renderer.drawModelMesh(meshes.windsock, mat4Placed(
    [RUNWAY.x - 46, RUNWAY.y + 17.6, RUNWAY.z - 190], -sockHeading, 1, Math.PI / 2 - 0.22));
  // Rings: the live one gold and pulsing, the rest dimmer, done ones green.
  if (game.run.def.id === 'rings' && game.mode !== 'menu') {
    game.run.def.objectives.forEach((ring, i) => {
      const live = i === game.run.index;
      const scale = live ? 1 + Math.sin(game.time * 3.2) * 0.045 : 1;
      renderer.drawModelMesh(i < game.run.index ? meshes.ringDone : meshes.ring,
        mat4Placed([ring.x, ring.y, ring.z], i >= 6 ? 0.7 : 0.12, scale),
        live ? 1 : 0.55);
    });
  }
  for (const crate of [...game.run.cratesInAir, ...game.run.dropped]) {
    const sway = Math.sin(crate.swing || 0) * 0.16;
    renderer.drawModelMesh(meshes.crate,
      mat4Aircraft([crate.x, crate.y, crate.z], sway, sway * 0.6, sway, 1.7));
  }
  // The plane, its spinning prop, blur disc and landing-light cone.
  const f = game.flight;
  const planeMatrix = mat4Aircraft(f.pos, f.heading, f.pitch, f.roll);
  renderer.drawModelMesh(meshes.plane, planeMatrix);
  const propMatrix = mat4Multiply(planeMatrix,
    mat4Placed([0, 0.1, -7.55], 0, 1, 0, f.propAngle));
  if (game.cameraMode !== 'cockpit') renderer.drawModelMesh(meshes.propeller, propMatrix);
  if (f.rpm > 0.12) {
    renderer.drawModelMesh(meshes.propDisc,
      mat4Multiply(planeMatrix, mat4Placed([0, 0.1, -7.5])), 0.16 + f.rpm * 0.14);
  }
  if (game.cameraMode !== 'cockpit' && (!f.onGround || f.speed > 12)) {
    renderer.drawModelMesh(meshes.lightCone,
      mat4Multiply(planeMatrix, mat4Placed([0, -0.6, -7.2])), 0.10);
  }
  renderer.drawWorldMesh(meshes.clouds, 0.82);
}

function resizeHud() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  hudCanvas.width = Math.round(window.innerWidth * dpr);
  hudCanvas.height = Math.round(window.innerHeight * dpr);
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeHud);
resizeHud();

function handleEvents() {
  for (const event of input.drainEvents()) {
    audio.ensureStarted();
    if (game.mode === 'menu') {
      if (event === 'mission1') startMission('rings');
      if (event === 'mission2') startMission('mail');
      if (event === 'mission3') startMission('rescue');
      continue;
    }
    if (event === 'menu') backToMenu();
    else if (event === 'restart' || (event === 'confirm' && game.mode === 'ended')) {
      startMission(game.missionId);
    } else if (game.mode === 'playing') {
      if (event === 'camera') {
        game.cameraMode = game.cameraMode === 'chase' ? 'cockpit' : 'chase';
        snapCamera();
        showToast(game.cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.6);
      }
      if (event === 'flaps') {
        game.flight.flaps = game.flight.flaps ? 0 : 1;
        showToast(game.flight.flaps ? 'Flaps down — slower stall, more drag' : 'Flaps up', 1.8);
      }
      if (event === 'drop') dropCrate();
      if (event === 'pause') game.paused = !game.paused;
      if (event === 'mute') showToast(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.6);
    }
  }
}

for (const card of document.querySelectorAll('.mission-card')) {
  card.addEventListener('click', () => startMission(card.dataset.mission));
}
refreshBestScores();

if (shotName && applyShotScene(shotName, game)) {
  game.shotFrozen = true;
  bannerEl.style.display = 'none';
}

let lastTimestamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  game.time += dt;
  handleEvents();
  if (game.mode === 'playing' && !game.paused && !game.shotFrozen) {
    // Fixed substeps keep the flight model stable at any frame rate.
    let remaining = dt;
    while (remaining > 0 && game.mode === 'playing') {
      const step = Math.min(remaining, 1 / 90);
      stepGame(step);
      remaining -= step;
    }
  } else if (game.shotFrozen) {
    game.flight.propAngle += dt * 60;
    for (const crate of game.run.cratesInAir) crate.swing += dt * 2.1;
  }
  if (game.time > game.bannerUntil) bannerEl.style.display = 'none';
  if (game.time > game.toastUntil) toastEl.style.display = 'none';
  updateCamera(dt);
  const f = game.flight;
  const fovY = (game.cameraMode === 'cockpit' ? 74 : 66 + clamp(f.speed / 118, 0, 1) * 9) * DEG;
  const camera = { eye: game.cameraEye, target: game.cameraTarget, up: game.cameraUp || [0, 1, 0] };
  drawScene(camera, fovY);
  if (game.mode !== 'menu') {
    drawHud(hudCtx, window.innerWidth, window.innerHeight, {
      flight: f, run: game.run, objective: currentObjective(game.run),
      objectiveScreen: projectObjective(camera, fovY),
      cameraMode: game.cameraMode, wind: game.run.def.wind,
      warning: game.warning, paused: game.paused,
    });
  } else {
    hudCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}
requestAnimationFrame(frame);
