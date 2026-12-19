// The lit instrument panel drawn over the 3D view: compass tape, altitude and speed
// tapes, attitude ball, RPM and fuel gauges, a fjord minimap and the objective marker.
// Everything is big and high-contrast so it reads at a glance, even shrunk down.
import { clamp, DEG } from './glmath.js';
import { speedKnots, altitudeFeet, headingDegrees } from './plane.js';
import { VILLAGES, CABIN, RUNWAY, channelCentreX } from './world.js';

const INK = '#eef4ff', AMBER = '#fbbf24', CYAN = '#7dd3fc', GREEN = '#6ee7b7', RED = '#f87171';
const PANEL = 'rgba(7, 18, 34, 0.72)';

function panelBox(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size, colour = INK, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

export function drawCompassTape(ctx, w, headingDeg) {
  const tapeW = Math.min(520, w * 0.52), x0 = w / 2 - tapeW / 2, y = 16;
  panelBox(ctx, x0, y, tapeW, 40, 9);
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW', 360: 'N' };
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y, tapeW, 40, 9); ctx.clip();
  const firstDeg = Math.floor((headingDeg - 75) / 5) * 5;
  for (let raw = firstDeg; raw <= headingDeg + 75; raw += 5) {
    const deg = ((raw % 360) + 360) % 360;
    const x = w / 2 + (raw - headingDeg) * (tapeW / 150);
    const major = deg % 45 === 0, mid = deg % 15 === 0;
    ctx.strokeStyle = major ? AMBER : 'rgba(238,244,255,0.65)';
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, y + 26); ctx.lineTo(x, y + (major ? 12 : mid ? 17 : 21)); ctx.stroke();
    if (major) label(ctx, names[deg], x, y + 10, 14, AMBER);
    else if (deg % 30 === 0) label(ctx, String(deg / 10), x, y + 10, 11, 'rgba(238,244,255,0.8)', 'center', 500);
  }
  ctx.restore();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, y + 40); ctx.lineTo(w / 2 + 8, y + 40); ctx.lineTo(w / 2, y + 49);
  ctx.closePath(); ctx.fill();
  label(ctx, `${String(headingDeg).padStart(3, '0')}°`, w / 2, y + 62, 17, INK);
}

function drawTape(ctx, x, y, h, value, step, title, unit, colour) {
  panelBox(ctx, x, y, 86, h, 9);
  label(ctx, title, x + 43, y + 17, 12, CYAN);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y + 26, 86, h - 26, 9); ctx.clip();
  const pxPerUnit = (h - 60) / (step * 4);
  const first = Math.floor((value - step * 2.2) / step) * step;
  for (let v = first; v < value + step * 2.4; v += step) {
    const yy = y + h / 2 + 12 - (v - value) * pxPerUnit;
    if (v < 0 || yy > y + h - 30 || yy < y + 34) continue;
    ctx.strokeStyle = 'rgba(238,244,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x + 8, yy); ctx.lineTo(x + 22, yy); ctx.stroke();
    label(ctx, String(Math.round(v)), x + 52, yy, 13, 'rgba(238,244,255,0.85)', 'center', 500);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(245, 158, 11, 0.92)';
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 3, 74, 30, 6); ctx.fill();
  label(ctx, `${Math.round(value)}`, x + 43, y + h / 2 + 12, 19, '#1c1005');
  label(ctx, unit, x + 43, y + h - 14, 11, colour, 'center', 600);
}

export function drawAttitudeBall(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const pitchPx = clamp(pitch / DEG, -40, 40) * (r / 34);
  ctx.fillStyle = '#2b6cb0';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7c4a21';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#fff';
  ctx.fillRect(-r * 1.6, pitchPx - 1.4, r * 3.2, 2.8);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  for (const deg of [-20, -10, 10, 20]) {
    const yy = pitchPx - deg * (r / 34);
    const half = deg % 20 === 0 ? r * 0.42 : r * 0.26;
    ctx.beginPath(); ctx.moveTo(-half, yy); ctx.lineTo(half, yy); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(125,211,252,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + r * 0.16);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + r * 0.16);
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
}

function drawArcGauge(ctx, cx, cy, r, fraction, title, valueText, colour, dangerBelow = -1) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7,18,34,0.85)'; ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,0.7)'; ctx.lineWidth = 2.2; ctx.stroke();
  const start = Math.PI * 0.78, sweep = Math.PI * 1.44;
  ctx.lineWidth = r * 0.17; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(148,163,184,0.35)';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, start, start + sweep); ctx.stroke();
  const frac = clamp(fraction, 0, 1);
  ctx.strokeStyle = frac < dangerBelow ? RED : colour;
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, start, start + sweep * Math.max(frac, 0.012)); ctx.stroke();
  const a = start + sweep * frac;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42);
  ctx.lineTo(cx + Math.cos(a) * r * 0.80, cy + Math.sin(a) * r * 0.80);
  ctx.stroke();
  label(ctx, valueText, cx, cy + r * 0.34, Math.round(r * 0.42), INK);
  label(ctx, title, cx, cy + r + 13, 11, CYAN);
}

export function drawMinimap(ctx, x, y, size, flight, objective) {
  panelBox(ctx, x, y, size, size + 24, 10);
  label(ctx, 'FJORD CHART', x + size / 2, y + 14, 11.5, CYAN);
  const mapY = y + 24, scale = size / 6400;
  const toMap = (wx, wz) => [x + (wx + 3200) * scale, mapY + (wz + 3200) * scale];
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, mapY + 3, size - 6, size - 6, 7); ctx.clip();
  ctx.fillStyle = '#dbe7f5'; ctx.fillRect(x, mapY, size, size);
  // The fjord channel.
  ctx.strokeStyle = '#1d6f8e'; ctx.lineCap = 'round';
  ctx.lineWidth = size * 0.085;
  ctx.beginPath();
  for (let z = -3200; z <= 3200; z += 160) {
    const [mx, my] = toMap(channelCentreX(z), z);
    if (z === -3200) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.stroke();
  ctx.fillStyle = '#94a8c4';
  for (const [mx, my] of [[-0.32, -0.2], [0.3, -0.42], [-0.36, 0.28], [0.34, 0.34]]) {
    ctx.beginPath();
    ctx.ellipse(x + size * (0.5 + mx), mapY + size * (0.5 + my), size * 0.17, size * 0.24, mx, 0, Math.PI * 2);
    ctx.fill();
  }
  // Home strip.
  const [rx, ry] = toMap(RUNWAY.x, RUNWAY.z);
  ctx.fillStyle = '#334155'; ctx.fillRect(rx - 3, ry - 11, 6, 22);
  label(ctx, 'HOME', rx + 26, ry, 9.5, '#1e293b');
  for (const v of VILLAGES) {
    const [vx, vy] = toMap(v.x, v.z);
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.arc(vx, vy, 4.2, 0, Math.PI * 2); ctx.fill();
  }
  const [cbx, cby] = toMap(CABIN.x, CABIN.z);
  ctx.fillStyle = '#dc2626';
  ctx.beginPath(); ctx.arc(cbx, cby, 4.2, 0, Math.PI * 2); ctx.fill();
  if (objective) {
    const [ox, oy] = toMap(objective.x, objective.z);
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(ox, oy, 9 + Math.sin(performance.now() / 260) * 2.4, 0, Math.PI * 2); ctx.stroke();
  }
  // The plane, as a heading arrow.
  const [px, py] = toMap(flight.pos[0], flight.pos[2]);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(flight.heading);
  ctx.fillStyle = '#ea580c';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6.5, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'N ↑', x + size - 24, y + 14, 11, AMBER);
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// view: {flight, run, objective, objectiveScreen, cameraMode, wind, warning, paused}
export function drawHud(ctx, w, h, view) {
  const { flight, run, objective } = view;
  ctx.clearRect(0, 0, w, h);
  drawCompassTape(ctx, w, headingDegrees(flight));
  const tapeH = Math.min(300, h * 0.44), tapeY = h / 2 - tapeH / 2;
  drawTape(ctx, 16, tapeY, tapeH, altitudeFeet(flight), 200, 'ALTITUDE', 'FEET', CYAN);
  drawTape(ctx, w - 102, tapeY, tapeH, speedKnots(flight), 20, 'AIRSPEED', 'KNOTS', GREEN);

  // Mission block, top-left.
  panelBox(ctx, 16, 16, 278, 92, 10);
  label(ctx, run.def.title.toUpperCase(), 30, 38, 14, '#fff7e0', 'left');
  label(ctx, objective ? objective.label : 'Sortie complete', 30, 62, 14, CYAN, 'left', 600);
  const dist = objective
    ? Math.hypot(flight.pos[0] - objective.x, flight.pos[2] - objective.z) : 0;
  label(ctx, objective ? `${Math.round(dist)} m` : '', 30, 86, 14, AMBER, 'left');
  label(ctx, `SCORE ${run.score}`, 280, 38, 15, AMBER, 'right');
  label(ctx, formatTime(run.elapsed), 280, 62, 14, INK, 'right', 600);
  if (run.def.crates) label(ctx, `CRATES ${run.cratesLeft}`, 280, 86, 13, GREEN, 'right', 600);

  // Wind and camera, top-right.
  panelBox(ctx, w - 196, 16, 180, 62, 10);
  const windKt = Math.round(Math.hypot(view.wind[0], view.wind[1]) * 1.944);
  const windFrom = Math.round(((Math.atan2(-view.wind[0], view.wind[1]) / DEG) + 360) % 360);
  label(ctx, `WIND ${String(windFrom).padStart(3, '0')}° / ${windKt} kt`, w - 106, 38, 13.5, INK);
  label(ctx, view.cameraMode === 'cockpit' ? 'COCKPIT CAM  [C]' : 'CHASE CAM  [C]', w - 106, 60, 12, CYAN, 'center', 600);

  // Bottom instrument cluster.
  const baseY = h - 96;
  panelBox(ctx, 16, baseY - 74, 330, 158, 12);
  drawAttitudeBall(ctx, 92, baseY, 56, flight.pitch, flight.roll);
  drawArcGauge(ctx, 208, baseY - 6, 40, flight.rpm, 'THROTTLE',
    `${Math.round(flight.throttle * 100)}%`, GREEN);
  drawArcGauge(ctx, 298, baseY - 6, 40, flight.fuel / 100, 'FUEL',
    `${Math.round(flight.fuel)}`, AMBER, 0.18);
  label(ctx, `V/S ${flight.verticalSpeed >= 0 ? '+' : ''}${Math.round(flight.verticalSpeed * 197)} fpm`,
    208, baseY + 62, 12.5, flight.verticalSpeed < -4 ? RED : INK);
  label(ctx, flight.flaps ? 'FLAPS DOWN' : 'FLAPS UP', 92, baseY + 62, 12,
    flight.flaps ? GREEN : 'rgba(238,244,255,0.6)');
  label(ctx, `HULL ${Math.max(0, Math.round(flight.hull))}%`, 298, baseY + 62, 12.5,
    flight.hull < 45 ? RED : INK);

  const mapSize = Math.min(196, h * 0.30);
  drawMinimap(ctx, w - mapSize - 16, h - mapSize - 40, mapSize, flight, objective);

  // Objective marker in the world.
  if (view.objectiveScreen && objective) {
    const { x, y, behind } = view.objectiveScreen;
    const mx = clamp(x, 70, w - 70), my = clamp(y, 120, h - 190);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = AMBER; ctx.lineWidth = 3;
    ctx.strokeRect(-13, -13, 26, 26);
    ctx.restore();
    label(ctx, `${Math.round(dist)} m`, mx, my + 32, 14, AMBER);
    if (behind) label(ctx, 'BEHIND YOU', mx, my + 52, 12, RED);
  }

  // Centre flight-path marker.
  ctx.strokeStyle = 'rgba(110, 231, 183, 0.9)';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 - 30, h / 2); ctx.lineTo(w / 2 - 17, h / 2);
  ctx.moveTo(w / 2 + 17, h / 2); ctx.lineTo(w / 2 + 30, h / 2);
  ctx.stroke();

  if (view.warning) {
    const flash = Math.floor(performance.now() / 380) % 2 === 0;
    if (flash) {
      panelBox(ctx, w / 2 - 130, h * 0.30, 260, 46, 9);
      label(ctx, view.warning, w / 2, h * 0.30 + 23, 21, RED);
    }
  }
  if (view.paused) {
    ctx.fillStyle = 'rgba(4, 10, 20, 0.45)';
    ctx.fillRect(0, 0, w, h);
    label(ctx, 'PAUSED', w / 2, h / 2 - 18, 44, '#fff7e0');
    label(ctx, 'Press P to keep flying', w / 2, h / 2 + 24, 17, CYAN, 'center', 500);
  }
}
