import { clamp, easeInOutCubic, lerp } from './rng';

export const FILM_DURATION = 84; // seconds total
export const INK_MAX_TIME = 15.6; // seconds across which static architectural ink finishes drawing
export const SILENCE_START = 48.2; // true 1-bar silence before golden gust snaps awning
export const SILENCE_END = 49.56; // 1 bar at 132 BPM in 3/4 = 1.3636s

export type LayerMode = 'combined' | 'ink' | 'wash';

export interface ActMeta {
  id: string;
  index: number;
  label: string;
  timeStamp: string;
  start: number;
  end: number;
  weatherNote: string;
  washStart: number;
  washEnd: number;
}

export const ACTS: ActMeta[] = [
  {
    id: 'morning',
    index: 0,
    label: 'Morning',
    timeStamp: '07:15',
    start: 0,
    end: 22,
    weatherNote: 'Tue. 14 Oct · 7:15 · cool mist · Rue des Tilleuls',
    washStart: 13.8,
    washEnd: 20.6,
  },
  {
    id: 'noon',
    index: 1,
    label: 'Noon',
    timeStamp: '12:30',
    start: 22,
    end: 44,
    weatherNote: '12:30 · bright high sun · two espressos',
    washStart: 23.0,
    washEnd: 30.8,
  },
  {
    id: 'golden',
    index: 2,
    label: 'Golden Hour',
    timeStamp: '17:40',
    start: 44,
    end: 64,
    weatherNote: '17:40 · sudden west gust · plane leaves tumbling',
    washStart: 49.6,
    washEnd: 56.8,
  },
  {
    id: 'night',
    index: 3,
    label: 'Night',
    timeStamp: '21:20',
    start: 64,
    end: 84,
    weatherNote: '21:20 · light rain · one warm window left',
    washStart: 65.0,
    washEnd: 73.2,
  },
];

export function getActiveAct(t: number): ActMeta {
  for (let i = ACTS.length - 1; i >= 0; i--) {
    if (t >= ACTS[i].start) return ACTS[i];
  }
  return ACTS[0];
}

// Camera state in normalized virtual page coordinates (center 0.5, 0.5; zoom=1 shows full sheet comfortably)
export interface CameraState {
  cx: number; // 0..1 page space
  cy: number; // 0..1 page space
  zoom: number; // 1 = ~92% viewport width fitted; >1 pushes in on café details
  roll: number; // radians, slight whip-tilt on gust
  shakeX: number; // px offset at golden gust hit
  shakeY: number;
}

interface CameraKey {
  t: number;
  cx: number;
  cy: number;
  zoom: number;
  roll: number;
}

const CAMERA_KEYS: CameraKey[] = [
  // Opening margin hold showing handwritten date on blank cold-press paper
  { t: 0.0, cx: 0.44, cy: 0.42, zoom: 1.18, roll: -0.004 },
  // Hold & gentle drift while fineliner draws the café corner in real stroke order
  { t: 3.4, cx: 0.48, cy: 0.52, zoom: 1.24, roll: 0.0 },
  { t: 9.8, cx: 0.53, cy: 0.49, zoom: 1.16, roll: 0.002 },
  // Slight push to the doorway as barista opens up & first morning wash blooms
  { t: 15.2, cx: 0.47, cy: 0.59, zoom: 1.38, roll: 0.0 },
  { t: 21.8, cx: 0.50, cy: 0.53, zoom: 1.22, roll: 0.0 },

  // Act II Noon: crisp lateral slide across the bistro terrace & striped awning
  { t: 24.5, cx: 0.43, cy: 0.57, zoom: 1.32, roll: -0.003 },
  { t: 33.0, cx: 0.54, cy: 0.58, zoom: 1.34, roll: 0.002 },
  { t: 43.2, cx: 0.50, cy: 0.51, zoom: 1.20, roll: 0.0 },

  // Act III Golden Hour: anticipatory hold, whip-tilt on west gust after silence!
  { t: 47.8, cx: 0.58, cy: 0.49, zoom: 1.28, roll: 0.006 },
  { t: 49.55, cx: 0.59, cy: 0.49, zoom: 1.30, roll: 0.009 },
  { t: 51.0, cx: 0.48, cy: 0.55, zoom: 1.24, roll: -0.015 },
  { t: 56.5, cx: 0.51, cy: 0.52, zoom: 1.18, roll: 0.002 },
  { t: 63.4, cx: 0.49, cy: 0.50, zoom: 1.22, roll: 0.0 },

  // Act IV Night Rain: warm window & street lantern push-in, then grand pull back to the whole page
  { t: 66.8, cx: 0.46, cy: 0.55, zoom: 1.36, roll: -0.003 },
  { t: 73.0, cx: 0.49, cy: 0.53, zoom: 1.22, roll: 0.0 },
  { t: 80.5, cx: 0.50, cy: 0.50, zoom: 0.89, roll: 0.0 },
  { t: 84.0, cx: 0.50, cy: 0.50, zoom: 0.87, roll: 0.0 },
];

export function evaluateCamera(t: number, reducedMotion = false): CameraState {
  const ct = clamp(t, 0, FILM_DURATION);
  let k0 = CAMERA_KEYS[0];
  let k1 = CAMERA_KEYS[CAMERA_KEYS.length - 1];
  for (let i = 0; i < CAMERA_KEYS.length - 1; i++) {
    if (ct >= CAMERA_KEYS[i].t && ct <= CAMERA_KEYS[i + 1].t) {
      k0 = CAMERA_KEYS[i];
      k1 = CAMERA_KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(1e-4, k1.t - k0.t);
  const e = easeInOutCubic((ct - k0.t) / span);

  // Hand-held subtle breath
  const breathX = reducedMotion ? 0 : Math.sin(ct * 0.43) * 0.0022;
  const breathY = reducedMotion ? 0 : Math.cos(ct * 0.37) * 0.0018;

  // Impact shake right when the golden gust snaps the awning after the silence bar
  let shakeX = 0;
  let shakeY = 0;
  if (!reducedMotion && ct >= SILENCE_END && ct < SILENCE_END + 0.52) {
    const dt = ct - SILENCE_END;
    const decay = Math.exp(-dt * 9.0);
    shakeX = Math.sin(dt * 68) * 11 * decay;
    shakeY = Math.cos(dt * 54) * 6 * decay;
  }

  // Slight soft-settle spring feel on act transitions
  const roll = reducedMotion ? 0 : lerp(k0.roll, k1.roll, e);

  return {
    cx: lerp(k0.cx, k1.cx, e) + breathX,
    cy: lerp(k0.cy, k1.cy, e) + breathY,
    zoom: lerp(k0.zoom, k1.zoom, e),
    roll,
    shakeX,
    shakeY,
  };
}

// Progress (0..1+) of each of the four colour arrival fields
export function getWashProgress(t: number): [number, number, number, number] {
  return [
    clamp((t - ACTS[0].washStart) / (ACTS[0].washEnd - ACTS[0].washStart), 0, 1.35),
    clamp((t - ACTS[1].washStart) / (ACTS[1].washEnd - ACTS[1].washStart), 0, 1.35),
    clamp((t - ACTS[2].washStart) / (ACTS[2].washEnd - ACTS[2].washStart), 0, 1.35),
    clamp((t - ACTS[3].washStart) / (ACTS[3].washEnd - ACTS[3].washStart), 0, 1.35),
  ];
}

// Normalized ink reveal time (0..1) relative to baked INK_MAX_TIME
export function getInkProgress(t: number): number {
  if (t <= 1.6) return 0;
  return clamp((t - 1.6) / INK_MAX_TIME, 0, 1);
}

// Approximate real-time pen activity (0..1) for synchronized pen-on-paper sound foley
export function getPenActivity(t: number): number {
  // Corner note handwriting at opening
  if (t > 0.3 && t < 2.2) return 0.72;
  // Main café architectural ink sketch (busiest lines)
  if (t >= 2.2 && t < 13.8) {
    const wave = 0.65 + 0.35 * Math.sin(t * 2.8) * Math.sin(t * 1.15);
    return clamp(wave, 0.3, 1.0);
  }
  // Fine details tapering off
  if (t >= 13.8 && t < 17.3) return 0.35;
  // Handwritten act notes as each hour arrives
  if (t > 22.3 && t < 24.4) return 0.62;
  if (t > 44.3 && t < 46.5) return 0.62;
  if (t > 64.3 && t < 66.5) return 0.62;
  // Closing colophon handwriting during pull back
  if (t > 75.5 && t < 80.5) return 0.58;
  return 0;
}

// Handwritten on-page notes rendered in the margins moving with the camera
export interface PageNote {
  text: string;
  x: number; // world px on 2048x1152 sheet
  y: number;
  font: 'note' | 'hand';
  size: number;
  start: number;
  duration: number;
  fadeOut?: number; // optional fade for replaced corner stamps
  alpha: number;
}

export const PAGE_NOTES: PageNote[] = [
  // Opening upper-left corner location/date note
  {
    text: 'Tue. 14 Oct · 07:15 · cool mist · Rue des Tilleuls',
    x: 118,
    y: 92,
    font: 'note',
    size: 40,
    start: 0.35,
    duration: 1.9,
    alpha: 0.88,
  },
  // Small running hour ticks stamped cleanly in the upper-right margin
  {
    text: 'i. 07:15 — opening bell',
    x: 1585,
    y: 92,
    font: 'note',
    size: 32,
    start: 14.2,
    duration: 1.4,
    alpha: 0.78,
  },
  {
    text: 'ii. 12:30 — high sun',
    x: 1585,
    y: 128,
    font: 'note',
    size: 32,
    start: 22.5,
    duration: 1.3,
    alpha: 0.8,
  },
  {
    text: 'iii. 17:40 — west gust',
    x: 1585,
    y: 164,
    font: 'note',
    size: 32,
    start: 44.5,
    duration: 1.4,
    alpha: 0.82,
  },
  {
    text: 'iv. 21:20 — night rain',
    x: 1585,
    y: 200,
    font: 'note',
    size: 32,
    start: 64.5,
    duration: 1.4,
    alpha: 0.84,
  },
  // Quiet closing title & colophon in the blank lower sketchbook margin
  {
    text: 'Rue des Tilleuls',
    x: 120,
    y: 1068,
    font: 'hand',
    size: 56,
    start: 74.8,
    duration: 2.0,
    alpha: 0.92,
  },
  {
    text: 'one corner, four hours · fineliner & cold-press wash',
    x: 124,
    y: 1110,
    font: 'note',
    size: 34,
    start: 76.9,
    duration: 2.3,
    alpha: 0.72,
  },
];
