// All sound is synthesised with WebAudio: an engine note that follows the
// throttle, a two-note chime for a ring, a soft thud for arrivals. Nothing
// is downloaded, and nothing starts until the player clicks or presses a key.

export class SoundDeck {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.propOsc = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    this.ctx = new AudioCtor();

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    filter.connect(this.engineGain).connect(this.ctx.destination);
    this.engineFilter = filter;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    this.engineOsc.connect(filter);
    this.engineOsc.start();

    this.propOsc = this.ctx.createOscillator();
    this.propOsc.type = 'square';
    this.propOsc.frequency.value = 27;
    const propGain = this.ctx.createGain();
    propGain.gain.value = 0.35;
    this.propOsc.connect(propGain).connect(filter);
    this.propOsc.start();
  }

  updateEngine(throttle, speed, flying) {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    const rpm = 48 + throttle * 86 + speed * 0.22;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.propOsc.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + throttle * 620, t, 0.1);
    const level = this.muted || !flying ? 0 : 0.028 + throttle * 0.05;
    this.engineGain.gain.setTargetAtTime(level, t, 0.12);
  }

  tone(freq, delay, length, type = 'sine', level = 0.16) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + length + 0.05);
  }

  thud(strength = 0.5) {
    if (!this.ctx || this.muted) return;
    const length = Math.floor(this.ctx.sampleRate * 0.28);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.2);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    const gain = this.ctx.createGain();
    gain.gain.value = strength;
    source.connect(filter).connect(gain).connect(this.ctx.destination);
    source.start();
  }

  play(event) {
    if (!this.ctx || this.muted) return;
    if (event === 'ring') { this.tone(880, 0, 0.34); this.tone(1318, 0.09, 0.42); }
    else if (event === 'miss') this.tone(220, 0, 0.3, 'triangle', 0.12);
    else if (event === 'stall') { this.tone(1175, 0, 0.16, 'square', 0.05); this.tone(1175, 0.2, 0.16, 'square', 0.05); }
    else if (event === 'touchdown' || event === 'landed') this.thud(0.32);
    else if (event === 'crash') { this.thud(0.8); this.tone(82, 0, 0.7, 'triangle', 0.22); }
    else if (event === 'takeoff') { this.tone(523, 0, 0.25); this.tone(784, 0.1, 0.35); }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.engineGain) this.engineGain.gain.value = 0;
    return this.muted;
  }
}
