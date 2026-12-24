import { ACTS, getPenActivity, SILENCE_END, SILENCE_START } from '../sketch/timeline';

// Pure Web Audio API 3/4 Jazz Waltz + Sketchbook Foley Engine
// Zero external audio files — 100% live synthesis synced to the film clock.

const BPM = 132;
const BEAT_SEC = 60 / BPM; // 0.4545s
const BAR_SEC = BEAT_SEC * 3; // 1.3636s

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface ChordDef {
  bass: number[]; // 3 walking bass MIDI notes per bar
  voicing: number[]; // piano chord MIDI notes
  melody: Array<{ beat: number; note: number; len: number }>;
}

// Original jazz waltz progressions tailored to each time of day
const MORNING_CHORDS: ChordDef[] = [
  { bass: [41, 45, 48], voicing: [57, 60, 64, 67], melody: [{ beat: 0, note: 72, len: 1.8 }, { beat: 2.0, note: 74, len: 0.9 }] },
  { bass: [50, 48, 45], voicing: [53, 57, 60, 64], melody: [{ beat: 0, note: 76, len: 2.2 }] },
  { bass: [43, 47, 50], voicing: [53, 58, 62, 65], melody: [{ beat: 0.5, note: 74, len: 1.2 }, { beat: 2.0, note: 72, len: 0.8 }] },
  { bass: [48, 46, 45], voicing: [52, 58, 62, 67], melody: [{ beat: 0, note: 69, len: 2.0 }] },
];

const NOON_CHORDS: ChordDef[] = [
  { bass: [41, 43, 45], voicing: [57, 60, 64, 67], melody: [{ beat: 0, note: 72, len: 1.2 }, { beat: 1.65, note: 76, len: 0.9 }, { beat: 2.5, note: 74, len: 0.5 }] },
  { bass: [40, 43, 47], voicing: [55, 59, 62, 67], melody: [{ beat: 0, note: 71, len: 1.5 }, { beat: 2.0, note: 74, len: 0.8 }] },
  { bass: [45, 43, 40], voicing: [55, 60, 64, 67], melody: [{ beat: 0, note: 72, len: 1.8 }, { beat: 2.2, note: 69, len: 0.7 }] },
  { bass: [50, 48, 46], voicing: [53, 57, 60, 64], melody: [{ beat: 0, note: 69, len: 1.0 }, { beat: 1.5, note: 72, len: 1.2 }] },
  { bass: [43, 45, 47], voicing: [53, 58, 62, 65], melody: [{ beat: 0, note: 74, len: 1.5 }, { beat: 2.0, note: 77, len: 0.9 }] },
  { bass: [48, 46, 43], voicing: [52, 58, 62, 64], melody: [{ beat: 0, note: 76, len: 1.6 }, { beat: 2.0, note: 72, len: 0.8 }] },
  { bass: [41, 44, 48], voicing: [57, 60, 64, 69], melody: [{ beat: 0, note: 74, len: 2.1 }] },
  { bass: [48, 47, 45], voicing: [52, 58, 62, 69], melody: [{ beat: 0, note: 72, len: 1.4 }, { beat: 2.0, note: 71, len: 0.8 }] },
];

const GOLDEN_CHORDS: ChordDef[] = [
  { bass: [46, 48, 50], voicing: [53, 57, 60, 65], melody: [{ beat: 0, note: 74, len: 2.1 }, { beat: 2.2, note: 72, len: 0.7 }] },
  { bass: [45, 43, 41], voicing: [52, 55, 60, 64], melody: [{ beat: 0, note: 76, len: 1.8 }] },
  { bass: [50, 48, 45], voicing: [53, 57, 60, 64], melody: [{ beat: 0, note: 72, len: 1.2 }, { beat: 1.6, note: 69, len: 1.2 }] },
  { bass: [43, 46, 50], voicing: [53, 58, 62, 67], melody: [{ beat: 0, note: 70, len: 2.0 }] },
  { bass: [48, 46, 44], voicing: [52, 58, 61, 64], melody: [{ beat: 0, note: 69, len: 1.6 }, { beat: 2.0, note: 72, len: 0.9 }] },
  { bass: [41, 45, 48], voicing: [57, 60, 64, 67], melody: [{ beat: 0, note: 74, len: 2.4 }] },
];

const NIGHT_CHORDS: ChordDef[] = [
  { bass: [38, 41, 45], voicing: [53, 57, 60, 64], melody: [{ beat: 0, note: 69, len: 2.4 }] },
  { bass: [46, 45, 43], voicing: [53, 57, 62, 65], melody: [{ beat: 0, note: 72, len: 2.2 }] },
  { bass: [43, 46, 41], voicing: [53, 58, 62, 65], melody: [{ beat: 0.5, note: 70, len: 1.8 }] },
  { bass: [45, 43, 40], voicing: [55, 58, 61, 64], melody: [{ beat: 0, note: 67, len: 2.1 }] },
];

export class JazzWaltzEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private silenceGate: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private foleyBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private roomToneGain: GainNode | null = null;
  private roomToneStarted = false;

  private volume = 0.72;
  private muted = false;
  private lastBeatIndex = -1;
  private lastWashTriggered: boolean[] = [false, false, false, false];
  private doorChimePlayed = false;
  private penAccum = 0;
  private rainAccum = 0;

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();
    this.ctx = ctx;

    // Gentle high-pass (~80Hz) + soft compressor so the acoustic mix sits smoothly
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 78;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.015;
    comp.release.value = 0.2;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;

    const silenceGate = ctx.createGain();
    silenceGate.gain.value = 1;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.72;

    const foleyBus = ctx.createGain();
    foleyBus.gain.value = 0.85;

    musicBus.connect(silenceGate);
    foleyBus.connect(silenceGate);
    silenceGate.connect(hp);
    hp.connect(comp);
    comp.connect(master);
    master.connect(ctx.destination);

    this.masterGain = master;
    this.silenceGate = silenceGate;
    this.musicBus = musicBus;
    this.foleyBus = foleyBus;

    // Reusable 2-second white/pink noise buffer for brushes, pen grain, water, rain
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      d[i] = (b0 + b1 + b2 + white * 0.35) * 0.52;
    }
    this.noiseBuffer = buf;
    this.startRoomTone();
  }

  private startRoomTone(): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus || this.roomToneStarted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.55;

    const g = this.ctx.createGain();
    g.gain.value = 0.014; // whisper-quiet paper room tone

    src.connect(lp);
    lp.connect(g);
    g.connect(this.foleyBus);
    src.start();
    this.roomToneGain = g;
    this.roomToneStarted = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public resetTriggersForSeek(t: number): void {
    this.lastBeatIndex = Math.floor(t / BEAT_SEC) - 1;
    this.lastWashTriggered = ACTS.map((a) => t > a.washStart + 0.6);
    this.doorChimePlayed = t > 13.8;
    this.penAccum = 0;
    this.rainAccum = 0;
  }

  // Called inside the animation frame loop while film is playing
  public update(t: number, dt: number, isPlaying: boolean, playbackRate: number): void {
    if (!this.ctx || !this.silenceGate || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (!isPlaying) {
      if (this.roomToneGain) this.roomToneGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    // Exact 1-bar true silence (ambience included!) right before the golden hour gust
    const inSilence = t >= SILENCE_START && t < SILENCE_END;
    this.silenceGate.gain.setTargetAtTime(inSilence ? 0.0001 : 1.0, now, inSilence ? 0.025 : 0.03);
    if (this.roomToneGain) {
      this.roomToneGain.gain.setTargetAtTime(inSilence ? 0 : 0.015, now, 0.05);
    }

    // 1. Pen-on-cold-press-paper grain bursts synced to actual stroke drawing rate
    const penAct = getPenActivity(t);
    if (penAct > 0.05 && !inSilence) {
      this.penAccum += dt * (8 + penAct * 18) * playbackRate;
      while (this.penAccum >= 1) {
        this.penAccum -= 1;
        this.playPenGrain(penAct);
      }
    }

    // 2. Wet brush "shhh" & bloom swell whenever a wash starts arriving
    ACTS.forEach((act, idx) => {
      if (t >= act.washStart && t <= act.washStart + 1.2 && !this.lastWashTriggered[idx]) {
        this.lastWashTriggered[idx] = true;
        this.playBrushSwell(idx === 2 ? 0.24 : 0.16);
      }
    });

    // 3. Morning café door chime when barista opens the door
    if (t >= 13.3 && t < 14.0 && !this.doorChimePlayed) {
      this.doorChimePlayed = true;
      this.playDoorBell();
    }

    // 4. Night rain gentle patter ticks
    if (t >= 64.8 && !inSilence) {
      this.rainAccum += dt * (4.5 + Math.min(1, (t - 64.8) / 8) * 6.5);
      while (this.rainAccum >= 1) {
        this.rainAccum -= 1;
        if (Math.random() < 0.72) this.playRainTick();
      }
    }

    // 5. Musical 3/4 Jazz Waltz Beat Scheduler
    const beatIdx = Math.floor(t / BEAT_SEC);
    if (beatIdx !== this.lastBeatIndex && !inSilence) {
      this.lastBeatIndex = beatIdx;
      this.scheduleBeat(beatIdx, t, playbackRate);
    }
  }

  private scheduleBeat(beatIdx: number, t: number, rate: number): void {
    if (!this.ctx || !this.musicBus) return;
    const bar = Math.floor(beatIdx / 3);
    const beatInBar = ((beatIdx % 3) + 3) % 3;
    const scale = 1 / Math.max(0.5, rate);

    // Pick harmonic palette & mood from current act
    let chords = MORNING_CHORDS;
    let musicLevel = 0.0;
    let playBass = false;
    let playBrushes = false;
    let playPiano = false;
    let playWoodwind = false;

    if (t < 13.6) {
      // Sparse quiet opening — just pen on cold-press paper + delicate lone piano tint!
      musicLevel = 0.35;
      playPiano = beatInBar === 0 && bar % 2 === 0;
    } else if (t < 22) {
      // Morning wash blooms: warm piano + gentle upright bass + light brushes
      chords = MORNING_CHORDS;
      musicLevel = 0.65;
      playBass = true;
      playBrushes = true;
      playPiano = beatInBar === 0 || (beatInBar === 2 && bar % 2 === 1);
      playWoodwind = t > 16.0;
    } else if (t < 44) {
      // Noon: full lively Vince-Guaraldi 3/4 jazz waltz swing!
      chords = NOON_CHORDS;
      musicLevel = 0.92;
      playBass = true;
      playBrushes = true;
      playPiano = beatInBar === 0 || beatInBar === 1;
      playWoodwind = true;
    } else if (t < 64) {
      // Golden Hour: expressive gusting harmonies after the silence cue
      chords = GOLDEN_CHORDS;
      musicLevel = t < SILENCE_START ? 0.58 : 0.9;
      playBass = true;
      playBrushes = t >= SILENCE_END;
      playPiano = beatInBar === 0 || (beatInBar === 2 && bar % 2 === 0);
      playWoodwind = t >= SILENCE_END + 0.5;
    } else {
      // Night Rain: tender intimate ballad fading out gracefully during pull back
      chords = NIGHT_CHORDS;
      const tailFade = t > 78 ? Math.max(0.18, 1 - (t - 78) / 7.5) : 1;
      musicLevel = 0.66 * tailFade;
      playBass = beatInBar === 0 || beatInBar === 2;
      playBrushes = t < 79;
      playPiano = beatInBar === 0;
      playWoodwind = t < 76;
    }

    const chord = chords[bar % chords.length];

    if (playBass) {
      this.playUprightBass(chord.bass[beatInBar], 0.16 * musicLevel, BEAT_SEC * 0.92 * scale);
    }
    if (playBrushes) {
      this.playBrushPattern(beatInBar, 0.055 * musicLevel, scale);
    }
    if (playPiano) {
      this.playFeltPiano(chord.voicing, 0.055 * musicLevel, BAR_SEC * 0.85 * scale);
    }
    if (playWoodwind) {
      chord.melody.forEach((m) => {
        if (Math.floor(m.beat) === beatInBar) {
          const offset = (m.beat - beatInBar) * BEAT_SEC * scale;
          this.playWoodwind(m.note, offset, m.len * BEAT_SEC * scale, 0.072 * musicLevel);
        }
      });
    }
  }

  private playUprightBass(midi: number, gain: number, dur: number): void {
    if (!this.ctx || !this.musicBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToHz(midi), now);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + dur * 0.7);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(lp);
    lp.connect(env);
    env.connect(this.musicBus);
    osc.start(now);
    osc.stop(now + dur + 0.04);
  }

  private playFeltPiano(notes: number[], gain: number, dur: number): void {
    if (!this.ctx || !this.musicBus) return;
    const now = this.ctx.currentTime;
    notes.forEach((midi, idx) => {
      const ctx = this.ctx!;
      const start = now + idx * 0.014; // soft human roll
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = midiToHz(midi);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = midiToHz(midi) * 1.0015;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1250, start);
      lp.frequency.exponentialRampToValueAtTime(420, start + dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(gain / Math.max(1, notes.length * 0.52), start + 0.016);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(env);
      env.connect(this.musicBus!);
      osc.start(start);
      osc2.start(start);
      osc.stop(start + dur + 0.05);
      osc2.stop(start + dur + 0.05);
    });
  }

  private playWoodwind(midi: number, delay: number, dur: number, gain: number): void {
    if (!this.ctx || !this.musicBus) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToHz(midi), start);

    // Gentle lyrical vibrato
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 5.1;
    lfoGain.gain.value = 3.2;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(2600, midiToHz(midi) * 2.1);
    bp.Q.value = 1.6;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.055);
    env.gain.setValueAtTime(gain * 0.85, start + Math.max(0.08, dur * 0.65));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(bp);
    bp.connect(env);
    env.connect(this.musicBus);
    lfo.start(start);
    osc.start(start);
    lfo.stop(start + dur + 0.05);
    osc.stop(start + dur + 0.05);
  }

  private playBrushPattern(beatInBar: number, gain: number, scale: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.musicBus) return;
    const now = this.ctx.currentTime;
    const fire = (offset: number, dur: number, freq: number, amp: number) => {
      const ctx = this.ctx!;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 1.1;

      const env = ctx.createGain();
      const s = now + offset;
      env.gain.setValueAtTime(0.0001, s);
      env.gain.linearRampToValueAtTime(amp, s + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, s + dur);

      src.connect(bp);
      bp.connect(env);
      env.connect(this.musicBus!);
      src.start(s, Math.random() * 1.2, dur + 0.03);
    };

    if (beatInBar === 0) {
      fire(0, 0.24 * scale, 2200, gain * 0.9);
    } else if (beatInBar === 1) {
      fire(0, 0.1 * scale, 4800, gain * 0.72);
      // Swung brush '&' triplet upbeat
      fire(BEAT_SEC * 0.66 * scale, 0.09 * scale, 5600, gain * 0.45);
    } else {
      fire(0, 0.15 * scale, 3600, gain * 0.58);
    }
  }

  // Band-passed cold-press paper fibre grain burst (~1.6–7.5 kHz)
  private playPenGrain(activity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + Math.random() * 4200;
    bp.Q.value = 2.4 + Math.random() * 1.8;

    const dur = 0.025 + Math.random() * 0.04;
    const env = this.ctx.createGain();
    const peak = (0.04 + Math.random() * 0.045) * activity;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    src.start(now, Math.random() * 1.5, dur + 0.02);
  }

  // Wet brush "shhh" sweep when a watercolour wash arrives
  private playBrushSwell(amp: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.55);
    bp.frequency.exponentialRampToValueAtTime(520, now + 1.5);
    bp.Q.value = 0.9;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    src.start(now, Math.random() * 0.4, 1.75);
  }

  // Subtle brass shop-door chime when the barista unlocks the café
  private playDoorBell(): void {
    if (!this.ctx || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    [1318.5, 1975.5].forEach((freq, idx) => {
      const ctx = this.ctx!;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      const s = now + idx * 0.11;
      env.gain.setValueAtTime(0.0001, s);
      env.gain.linearRampToValueAtTime(0.042, s + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
      osc.connect(env);
      env.connect(this.foleyBus!);
      osc.start(s);
      osc.stop(s + 0.95);
    });
  }

  // Soft raindrop patter on wet cobbles / sketchbook margin
  private playRainTick(): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400 + Math.random() * 2600;
    bp.Q.value = 4.2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.018 + Math.random() * 0.018, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    src.start(now, Math.random() * 1.6, 0.05);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
