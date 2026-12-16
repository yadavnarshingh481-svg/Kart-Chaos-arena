// Procedural Web Audio API sound synthesizer (zero external audio file dependencies)

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.ensureEngineHum();
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(muted ? 0 : 0.02, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureEngineHum() {
    if (!this.ctx || this.engineOsc) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    filter.type = 'lowpass';
    filter.frequency.value = 210;
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    this.engineOsc = osc;
    this.engineGain = gain;
  }

  public updateEngineHum(speedRatio: number, active: boolean) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active || this.ctx.state !== 'running') {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const targetFreq = 52 + Math.min(1.2, Math.abs(speedRatio)) * 88;
    const targetVol = 0.015 + Math.min(1, Math.abs(speedRatio)) * 0.025;
    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.08);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.14,
    delay = 0
  ) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoiseBurst(duration: number, filterFreq: number, volume = 0.2, filterType: BiquadFilterType = 'lowpass') {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
  }

  public playPickup() {
    this.playTone(523.25, 659.25, 0.09, 'triangle', 0.14, 0);
    this.playTone(659.25, 783.99, 0.09, 'triangle', 0.14, 0.07);
    this.playTone(783.99, 1046.5, 0.14, 'triangle', 0.16, 0.14);
  }

  public playIceFire() {
    this.playTone(900, 340, 0.22, 'sine', 0.15);
    this.playTone(1400, 620, 0.18, 'triangle', 0.09);
  }

  public playIceFreeze() {
    this.playTone(1200, 1850, 0.18, 'sine', 0.14);
    this.playTone(1650, 2200, 0.22, 'triangle', 0.1, 0.05);
  }

  public playIceShatter() {
    this.playNoiseBurst(0.28, 3200, 0.28, 'highpass');
    this.playTone(1800, 420, 0.18, 'square', 0.12);
    this.playTone(1300, 220, 0.24, 'sawtooth', 0.12, 0.04);
  }

  public playIceMelt() {
    this.playTone(600, 280, 0.25, 'sine', 0.08);
  }

  public playRapidShot() {
    this.playTone(640, 180, 0.09, 'sawtooth', 0.13);
    this.playNoiseBurst(0.06, 1800, 0.12, 'bandpass');
  }

  public playRapidHit() {
    this.playTone(280, 110, 0.1, 'square', 0.12);
  }

  public playMineDrop() {
    this.playTone(320, 220, 0.12, 'triangle', 0.14);
    this.playTone(880, 880, 0.06, 'sine', 0.09, 0.08);
  }

  public playExplosion() {
    this.playNoiseBurst(0.45, 520, 0.34, 'lowpass');
    this.playTone(140, 38, 0.4, 'sawtooth', 0.22);
  }

  public playMissileLaunch() {
    this.playNoiseBurst(0.32, 1400, 0.24, 'bandpass');
    this.playTone(180, 560, 0.24, 'sawtooth', 0.16);
  }

  public playSawActivate() {
    this.playTone(420, 980, 0.18, 'sawtooth', 0.13);
    this.playTone(640, 1280, 0.22, 'triangle', 0.11, 0.06);
  }

  public playSawSlice() {
    this.playNoiseBurst(0.18, 2800, 0.26, 'highpass');
    this.playTone(1100, 260, 0.16, 'sawtooth', 0.16);
  }

  public playNukeLaunch() {
    this.playNoiseBurst(0.45, 950, 0.28, 'bandpass');
    this.playTone(110, 420, 0.45, 'sawtooth', 0.2);
    // Warning siren pulse
    this.playTone(740, 520, 0.28, 'triangle', 0.14, 0.25);
    this.playTone(740, 520, 0.28, 'triangle', 0.14, 0.75);
    this.playTone(740, 520, 0.28, 'triangle', 0.14, 1.35);
  }

  public playNukeImpact() {
    this.playNoiseBurst(1.15, 360, 0.48, 'lowpass');
    this.playTone(95, 24, 1.0, 'sawtooth', 0.34);
    this.playTone(62, 20, 1.1, 'sine', 0.3);
  }

  public playSkeletonBurn() {
    this.playNoiseBurst(0.55, 900, 0.34, 'lowpass');
    this.playTone(220, 52, 0.45, 'sawtooth', 0.22);
    // Spooky chuckle descend
    this.playTone(580, 420, 0.09, 'square', 0.09, 0.12);
    this.playTone(500, 350, 0.09, 'square', 0.09, 0.22);
    this.playTone(430, 260, 0.14, 'square', 0.09, 0.32);
  }

  public playCollision(intensity: number) {
    const vol = Math.min(0.18, Math.max(0.03, intensity * 0.14));
    this.playTone(150, 65, 0.08, 'triangle', vol);
  }

  public playRespawn() {
    this.playTone(330, 660, 0.16, 'sine', 0.12);
  }

  public playCountdown(isGo: boolean) {
    if (isGo) {
      this.playTone(784, 1046.5, 0.28, 'triangle', 0.18);
    } else {
      this.playTone(440, 440, 0.14, 'triangle', 0.14);
    }
  }

  public playMatchEnd() {
    this.playTone(523.25, 523.25, 0.14, 'triangle', 0.15, 0);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.15, 0.13);
    this.playTone(783.99, 783.99, 0.14, 'triangle', 0.15, 0.26);
    this.playTone(1046.5, 1046.5, 0.4, 'triangle', 0.18, 0.39);
  }

  public dispose() {
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
      } catch {
        // ignore
      }
      this.engineOsc = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const soundEngine = new SoundEngine();
