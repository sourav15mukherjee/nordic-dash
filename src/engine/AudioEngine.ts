/**
 * Procedural Web Audio Engine:
 * - Convolver-reverbed Nordic ambient winter pads + sparse felt-piano
 * - Continuous wind roar modulated by downhill speed & Cliff-Skimming
 * - Crisp snow-drift carving hiss, bell harmonics, rope-rescue & beacon fanfare
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private muted = false;
  private padTimer: number | null = null;
  private pianoTimer: number | null = null;
  private chordIdx = 0;

  private readonly chords = [
    [48, 55, 59, 62, 64],
    [45, 52, 55, 59, 60],
    [41, 48, 52, 55, 57],
    [43, 50, 55, 57, 59]
  ];
  private readonly notes = [72, 74, 76, 79, 81, 84, 86];

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.72;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4600;
    this.master.connect(lp);
    lp.connect(this.ctx.destination);

    // Algorithmic Snowy Valley Reverb
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 2.8);
    const ir = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = ir;
    const revG = this.ctx.createGain();
    revG.gain.value = 0.56;
    this.reverb.connect(revG);
    revG.connect(this.master);

    // Continuous pink-ish Arctic wind loop
    const wBuf = this.ctx.createBuffer(1, sr * 3, sr);
    const wd = wBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < wd.length; i++) {
      last = (last + 0.024 * (Math.random() * 2 - 1)) / 1.024;
      wd[i] = last * 3.0;
    }
    const wSrc = this.ctx.createBufferSource();
    wSrc.buffer = wBuf;
    wSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 280;
    this.windFilter.Q.value = 1.1;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.03;
    wSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wSrc.start();

    // Continuous snow-drift carve hiss
    const dBuf = this.ctx.createBuffer(1, sr * 2, sr);
    const dd = dBuf.getChannelData(0);
    for (let i = 0; i < dd.length; i++) dd[i] = Math.random() * 2 - 1;
    const dSrc = this.ctx.createBufferSource();
    dSrc.buffer = dBuf;
    dSrc.loop = true;
    const dFilt = this.ctx.createBiquadFilter();
    dFilt.type = 'bandpass';
    dFilt.frequency.value = 1650;
    dFilt.Q.value = 0.9;
    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0.0;
    dSrc.connect(dFilt);
    dFilt.connect(this.driftGain);
    this.driftGain.connect(this.master);
    dSrc.start();
  }

  updateContinuous(speedNorm: number, drifting: boolean, cliffSkim: boolean, falling: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter || !this.driftGain) return;
    const now = this.ctx.currentTime;
    const targetWind = this.muted ? 0 : Math.min(0.28, 0.025 + speedNorm * 0.14 + (cliffSkim ? 0.08 : 0) + (falling ? 0.14 : 0));
    const targetFreq = 220 + speedNorm * 580 + (cliffSkim ? 240 : 0) + (falling ? 400 : 0);
    this.windGain.gain.setTargetAtTime(targetWind, now, 0.1);
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
    this.driftGain.gain.setTargetAtTime(drifting && !this.muted ? 0.095 : 0.0, now, 0.06);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.08);
    }
    return this.muted;
  }

  private freq(m: number): number { return 440 * Math.pow(2, (m - 69) / 12); }

  playFelt(midi: number, vol = 0.05, dur = 1.9): void {
    if (this.muted || !this.ctx || !this.master || !this.reverb) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = this.freq(midi);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    osc.connect(g);
    g.connect(this.reverb);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  playBell(combo = 0): void {
    const scale = [72, 74, 76, 79, 81, 84, 86, 88];
    const m = scale[combo % scale.length];
    this.playFelt(m, 0.06, 0.85);
    this.playFelt(m + 12, 0.024, 0.5);
  }

  playJump(): void { this.playFelt(64, 0.045, 0.25); }
  playBoost(): void { [67, 72, 76, 79].forEach((n, i) => setTimeout(() => this.playFelt(n, 0.05, 0.65), i * 45)); }
  playCleanLand(): void { [72, 79, 84].forEach((n, i) => setTimeout(() => this.playFelt(n, 0.05, 0.55), i * 35)); }
  playRescue(): void { [60, 65, 69].forEach((n, i) => setTimeout(() => this.playFelt(n, 0.055, 0.7), i * 70)); }
  playFanfare(): void { [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => setTimeout(() => this.playFelt(n, 0.075, 1.8), i * 95)); }

  startAmbient(isPlaying: () => boolean): void {
    this.stopAmbient();
    const padTick = () => {
      if (isPlaying() && !this.muted && this.ctx && this.master && this.reverb) {
        const chord = this.chords[this.chordIdx++ % this.chords.length];
        const t = this.ctx.currentTime;
        chord.forEach((m, idx) => {
          const osc = this.ctx!.createOscillator();
          const g = this.ctx!.createGain();
          osc.type = 'sine';
          osc.frequency.value = this.freq(m);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(idx === 0 ? 0.036 : 0.02, t + 1.6);
          g.gain.exponentialRampToValueAtTime(0.0004, t + 5.2);
          osc.connect(g);
          g.connect(this.reverb!);
          g.connect(this.master!);
          osc.start(t);
          osc.stop(t + 5.4);
        });
      }
      this.padTimer = window.setTimeout(padTick, 4600);
    };
    const pianoTick = () => {
      if (isPlaying() && Math.random() < 0.7) {
        this.playFelt(this.notes[Math.floor(Math.random() * this.notes.length)], 0.038, 2.1);
      }
      this.pianoTimer = window.setTimeout(pianoTick, 1550 + Math.random() * 1200);
    };
    padTick();
    pianoTick();
  }

  stopAmbient(): void {
    if (this.padTimer !== null) clearTimeout(this.padTimer);
    if (this.pianoTimer !== null) clearTimeout(this.pianoTimer);
    this.padTimer = this.pianoTimer = null;
  }
}
