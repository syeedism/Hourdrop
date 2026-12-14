import { soundFX } from '../../../lib/sound';

/**
 * Pure Web Audio API Mystical Egyptian Sound & Background Music Synthesizer.
 * Uses the Egyptian Hijaz (Phrygian Dominant) harmonic scale: D, Eb, F#, G, A, Bb, C#, D.
 */

const HIJAZ_NOTES = [
  293.66, // D4  (0)
  311.13, // Eb4 (1)
  369.99, // F#4 (2)
  392.0,  // G4  (3)
  440.0,  // A4  (4)
  466.16, // Bb4 (5)
  554.37, // C#5 (6)
  587.33, // D5  (7)
  622.25, // Eb5 (8)
  739.99, // F#5 (9)
  880.0,  // A5  (10)
];

const OUD_PATTERN = [0, -1, 4, 2, 1, -1, 0, 4, 7, -1, 5, 4, 2, 1, 0, -1];

const NEY_MELODY: Record<number, { noteIdx: number; dur: number }> = {
  2: { noteIdx: 7, dur: 1.9 },
  10: { noteIdx: 8, dur: 1.5 },
  16: { noteIdx: 9, dur: 2.2 },
  24: { noteIdx: 7, dur: 1.4 },
  28: { noteIdx: 6, dur: 1.7 },
};

export class EgyptianSoundEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = !soundFX.muted;
  private musicEnabled = !soundFX.muted;
  private musicPlaying = false;
  private musicMasterGain: GainNode | null = null;
  private musicOscs: OscillatorNode[] = [];
  private musicTimer: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private stepIndex = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || soundFX.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlockAudio(): void {
    if (soundFX.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.sfxEnabled && this.musicEnabled && !this.musicPlaying) {
      this.startBackgroundMusic();
    }
  }

  public isEnabled(): boolean {
    return this.sfxEnabled && !soundFX.muted;
  }

  public setEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    if (!enabled || soundFX.muted) {
      this.stopBackgroundMusic();
    } else if (this.musicEnabled) {
      this.startBackgroundMusic();
    }
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled && !soundFX.muted;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (enabled && this.sfxEnabled && !soundFX.muted) {
      this.startBackgroundMusic();
    } else {
      this.stopBackgroundMusic();
    }
  }

  public dispose(): void {
    this.stopBackgroundMusic();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private duckMusic(durationSec = 1.6): void {
    if (!this.musicMasterGain || !this.ctx || !this.musicPlaying) return;
    const now = this.ctx.currentTime;
    try {
      this.musicMasterGain.gain.cancelScheduledValues(now);
      this.musicMasterGain.gain.setTargetAtTime(0.08, now, 0.08);
      this.musicMasterGain.gain.setTargetAtTime(0.22, now + durationSec, 0.45);
    } catch {
      // Ignore gain scheduling edge cases
    }
  }

  private startBackgroundMusic(): void {
    if (soundFX.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || this.musicPlaying) return;
    this.musicPlaying = true;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 2.0);
    master.connect(ctx.destination);
    this.musicMasterGain = master;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(240, ctx.currentTime);

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.16, ctx.currentTime);
    droneFilter.connect(droneGain);
    droneGain.connect(master);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
    lfoGain.gain.setValueAtTime(90, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);
    lfo.start();

    const droneFreqs = [73.42, 110.0, 146.83];
    const oscs = droneFreqs.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : idx === 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, ctx.currentTime);
      const g = ctx.createGain();
      g.gain.setValueAtTime(idx === 0 ? 0.38 : idx === 1 ? 0.34 : 0.22, ctx.currentTime);
      osc.connect(g);
      g.connect(droneFilter);
      osc.start();
      return osc;
    });

    this.musicOscs = [lfo, ...oscs];
    this.stepIndex = 0;

    const runStep = () => {
      if (!this.musicPlaying || !this.ctx || !this.musicMasterGain || soundFX.muted) {
        if (soundFX.muted && this.musicPlaying) this.stopBackgroundMusic();
        return;
      }
      if (this.ctx.state === 'suspended') return;
      const step = this.stepIndex % 32;
      const oudIdx = OUD_PATTERN[step % OUD_PATTERN.length];
      if (oudIdx >= 0) {
        this.scheduleOudPluck(HIJAZ_NOTES[oudIdx] * 0.5);
      }
      const ney = NEY_MELODY[step];
      if (ney) {
        this.scheduleNeyFlute(HIJAZ_NOTES[ney.noteIdx], ney.dur);
      }
      const barStep = step % 16;
      if (barStep === 0 || barStep === 8) {
        this.scheduleTempleDrum(true);
      } else if (barStep === 6 || barStep === 14) {
        this.scheduleTempleDrum(false);
      } else if (barStep % 2 === 1) {
        this.scheduleSandShaker();
      }
      this.stepIndex += 1;
    };

    runStep();
    this.musicTimer = window.setInterval(runStep, 390);
  }

  private scheduleOudPluck(freq: number): void {
    if (!this.ctx || !this.musicMasterGain) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.55);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    const harm = this.ctx.createOscillator();
    harm.type = 'sine';
    harm.frequency.setValueAtTime(freq * 2, now);
    const harmGain = this.ctx.createGain();
    harmGain.gain.setValueAtTime(0.06, now);

    osc.connect(filter);
    harm.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMasterGain);

    osc.start(now);
    harm.start(now);
    osc.stop(now + 0.68);
    harm.stop(now + 0.68);
  }

  private scheduleNeyFlute(freq: number, duration: number): void {
    if (!this.ctx || !this.musicMasterGain) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.1, now);
    filter.Q.setValueAtTime(1.8, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.35);
    gain.gain.setValueAtTime(0.095, now + duration * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.985, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.22);

    const vib = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(5.1, now);
    vibGain.gain.setValueAtTime(4.5, now);
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMasterGain);

    vib.start(now);
    osc.start(now);
    vib.stop(now + duration + 0.05);
    osc.stop(now + duration + 0.05);
  }

  private scheduleTempleDrum(accent: boolean): void {
    if (!this.ctx || !this.musicMasterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    if (accent) {
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.24);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    } else {
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(98, now + 0.09);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    }
    osc.connect(gain);
    gain.connect(this.musicMasterGain);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  private scheduleSandShaker(): void {
    if (!this.ctx || !this.musicMasterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(this.ctx);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(4200, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMasterGain);
    src.start(now);
    src.stop(now + 0.09);
  }

  public stopBackgroundMusic(): void {
    this.musicPlaying = false;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicMasterGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.musicMasterGain.gain.cancelScheduledValues(now);
        this.musicMasterGain.gain.setTargetAtTime(0.0001, now, 0.18);
      } catch {
        // Ignore teardown errors
      }
    }
    const oscs = this.musicOscs;
    this.musicOscs = [];
    this.musicMasterGain = null;
    setTimeout(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // Already stopped
        }
      });
    }, 360);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.12,
    delay = 0,
    detune = 0
  ): void {
    if (!this.sfxEnabled || soundFX.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (detune !== 0) {
      osc.detune.setValueAtTime(detune, start);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  public playButtonClick(): void {
    this.unlockAudio();
    this.playTone(520, 0.06, 'triangle', 0.07);
    this.playTone(780, 0.05, 'sine', 0.04, 0.015);
  }

  public playSpinStart(): void {
    this.unlockAudio();
    const chord = [HIJAZ_NOTES[0], HIJAZ_NOTES[2], HIJAZ_NOTES[4], HIJAZ_NOTES[7]];
    chord.forEach((freq, i) => {
      this.playTone(freq, 0.38, 'triangle', 0.08, i * 0.045);
      this.playTone(freq * 2, 0.25, 'sine', 0.035, i * 0.045 + 0.01);
    });
  }

  public playReelTick(): void {
    this.playTone(170, 0.03, 'triangle', 0.04);
  }

  public playReelStop(colIndex: number, hasSpecial = false): void {
    const base = 108 + colIndex * 14;
    this.playTone(base, 0.14, 'sine', 0.14);
    this.playTone(base * 2.1, 0.09, 'triangle', 0.06);
    if (hasSpecial) {
      const note = HIJAZ_NOTES[4 + colIndex * 2] || HIJAZ_NOTES[7];
      this.playTone(note, 0.55, 'sine', 0.11, 0.02);
      this.playTone(note * 1.5, 0.4, 'triangle', 0.05, 0.04);
    }
  }

  public playScarabChime(count: number): void {
    const idx = Math.min(HIJAZ_NOTES.length - 1, 3 + count * 2);
    const freq = HIJAZ_NOTES[idx];
    this.playTone(freq, 0.65, 'sine', 0.12);
    this.playTone(freq * 1.5, 0.5, 'sine', 0.06, 0.04, 6);
    this.playTone(freq * 2, 0.45, 'triangle', 0.04, 0.08, -6);
  }

  public playWin(isBigWin = false): void {
    if (isBigWin) this.duckMusic(1.5);
    const sequence = isBigWin
      ? [0, 2, 4, 6, 7, 9, 10, 7, 9, 10]
      : [0, 2, 4, 7, 9];
    sequence.forEach((noteIndex, i) => {
      const freq = HIJAZ_NOTES[noteIndex];
      const step = isBigWin ? 0.075 : 0.065;
      this.playTone(freq, isBigWin ? 0.55 : 0.36, 'triangle', isBigWin ? 0.11 : 0.09, i * step);
      this.playTone(freq * 2, 0.25, 'sine', 0.04, i * step + 0.015);
    });
  }

  public playCoinCascade(count = 6): void {
    for (let i = 0; i < count; i++) {
      const freq = 1480 + (i % 3) * 260 + Math.random() * 80;
      this.playTone(freq, 0.14, 'sine', 0.045, i * 0.055);
    }
  }

  public playExpandingJackpot(): void {
    if (!this.sfxEnabled || soundFX.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.duckMusic(2.1);
    const gongPartials = [98, 146.83, 211, 293.66, 415.3];
    gongPartials.forEach((freq, i) => {
      this.playTone(freq, 1.55 - i * 0.12, i === 0 ? 'sine' : 'triangle', 0.12 / (i * 0.5 + 1), 0);
    });
    [2, 4, 6, 7, 9, 10].forEach((n, i) => {
      this.playTone(HIJAZ_NOTES[n], 0.6, 'triangle', 0.09, 0.22 + i * 0.08);
    });
  }

  public playFreeSpinsTrigger(): void {
    this.duckMusic(1.7);
    const notes = [0, 1, 2, 4, 6, 7, 9, 10];
    notes.forEach((n, i) => {
      this.playTone(HIJAZ_NOTES[n], 0.65, 'triangle', 0.1, i * 0.075);
      this.playTone(HIJAZ_NOTES[n] * 2, 0.4, 'sine', 0.04, i * 0.075 + 0.02);
    });
  }

  public playJarOpen(isTrap: boolean): void {
    this.unlockAudio();
    if (isTrap) {
      this.playTone(220, 0.4, 'sawtooth', 0.07);
      this.playTone(155.56, 0.55, 'triangle', 0.09, 0.12);
      return;
    }
    this.playTone(HIJAZ_NOTES[4], 0.3, 'triangle', 0.09);
    this.playTone(HIJAZ_NOTES[7], 0.42, 'sine', 0.1, 0.07);
    this.playTone(HIJAZ_NOTES[9], 0.5, 'sine', 0.06, 0.14);
  }

  public playWheelTick(pitchOffset = 0): void {
    this.playTone(420 + pitchOffset, 0.04, 'triangle', 0.065);
  }
}
