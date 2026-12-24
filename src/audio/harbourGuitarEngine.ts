// Pure Web Audio Solo Nylon Guitar + Harbour Ambience Engine for Film 2: Quai de Brume
// 3/4 barcarolle waltz at 112 BPM, pen grain bursts, lapping water, distant gull cry, and brass bell buoy!

const BPM = 112;
const BEAT_SEC = 60 / BPM; // 0.5357s

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface GuitarBar {
  bass: number;
  arp: [number, number, number, number]; // beats: 0.5, 1.0, 1.5, 2.0
  melody?: { beat: number; note: number; len: number };
}

const GUITAR_PROG: GuitarBar[] = [
  { bass: 43, arp: [55, 59, 62, 59], melody: { beat: 0, note: 67, len: 2.2 } }, // G
  { bass: 40, arp: [55, 59, 64, 59], melody: { beat: 0, note: 71, len: 1.9 } }, // Em
  { bass: 48, arp: [55, 59, 64, 60], melody: { beat: 0, note: 69, len: 2.0 } }, // Cmaj7
  { bass: 50, arp: [57, 62, 66, 60], melody: { beat: 0, note: 66, len: 1.8 } }, // D7
  { bass: 43, arp: [55, 59, 62, 64], melody: { beat: 0, note: 71, len: 2.2 } }, // G
  { bass: 47, arp: [54, 59, 62, 59], melody: { beat: 0, note: 74, len: 1.8 } }, // Bm7
  { bass: 45, arp: [52, 57, 60, 64], melody: { beat: 0, note: 72, len: 2.0 } }, // Am7
  { bass: 50, arp: [55, 60, 64, 62], melody: { beat: 0, note: 69, len: 2.4 } }, // D11
];

export const HARBOUR_SILENCE_START = 38.2;
export const HARBOUR_SILENCE_END = 39.8;

export class HarbourGuitarEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private silenceGate: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private foleyBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private seaGain: GainNode | null = null;
  private seaStarted = false;

  private volume = 0.72;
  private muted = false;
  private lastBeatIndex = -1;
  private brushFired = [false, false];
  private buoyRung = false;
  private penAccum = 0;
  private gullTimer = 0;

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();
    this.ctx = ctx;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 75;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3.0;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;

    const silenceGate = ctx.createGain();
    silenceGate.gain.value = 1;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.8;
    const foleyBus = ctx.createGain();
    foleyBus.gain.value = 0.8;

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

    // Reusable soft noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.95 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.35) * 0.5;
    }
    this.noiseBuffer = buf;
    this.startSeaAmbience();
  }

  private startSeaAmbience(): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus || this.seaStarted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;

    // Gentle tide swell modulation
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    lfo.frequency.value = 0.16;
    lfoG.gain.value = 180;
    lfo.connect(lfoG);
    lfoG.connect(lp.frequency);

    const g = this.ctx.createGain();
    g.gain.value = 0.022;

    src.connect(lp);
    lp.connect(g);
    g.connect(this.foleyBus);
    src.start();
    lfo.start();
    this.seaGain = g;
    this.seaStarted = true;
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
    this.brushFired = [t > 40.5, t > 52.0];
    this.buoyRung = t > 40.5;
    this.penAccum = 0;
    this.gullTimer = 0;
  }

  public update(t: number, dt: number, isPlaying: boolean, playbackRate: number, penActivity: number): void {
    if (!this.ctx || !this.silenceGate) return;
    const now = this.ctx.currentTime;

    if (!isPlaying) {
      if (this.seaGain) this.seaGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const inSilence = t >= HARBOUR_SILENCE_START && t < HARBOUR_SILENCE_END;
    this.silenceGate.gain.setTargetAtTime(inSilence ? 0.0001 : 1.0, now, inSilence ? 0.025 : 0.03);
    if (this.seaGain) {
      const seaLevel = inSilence ? 0 : t > 39.8 ? 0.055 : 0.018;
      this.seaGain.gain.setTargetAtTime(seaLevel, now, 0.08);
    }

    // Pen-on-paper cold-press bursts during harbour line drawing
    if (penActivity > 0.05 && !inSilence) {
      this.penAccum += dt * (7 + penActivity * 16) * playbackRate;
      while (this.penAccum >= 1) {
        this.penAccum -= 1;
        this.playPenGrain(penActivity);
      }
    }

    // Brass bell buoy tolls right after the silence cue as morning sea wash blooms!
    if (t >= HARBOUR_SILENCE_END && t < HARBOUR_SILENCE_END + 1.0 && !this.buoyRung) {
      this.buoyRung = true;
      this.playBellBuoy();
    }

    // Wet brush swells when harbour sea wash and golden sunlight bloom
    if (t >= 39.9 && t < 41.2 && !this.brushFired[0]) {
      this.brushFired[0] = true;
      this.playBrushSwell(0.2);
    }
    if (t >= 51.2 && t < 52.5 && !this.brushFired[1]) {
      this.brushFired[1] = true;
      this.playBrushSwell(0.14);
    }

    // Occasional distant harbour gull cry after wash begins blooming
    if (t > 42 && t < 64 && !inSilence) {
      this.gullTimer += dt;
      if (this.gullTimer > 7.5) {
        this.gullTimer = 0;
        this.playDistantGull();
      }
    }

    // Gentle 3/4 fingerstyle nylon guitar scheduler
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
    const chord = GUITAR_PROG[bar % GUITAR_PROG.length];

    let level = 0.72;
    if (t < 11.2) level = 0.28; // quiet ink opening
    else if (t < HARBOUR_SILENCE_START) level = 0.62; // solitary red hull gliding
    else if (t > 62) level = Math.max(0.16, 0.72 * (1 - (t - 62) / 7.5));
    else level = 0.88; // warm morning harbour tide!

    if (beatInBar === 0) {
      this.pluckNylon(chord.bass, 0, 0.16 * level, 2.0 * scale);
      if (chord.melody && t >= 12.2) {
        this.pluckNylon(chord.melody.note, 0.02, 0.095 * level, 1.8 * scale);
      }
    }
    if (beatInBar === 1 && t >= 8.0) {
      this.pluckNylon(chord.arp[0], 0, 0.075 * level, 1.2 * scale);
      this.pluckNylon(chord.arp[1], BEAT_SEC * 0.5 * scale, 0.062 * level, 1.1 * scale);
    }
    if (beatInBar === 2 && t >= 8.0) {
      this.pluckNylon(chord.arp[2], 0, 0.072 * level, 1.2 * scale);
      this.pluckNylon(chord.arp[3], BEAT_SEC * 0.5 * scale, 0.056 * level, 1.0 * scale);
    }
  }

  private pluckNylon(midi: number, delay: number, gain: number, dur: number): void {
    if (!this.ctx || !this.musicBus) return;
    const start = this.ctx.currentTime + delay;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToHz(midi), start);

    const oscHarm = this.ctx.createOscillator();
    oscHarm.type = 'sine';
    oscHarm.frequency.setValueAtTime(midiToHz(midi) * 2, start);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(2800, midiToHz(midi) * 5.2), start);
    lp.frequency.exponentialRampToValueAtTime(Math.max(320, midiToHz(midi) * 1.4), start + dur * 0.65);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    const harmG = this.ctx.createGain();
    harmG.gain.value = 0.25;

    osc.connect(lp);
    oscHarm.connect(harmG);
    harmG.connect(lp);
    lp.connect(env);
    env.connect(this.musicBus);
    osc.start(start);
    oscHarm.start(start);
    osc.stop(start + dur + 0.04);
    oscHarm.stop(start + dur + 0.04);
  }

  private playBellBuoy(): void {
    if (!this.ctx || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    // Inharmonic brass bell partials for authentic coastal buoy tone
    [
      { f: 440, a: 0.075, d: 3.4 },
      { f: 880, a: 0.032, d: 2.2 },
      { f: 1188, a: 0.025, d: 1.8 },
    ].forEach((p) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = p.f;
      const env = this.ctx!.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(p.a, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + p.d);
      osc.connect(env);
      env.connect(this.foleyBus!);
      osc.start(now);
      osc.stop(now + p.d + 0.05);
    });
  }

  private playDistantGull(): void {
    if (!this.ctx || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1620, now);
    osc.frequency.exponentialRampToValueAtTime(2150, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.44);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 5.0;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.018, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);

    osc.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.56);
  }

  private playPenGrain(activity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900 + Math.random() * 4100;
    bp.Q.value = 2.6;

    const dur = 0.025 + Math.random() * 0.036;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime((0.038 + Math.random() * 0.04) * activity, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    src.start(now, Math.random() * 1.4, dur + 0.02);
  }

  private playBrushSwell(amp: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.65);
    bp.frequency.exponentialRampToValueAtTime(480, now + 1.8);
    bp.Q.value = 0.85;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.42);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.foleyBus);
    src.start(now, Math.random() * 0.4, 2.0);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
