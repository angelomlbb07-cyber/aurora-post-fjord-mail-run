// The little orange ski-plane: its built-up mesh (fuselage, high wing, struts, tail,
// skis, spinning propeller) and a forgiving but honest flight model — throttle, drag,
// stall, banked turns, crosswind, ground roll and landing judgement.
import { clamp, lerp, DEG, wrapAngle } from './glmath.js';
import { MeshBuilder, terrainHeight, isOnRunway, RUNWAY, WATER_Y } from './world.js';

const ORANGE = [0.95, 0.45, 0.10], CREAM = [0.97, 0.92, 0.82], TEAL = [0.08, 0.38, 0.45];
const GLASS = [0.35, 0.75, 0.95], DARK = [0.13, 0.14, 0.18];

export function buildPlaneMesh() {
  const b = new MeshBuilder();
  // Fuselage: tapered octagonal tube from tail (z +7.5) to cowling (z -7).
  const sections = [
    { z: 7.6, r: 0.55, y: 0.9 }, { z: 4.5, r: 1.15, y: 0.55 }, { z: 0.5, r: 1.65, y: 0.25 },
    { z: -3.2, r: 1.75, y: 0.15 }, { z: -5.8, r: 1.55, y: 0.1 }, { z: -7.0, r: 1.15, y: 0.1 },
  ];
  const sides = 10;
  const ringPoint = (s, i) => {
    const a = (i / sides) * Math.PI * 2;
    return [Math.cos(a) * s.r, s.y + Math.sin(a) * s.r, s.z];
  };
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < sides; i++) {
      const colour = s >= 3 ? ORANGE : (i % 2 ? CREAM : [0.93, 0.87, 0.74]);
      b.quad(ringPoint(sections[s], i), ringPoint(sections[s], i + 1),
             ringPoint(sections[s + 1], i + 1), ringPoint(sections[s + 1], i), colour);
    }
  }
  b.box(0, 0.1, -7.15, 2.5, 2.5, 0.5, TEAL);                       // cowling face
  // Cabin glasshouse under the wing.
  b.box(0, 1.85, -1.7, 2.5, 1.5, 4.6, GLASS, 0, 1.05);
  b.box(0, 2.68, -1.7, 2.7, 0.35, 4.9, ORANGE);
  // High wing with cream tips and teal stripes, slight dihedral via two halves.
  for (const side of [-1, 1]) {
    b.box(side * 6.4, 3.15, -1.9, 12.8, 0.42, 3.6, ORANGE);
    b.box(side * 11.9, 3.28, -1.9, 2.4, 0.46, 3.6, CREAM);
    b.box(side * 6.4, 3.42, -1.9, 12.8, 0.14, 0.9, TEAL);
    // Wing struts down to the fuselage.
    b.box(side * 3.4, 1.15, -2.9, 0.34, 4.6, 0.34, DARK);
    b.box(side * 3.4, 1.15, -0.9, 0.34, 4.6, 0.34, DARK);
    // Ski and its legs.
    b.box(side * 2.5, -2.55, -1.6, 1.15, 0.35, 10.5, TEAL);
    b.box(side * 2.5, -2.25, -6.6, 1.15, 0.35, 2.6, TEAL);
    b.box(side * 2.1, -1.15, -3.4, 0.4, 2.6, 0.4, DARK);
    b.box(side * 2.1, -1.15, 0.6, 0.4, 2.6, 0.4, DARK);
    // Navigation lights: red port, green starboard, both lit.
    b.box(side * 13.05, 3.25, -1.9, 0.55, 0.55, 0.9, side < 0 ? [2.2, 0.25, 0.2] : [0.3, 2.2, 0.6], 0, 1.6);
  }
  // Tail feathers with a cream rudder flash.
  b.box(0, 1.05, 7.3, 8.6, 0.36, 2.7, ORANGE);
  b.box(0, 2.9, 7.5, 0.4, 4.3, 2.9, ORANGE);
  b.box(0, 3.6, 7.5, 0.46, 2.4, 2.0, CREAM);
  b.box(0, 1.0, 8.85, 0.5, 0.5, 0.5, [2.0, 2.0, 1.8], 0, 1.6);     // tail light
  // Exhaust stub and pitot.
  b.box(1.5, -0.9, -5.6, 0.45, 0.45, 1.8, DARK);
  b.box(-5.2, 2.6, -3.9, 0.18, 0.18, 1.6, DARK);
  return b.build();
}

// Propeller as its own mesh so it can spin: two blades plus a translucent blur disc.
export function buildPropellerMesh() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 0.85, 7.6, 0.28, [0.20, 0.13, 0.09]);
  b.box(0, 3.45, 0, 0.9, 0.9, 0.3, [0.98, 0.80, 0.25], 0, 1.0);
  b.box(0, -3.45, 0, 0.9, 0.9, 0.3, [0.98, 0.80, 0.25], 0, 1.0);
  b.cone(0, 0, -0.9, 0.75, 1.5, ORANGE, 9);
  return b.build();
}

export function buildPropDiscMesh() {
  const b = new MeshBuilder();
  const sides = 24;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    b.tri([0, 0, 0], [Math.cos(a0) * 3.9, Math.sin(a0) * 3.9, 0],
          [Math.cos(a1) * 3.9, Math.sin(a1) * 3.9, 0], [0.75, 0.78, 0.85], 0.85);
  }
  return b.build();
}

export const STALL_SPEED = 24;         // m/s, flaps down lowers it
export const GEAR_HEIGHT = 2.75;       // ski bottoms below the centre of mass

export function createFlightState() {
  return {
    pos: [RUNWAY.x, RUNWAY.y + GEAR_HEIGHT + 0.4, RUNWAY.z + 235],
    heading: 0, pitch: 0, roll: 0,
    speed: 0, verticalSpeed: 0, throttle: 0, rpm: 0,
    fuel: 100, hull: 100, flaps: 0, onGround: true, airborneOnce: false,
    stalled: false, propAngle: 0, touchdownSink: 0, distanceFlown: 0,
  };
}

export function forwardVector(state) {
  const cp = Math.cos(state.pitch);
  return [Math.sin(state.heading) * cp, Math.sin(state.pitch), -Math.cos(state.heading) * cp];
}

export function altitudeAboveGround(state) {
  return state.pos[1] - GEAR_HEIGHT - Math.max(terrainHeight(state.pos[0], state.pos[2]), WATER_Y);
}

// One physics step. input: {pitch, roll, rudder, throttleDelta, brake} in -1..1.
// env: {wind: [x,z], gust} — returns events like 'touchdown', 'crash', 'splash'.
export function stepFlight(state, input, dt, env) {
  const events = [];
  state.throttle = clamp(state.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  if (state.fuel <= 0) state.throttle = 0;
  state.rpm = lerp(state.rpm, state.throttle, Math.min(1, dt * 1.6));
  state.propAngle += dt * (4 + state.rpm * 95);
  state.fuel = Math.max(0, state.fuel - dt * (0.16 + state.throttle * 0.62));

  const stallSpeed = STALL_SPEED - state.flaps * 5;
  const authority = clamp(state.speed / 42, 0.12, 1);
  state.stalled = !state.onGround && state.speed < stallSpeed;

  if (!state.onGround) {
    // Pitch and bank answer in proportion to airflow; a stall drops the nose.
    state.pitch += input.pitch * dt * 0.85 * authority;
    if (state.stalled) state.pitch -= dt * 0.55;
    state.pitch = clamp(state.pitch, -0.72, 0.62);
    const targetRoll = input.roll * 1.05;
    state.roll = lerp(state.roll, targetRoll, Math.min(1, dt * (2.2 * authority + 0.4)));
    // Banked turn plus a little rudder; slower flight turns tighter.
    state.heading = wrapAngle(state.heading +
      (Math.sin(state.roll) * 9.81 / Math.max(state.speed, 18) + input.rudder * 0.16 * authority) * dt);
  } else {
    state.pitch = lerp(state.pitch, state.speed > stallSpeed ? input.pitch * 0.30 : 0, Math.min(1, dt * 3));
    state.roll = lerp(state.roll, 0, Math.min(1, dt * 4));
    state.heading = wrapAngle(state.heading + input.rudder * dt * clamp(state.speed / 22, 0, 1) * 0.5);
  }

  // Longitudinal: thrust, drag, gravity along the flight path, flap drag.
  const thrust = state.rpm * 8.6;
  const drag = 0.00185 * state.speed * state.speed + state.flaps * 1.5 + (state.onGround ? 0.55 : 0);
  state.speed = clamp(state.speed + (thrust - drag - Math.sin(state.pitch) * 9.81) * dt, 0, 118);
  if (input.brake && state.onGround) state.speed = Math.max(0, state.speed - dt * 13);

  const fwd = forwardVector(state);
  const liftFactor = clamp(state.speed / (stallSpeed * 1.18), 0, 1);
  let vy = fwd[1] * state.speed;
  if (!state.onGround && liftFactor < 1) vy -= (1 - liftFactor) * 13;
  // Ridge lift and village thermals: gentle rising air over sun-warmed slopes and rooftops.
  vy += env.lift || 0;
  state.verticalSpeed = lerp(state.verticalSpeed, vy, Math.min(1, dt * 3.5));

  const gustRoll = env.gust || 0;
  if (!state.onGround) state.roll = clamp(state.roll + gustRoll * dt, -1.25, 1.25);

  state.pos[0] += (fwd[0] * state.speed + env.wind[0]) * dt;
  state.pos[2] += (fwd[2] * state.speed + env.wind[1]) * dt;
  state.pos[1] += state.verticalSpeed * dt;
  state.distanceFlown += state.speed * dt;
  state.pos[0] = clamp(state.pos[0], -3050, 3050);
  state.pos[2] = clamp(state.pos[2], -3050, 3050);
  state.pos[1] = Math.min(state.pos[1], 1150);

  // Ground contact: judge the arrival by sink rate, bank and surface.
  const groundY = Math.max(terrainHeight(state.pos[0], state.pos[2]), WATER_Y);
  const skiY = state.pos[1] - GEAR_HEIGHT;
  if (skiY <= groundY + 0.05) {
    const sink = -state.verticalSpeed;
    const onWater = terrainHeight(state.pos[0], state.pos[2]) < WATER_Y;
    if (!state.onGround) {
      state.touchdownSink = sink;
      const hard = sink > 5.2 || Math.abs(state.roll) > 0.52 || state.pitch < -0.20;
      const fatal = sink > 9.5 || Math.abs(state.roll) > 0.95 || state.speed > 86;
      if (fatal) { events.push('crash'); }
      else if (onWater && sink > 2.6) { events.push('splash'); state.hull -= 34; }
      else if (hard) { events.push('hard-landing'); state.hull -= 22; }
      else events.push(isOnRunway(state.pos[0], state.pos[2]) ? 'touchdown-runway' : 'touchdown');
      state.onGround = true;
    }
    state.pos[1] = groundY + GEAR_HEIGHT;
    if (state.verticalSpeed < 0) state.verticalSpeed = 0;
    // Rolling resistance off the strip; skis on rough snow slow her fast.
    if (!isOnRunway(state.pos[0], state.pos[2]) && !onWater) {
      state.speed = Math.max(0, state.speed - dt * 6.5);
    }
    // Rotate: enough speed and a pull lifts her off again.
    if (state.speed > stallSpeed * 1.12 && input.pitch > 0.25) {
      state.onGround = false;
      state.airborneOnce = true;
      state.pos[1] += 0.4;
      events.push('liftoff');
    }
  } else if (skiY > groundY + 2.2) {
    if (state.onGround) { state.onGround = false; state.airborneOnce = true; events.push('liftoff'); }
  }
  return events;
}

export function speedKnots(state) { return state.speed * 1.944; }
export function altitudeFeet(state) { return Math.max(0, (state.pos[1] - RUNWAY.y) * 3.281); }
export function headingDegrees(state) {
  const d = Math.round(((state.heading / DEG) % 360 + 360) % 360);
  return d === 0 ? 360 : d;
}
