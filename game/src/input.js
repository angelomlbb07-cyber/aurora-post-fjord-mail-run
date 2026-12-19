// Keyboard and mouse controls. Keys are tracked as held state; one-shot actions
// (camera, flaps, drop, pause...) are queued as events the main loop drains.
import { clamp } from './glmath.js';

export function createInput(canvas) {
  const held = new Set();
  const events = [];
  let mouseSteer = null;      // {x, y} in -1..1 while the button is held
  let wheelThrottle = 0;

  const ACTION_KEYS = {
    KeyC: 'camera', KeyF: 'flaps', Space: 'drop', KeyP: 'pause', KeyR: 'restart',
    KeyM: 'mute', Escape: 'menu', Enter: 'confirm',
    Digit1: 'mission1', Digit2: 'mission2', Digit3: 'mission3',
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat && ACTION_KEYS[e.code]) events.push(ACTION_KEYS[e.code]);
    held.add(e.code);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('mousedown', (e) => {
    mouseSteer = { x: 0, y: 0, startX: e.clientX, startY: e.clientY };
  });
  window.addEventListener('mousemove', (e) => {
    if (!mouseSteer) return;
    mouseSteer.x = clamp((e.clientX - mouseSteer.startX) / 190, -1, 1);
    mouseSteer.y = clamp((e.clientY - mouseSteer.startY) / 150, -1, 1);
  });
  window.addEventListener('mouseup', () => { mouseSteer = null; });
  window.addEventListener('wheel', (e) => {
    wheelThrottle = clamp(wheelThrottle - Math.sign(e.deltaY) * 0.09, -0.4, 0.4);
  }, { passive: true });

  function readControls() {
    let pitch = 0, roll = 0, rudder = 0, throttleDelta = 0;
    if (held.has('ArrowUp') || held.has('KeyW')) pitch -= 1;      // push: nose down
    if (held.has('ArrowDown') || held.has('KeyS')) pitch += 1;    // pull: nose up
    if (held.has('ArrowLeft') || held.has('KeyA')) roll -= 1;
    if (held.has('ArrowRight') || held.has('KeyD')) roll += 1;
    if (held.has('KeyQ')) rudder -= 1;
    if (held.has('KeyE')) rudder += 1;
    if (held.has('ShiftLeft') || held.has('ShiftRight') || held.has('PageUp') || held.has('Equal')) throttleDelta += 1;
    if (held.has('ControlLeft') || held.has('ControlRight') || held.has('PageDown') || held.has('Minus')) throttleDelta -= 1;
    if (mouseSteer) {
      roll = clamp(roll + mouseSteer.x, -1, 1);
      pitch = clamp(pitch + mouseSteer.y, -1, 1);
    }
    const brake = held.has('KeyB') || (held.has('Space'));
    const out = { pitch, roll, rudder, throttleDelta, brake };
    if (wheelThrottle !== 0) {
      out.throttleDelta += Math.sign(wheelThrottle) * 2.2;
      wheelThrottle *= 0.55;
      if (Math.abs(wheelThrottle) < 0.01) wheelThrottle = 0;
    }
    return out;
  }

  return {
    readControls,
    drainEvents: () => events.splice(0, events.length),
    pushEvent: (name) => events.push(name),
  };
}
