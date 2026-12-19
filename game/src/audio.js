// Synthesised sound: a puttering engine whose pitch follows RPM, wind that rises with
// airspeed, and little chimes for rings, drops and landings. No audio files needed.
export function createAudio() {
  let ctx = null, engineOsc = null, engineGain = null, windGain = null, muted = false;

  function ensureStarted() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // Engine: two detuned saws through a low-pass, amplitude putter from an LFO.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    const engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 620;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    const putter = ctx.createOscillator();
    putter.frequency.value = 23;
    const putterGain = ctx.createGain(); putterGain.gain.value = 0.35;
    putter.connect(putterGain); putterGain.connect(engineGain.gain);
    engineOsc.connect(filter); engineOsc2.connect(filter);
    filter.connect(engineGain); engineGain.connect(ctx.destination);
    engineOsc.start(); engineOsc2.start(); putter.start();
    engineOsc2.detune.value = 1210;
    // Wind: filtered noise.
    const noiseLen = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 480; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(ctx.destination);
    noise.start();
  }

  function update(rpm, speed) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    engineOsc.frequency.setTargetAtTime(46 + rpm * 88, t, 0.08);
    engineGain.gain.setTargetAtTime(0.015 + rpm * 0.075, t, 0.1);
    windGain.gain.setTargetAtTime(Math.min(0.11, speed * 0.0011), t, 0.15);
  }

  function tone(freq, start, dur, gain = 0.12, type = 'sine') {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const t0 = ctx.currentTime + start;
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  return {
    ensureStarted,
    update,
    ringChime: (centre) => { tone(centre ? 1318 : 1046, 0, 0.5); tone(centre ? 1975 : 1568, 0.09, 0.55); },
    dropWhistle: () => { tone(880, 0, 0.4, 0.05, 'triangle'); },
    thud: () => tone(72, 0, 0.35, 0.22, 'sine'),
    crash: () => { tone(54, 0, 0.9, 0.3, 'sawtooth'); tone(38, 0.05, 1.1, 0.26, 'square'); },
    success: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.13, 0.6, 0.11, 'triangle')),
    warning: () => tone(1174, 0, 0.16, 0.06, 'square'),
    toggleMute: () => {
      muted = !muted;
      if (ctx && muted) { engineGain.gain.value = 0; windGain.gain.value = 0; }
      return muted;
    },
    isMuted: () => muted,
  };
}
