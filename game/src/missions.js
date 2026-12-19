// The three sorties: a ring course up the fjord, mail drops to the villages, and a
// rescue supply drop with a fuel clock. Each mission is a list of objectives the HUD
// points at; finishing the last one either ends the sortie or sends you home to land.
import { channelCentreX, VILLAGES, CABIN, RUNWAY } from './world.js';
import { distance2D } from './glmath.js';

function ringCourse() {
  // Eight gates following the fjord north, then swinging east back toward the strip.
  const zs = [420, -160, -760, -1360, -1960, -2380];
  const rings = zs.map((z, i) => ({
    kind: 'ring', x: channelCentreX(z) + (i % 2 ? 90 : -70), y: 165 + (i % 3) * 55, z,
    radius: 46, label: `Ring ${i + 1} of 8`,
  }));
  rings.push({ kind: 'ring', x: 520, y: 230, z: -1500, radius: 46, label: 'Ring 7 of 8' });
  rings.push({ kind: 'ring', x: 820, y: 180, z: -420, radius: 46, label: 'Ring 8 of 8' });
  return rings;
}

export const MISSIONS = {
  rings: {
    id: 'rings', title: 'Fjord Ring Run', wind: [2.2, 0.6], fuel: 100,
    briefing: 'Thread all eight golden rings. Centre hits pay double.',
    objectives: ringCourse(),
    finishAtLastObjective: true,
  },
  mail: {
    id: 'mail', title: 'Village Mail Drop', wind: [-3.4, 1.2], fuel: 100,
    briefing: 'Drop a crate on each village pad with Space, then land at home.',
    objectives: [
      ...VILLAGES.map((v) => ({
        kind: 'drop', x: v.x, y: v.y, z: v.z, radius: 58, label: `Mail for ${v.name}`,
      })),
      { kind: 'land', x: RUNWAY.x, y: RUNWAY.y, z: RUNWAY.z, radius: 90, label: 'Land on the home strip' },
    ],
    crates: 6,
  },
  rescue: {
    id: 'rescue', title: 'Dawn Rescue', wind: [5.2, -2.0], fuel: 62,
    briefing: 'Drop supplies by the cabin flare, then get home before the tank runs dry.',
    objectives: [
      { kind: 'drop', x: CABIN.x - 55, y: CABIN.y, z: CABIN.z + 30, radius: 52, label: 'Supplies for the cabin' },
      { kind: 'land', x: RUNWAY.x, y: RUNWAY.y, z: RUNWAY.z, radius: 90, label: 'Land on the home strip' },
    ],
    crates: 3,
  },
};

export function createMissionRun(id) {
  const def = MISSIONS[id];
  return {
    def, index: 0, score: 0, elapsed: 0, cratesLeft: def.crates ?? 0,
    cratesInAir: [], dropped: [], finished: false, failed: false, failReason: '',
    log: [], objectiveSince: 0,
  };
}

export function currentObjective(run) {
  return run.def.objectives[run.index] || null;
}

export function objectiveDistance(run, pos) {
  const obj = currentObjective(run);
  if (!obj) return 0;
  return Math.hypot(pos[0] - obj.x, pos[1] - obj.y, pos[2] - obj.z);
}

// Ring pass test: the plane crossed the ring plane within its radius this step.
export function checkRingPass(objective, prevPos, pos) {
  // Rings face roughly along the course (northbound, then home): use the z crossing
  // for the fjord gates and a plain proximity sphere as the forgiving fallback.
  const crossedZ = (prevPos[2] - objective.z) * (pos[2] - objective.z) <= 0 &&
                   Math.abs(prevPos[2] - objective.z) < 90;
  const radial = Math.hypot(pos[0] - objective.x, pos[1] - objective.y);
  if (crossedZ && radial < objective.radius) {
    return { passed: true, centre: radial < objective.radius * 0.42, radial };
  }
  const dist = Math.hypot(pos[0] - objective.x, pos[1] - objective.y, pos[2] - objective.z);
  if (dist < objective.radius * 0.62) {
    return { passed: true, centre: dist < objective.radius * 0.30, radial: dist };
  }
  return { passed: false, centre: false, radial };
}

// A falling crate: parachute slows it, wind pushes it, the pad judges where it lands.
export function stepCrates(run, dt, wind, groundHeightAt) {
  const landed = [];
  for (const crate of run.cratesInAir) {
    crate.vy = Math.max(crate.vy - 9.81 * dt, -7.5);
    crate.x += (crate.vx + wind[0] * 0.8) * dt;
    crate.z += (crate.vz + wind[1] * 0.8) * dt;
    crate.y += crate.vy * dt;
    crate.vx *= (1 - dt * 0.55);
    crate.vz *= (1 - dt * 0.55);
    crate.swing += dt * 2.1;
    const ground = groundHeightAt(crate.x, crate.z);
    if (crate.y <= ground + 1.8) {
      crate.y = ground + 1.8;
      landed.push(crate);
    }
  }
  run.cratesInAir = run.cratesInAir.filter((c) => !landed.includes(c));
  run.dropped.push(...landed);
  return landed;
}

export function scoreDrop(objective, crate) {
  const miss = distance2D(crate.x, crate.z, objective.x, objective.z);
  if (miss <= 18) return { points: 900, verdict: 'Bullseye drop', miss };
  if (miss <= objective.radius) return { points: Math.round(650 - miss * 5), verdict: 'Delivered', miss };
  if (miss <= objective.radius * 1.9) return { points: 180, verdict: 'Long walk for the postman', miss };
  return { points: 0, verdict: 'Lost in the snow', miss };
}

export function landingBonus(touchdownSink, onRunway) {
  if (!onRunway) return { points: 120, verdict: 'Down in the snow' };
  if (touchdownSink < 1.2) return { points: 800, verdict: 'Greaser landing' };
  if (touchdownSink < 2.6) return { points: 550, verdict: 'Smooth landing' };
  if (touchdownSink < 4.2) return { points: 320, verdict: 'Firm arrival' };
  return { points: 140, verdict: 'Heavy landing' };
}

export function finalScoreLines(run, flight) {
  const lines = [...run.log];
  const timeBonus = Math.max(0, Math.round(1400 - run.elapsed * 2.2));
  if (run.finished && !run.failed) {
    lines.push({ label: 'Time bonus', points: timeBonus });
    lines.push({ label: 'Fuel remaining', points: Math.round(flight.fuel * 4) });
    lines.push({ label: 'Hull intact', points: Math.round(flight.hull * 3) });
  }
  const total = lines.reduce((sum, l) => sum + l.points, 0);
  return { lines, total };
}
