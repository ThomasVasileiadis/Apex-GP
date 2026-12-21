export class RacingAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engOsc1: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engOsc3: OscillatorNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private engGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private curbOsc: OscillatorNode | null = null;
  private curbGain: GainNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.34;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic trio (GT3 flat-6 / V8 growl)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 480;
      engFilter.Q.value = 1.6;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = 72;
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = 144;
      const o3 = ctx.createOscillator();
      o3.type = 'sawtooth';
      o3.frequency.value = 108;

      const g1 = ctx.createGain();
      g1.gain.value = 0.45;
      const g2 = ctx.createGain();
      g2.gain.value = 0.35;
      const g3 = ctx.createGain();
      g3.gain.value = 0.2;

      o1.connect(g1).connect(engFilter);
      o2.connect(g2).connect(engFilter);
      o3.connect(g3).connect(engFilter);
      engFilter.connect(engGain).connect(master);

      o1.start();
      o2.start();
      o3.start();

      this.engOsc1 = o1;
      this.engOsc2 = o2;
      this.engOsc3 = o3;
      this.engFilter = engFilter;
      this.engGain = engGain;

      // Noise buffer for tire screech & gravel hiss
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1450;
      screechFilter.Q.value = 5.5;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      screechSrc.connect(screechFilter).connect(screechGain).connect(master);
      screechSrc.start();
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      // Gravel / grass noise
      const gravelSrc = ctx.createBufferSource();
      gravelSrc.buffer = noiseBuf;
      gravelSrc.loop = true;
      const gravelFilter = ctx.createBiquadFilter();
      gravelFilter.type = 'bandpass';
      gravelFilter.frequency.value = 620;
      gravelFilter.Q.value = 0.9;
      const gravelGain = ctx.createGain();
      gravelGain.gain.value = 0;
      gravelSrc.connect(gravelFilter).connect(gravelGain).connect(master);
      gravelSrc.start();
      this.gravelFilter = gravelFilter;
      this.gravelGain = gravelGain;

      // Curb rumble oscillator
      const curbOsc = ctx.createOscillator();
      curbOsc.type = 'square';
      curbOsc.frequency.value = 34;
      const curbFilter = ctx.createBiquadFilter();
      curbFilter.type = 'lowpass';
      curbFilter.frequency.value = 110;
      const curbGain = ctx.createGain();
      curbGain.gain.value = 0;
      curbOsc.connect(curbFilter).connect(curbGain).connect(master);
      curbOsc.start();
      this.curbOsc = curbOsc;
      this.curbGain = curbGain;

      this.unlocked = true;
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  update(params: {
    active: boolean;
    rpm: number;
    maxRpm: number;
    throttle: number;
    speed: number;
    slip: number;
    surface: 'asphalt' | 'curb' | 'gravel';
  }): void {
    if (!this.ctx || !this.engOsc1 || !this.engGain || !this.engFilter) return;
    const now = this.ctx.currentTime;

    if (!params.active || this.muted) {
      this.engGain.gain.setTargetAtTime(0, now, 0.06);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.05);
      this.curbGain?.gain.setTargetAtTime(0, now, 0.05);
      this.gravelGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const rpmNorm = Math.max(0.1, Math.min(1, params.rpm / params.maxRpm));
    const baseFreq = 52 + rpmNorm * 228;
    this.engOsc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.engOsc2?.frequency.setTargetAtTime(baseFreq * 2.005, now, 0.03);
    this.engOsc3?.frequency.setTargetAtTime(baseFreq * 1.498, now, 0.03);
    this.engFilter.frequency.setTargetAtTime(280 + rpmNorm * 1400 + params.throttle * 600, now, 0.04);
    this.engGain.gain.setTargetAtTime(0.12 + params.throttle * 0.14 + rpmNorm * 0.06, now, 0.04);

    // Tire screech scaled to slip and speed
    const screechTarget =
      params.speed > 6 && params.slip > 0.28 && params.surface !== 'gravel'
        ? Math.min(0.18, (params.slip - 0.28) * 0.28)
        : 0;
    this.screechGain?.gain.setTargetAtTime(screechTarget, now, 0.04);
    this.screechFilter?.frequency.setTargetAtTime(1250 + params.slip * 520, now, 0.05);

    // Curb rumble
    const curbTarget = params.surface === 'curb' && params.speed > 5 ? Math.min(0.18, params.speed * 0.004) : 0;
    this.curbGain?.gain.setTargetAtTime(curbTarget, now, 0.03);
    this.curbOsc?.frequency.setTargetAtTime(24 + Math.min(28, params.speed * 0.6), now, 0.04);

    // Gravel hiss
    const gravelTarget =
      params.surface === 'gravel' && params.speed > 3 ? Math.min(0.22, params.speed * 0.0075) : 0;
    this.gravelGain?.gain.setTargetAtTime(gravelTarget, now, 0.04);
    this.gravelFilter?.frequency.setTargetAtTime(420 + Math.min(900, params.speed * 18), now, 0.05);
  }

  playImpact(strength = 1): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    const vol = Math.min(0.45, 0.12 + strength * 0.04);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playCountdownBeep(go: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 440, now);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.42 : 0.18));
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (go ? 0.44 : 0.2));
  }

  playLapChime(finalFinish = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = finalFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // Ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
