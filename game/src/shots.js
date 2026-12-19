// Staged scenes for the entry screenshots (?shot=cover|cockpit|drop|land). Each one
// puts the real game into a mid-sortie moment — same renderer, same HUD, same physics
// state — and holds it there while the aurora and propeller keep moving.
import { DEG } from './glmath.js';
import { channelCentreX, VILLAGES, RUNWAY } from './world.js';

function placePlane(game, pos, headingDeg, pitchDeg, rollDeg, speed, throttle) {
  const f = game.flight;
  f.pos = [...pos];
  f.heading = headingDeg * DEG;
  f.pitch = pitchDeg * DEG;
  f.roll = rollDeg * DEG;
  f.speed = speed;
  f.throttle = throttle;
  f.rpm = throttle;
  f.onGround = false;
  f.airborneOnce = true;
  f.verticalSpeed = Math.sin(f.pitch) * speed;
}

export function applyShotScene(name, game) {
  if (name === 'cover') {
    // Banking toward the third golden ring, fjord and villages below, aurora overhead.
    game.startMission('rings', true);
    game.run.index = 2;
    game.run.score = 1450;
    game.run.elapsed = 96;
    game.run.log = [{ label: 'Ring 1 centre', points: 800 }, { label: 'Ring 2', points: 650 }];
    const z = -520;
    placePlane(game, [channelCentreX(z) - 40, 205, z], 8, 4, 26, 57, 0.84);
    game.flight.fuel = 88;
    game.cameraMode = 'chase';
    game.snapCamera();
    return true;
  }
  if (name === 'cockpit') {
    // From the pilot's seat: lit instruments, nose and prop in frame, Bjornvik ahead.
    game.startMission('mail', true);
    const v = VILLAGES[0];
    placePlane(game, [v.x + 330, 150, v.z + 560], -31, -3, -9, 49, 0.72);
    game.flight.fuel = 81;
    game.run.elapsed = 74;
    game.cameraMode = 'cockpit';
    game.snapCamera();
    return true;
  }
  if (name === 'drop') {
    // The mail crate under its parachute, drifting down to the Solsund pad.
    game.startMission('mail', true);
    game.run.index = 1;
    game.run.score = 900;
    game.run.elapsed = 188;
    game.run.cratesLeft = 4;
    const v = VILLAGES[1];
    placePlane(game, [v.x - 430, 168, v.z + 195], 47, 0, 17, 46, 0.66);
    game.flight.fuel = 73;
    game.run.cratesInAir = [{
      x: v.x - 344, y: v.y + 104, z: v.z + 163, vx: 2, vz: -3, vy: -7, swing: 1.2,
    }];
    game.cameraMode = 'chase';
    game.snapCamera();
    return true;
  }
  if (name === 'land') {
    // Final approach to the lit home strip, flaps down, rescue supplies delivered.
    game.startMission('rescue', true);
    game.run.index = 1;
    game.run.score = 900;
    game.run.elapsed = 402;
    game.run.cratesLeft = 2;
    placePlane(game, [RUNWAY.x + 26, RUNWAY.y + 88, RUNWAY.z + 690], -2, -4, 3, 35, 0.34);
    game.flight.flaps = 1;
    game.flight.fuel = 21;
    game.cameraMode = 'chase';
    game.snapCamera();
    return true;
  }
  return false;
}
