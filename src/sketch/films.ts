import { clamp, easeInOutCubic, lerp } from './rng';
import {
  ACTS as CAFE_ACTS,
  evaluateCamera as evaluateCafeCamera,
  FILM_DURATION as CAFE_DURATION,
  getInkProgress as getCafeInkProgress,
  getWashProgress as getCafeWashProgress,
  type ActMeta,
  type CameraState,
  type PageNote,
} from './timeline';
import { HARBOUR_INK_MAX_TIME } from './harbourPainter';

export type FilmId = 'cafe' | 'harbour';

export interface FilmCatalogEntry {
  id: FilmId;
  index: string;
  title: string;
  subtitle: string;
  musicLabel: string;
  duration: number;
  acts: ActMeta[];
  notes: PageNote[];
}

export const HARBOUR_DURATION = 68;
const HARBOUR_SILENCE_END = 39.8;

const HARBOUR_ACTS: ActMeta[] = [
  {
    id: 'sketch',
    index: 0,
    label: 'Line & Hull',
    timeStamp: '05:40',
    start: 0,
    end: 18,
    weatherNote: 'Sat. 18 Oct · 05:40 · slack tide · Quai de Brume',
    washStart: 12.2,
    washEnd: 18.0,
  },
  {
    id: 'breakwater',
    index: 1,
    label: 'Breakwater',
    timeStamp: '06:05',
    start: 18,
    end: 38.2,
    weatherNote: '06:05 · offshore breeze · one red sail',
    washStart: 20.0,
    washEnd: 29.0,
  },
  {
    id: 'tide',
    index: 2,
    label: 'Tide Blooms',
    timeStamp: '06:32',
    start: 38.2,
    end: 53,
    weatherNote: '06:32 · bell buoy rings · morning wash arrives',
    washStart: 39.8,
    washEnd: 48.2,
  },
  {
    id: 'sheet',
    index: 3,
    label: 'Full Sheet',
    timeStamp: '07:00',
    start: 53,
    end: 68,
    weatherNote: '07:00 · clear headland · east wind rising',
    washStart: 51.0,
    washEnd: 59.0,
  },
];

const HARBOUR_NOTES: PageNote[] = [
  {
    text: 'Sat. 18 Oct · 05:40 · slack tide · Quai de Brume',
    x: 118,
    y: 92,
    font: 'note',
    size: 40,
    start: 0.35,
    duration: 2.0,
    alpha: 0.88,
  },
  {
    text: 'i. 05:40 — ink & red hull',
    x: 1580,
    y: 92,
    font: 'note',
    size: 32,
    start: 12.2,
    duration: 1.5,
    alpha: 0.78,
  },
  {
    text: 'ii. 06:05 — rounding the point',
    x: 1580,
    y: 128,
    font: 'note',
    size: 32,
    start: 19.0,
    duration: 1.5,
    alpha: 0.8,
  },
  {
    text: 'iii. 06:32 — bell buoy & tide wash',
    x: 1580,
    y: 164,
    font: 'note',
    size: 32,
    start: 40.0,
    duration: 1.5,
    alpha: 0.82,
  },
  {
    text: 'iv. 07:00 — morning sun',
    x: 1580,
    y: 200,
    font: 'note',
    size: 32,
    start: 53.5,
    duration: 1.5,
    alpha: 0.84,
  },
  {
    text: 'Quai de Brume',
    x: 120,
    y: 1068,
    font: 'hand',
    size: 56,
    start: 59.5,
    duration: 2.0,
    alpha: 0.92,
  },
  {
    text: 'morning tide · one red hull & cold-press wash',
    x: 124,
    y: 1110,
    font: 'note',
    size: 34,
    start: 61.6,
    duration: 2.2,
    alpha: 0.72,
  },
];

const HARBOUR_CAMERA_KEYS = [
  { t: 0.0, cx: 0.45, cy: 0.44, zoom: 1.18, roll: 0.002 },
  { t: 4.5, cx: 0.56, cy: 0.48, zoom: 1.24, roll: 0.0 },
  { t: 10.5, cx: 0.43, cy: 0.62, zoom: 1.26, roll: -0.003 },
  // Gentle lateral follow tracking the lone vermilion sailboat across the ink-only harbour!
  { t: 16.5, cx: 0.40, cy: 0.60, zoom: 1.32, roll: 0.0 },
  { t: 28.0, cx: 0.52, cy: 0.57, zoom: 1.30, roll: 0.002 },
  { t: 38.2, cx: 0.63, cy: 0.54, zoom: 1.34, roll: 0.004 },
  { t: 39.8, cx: 0.63, cy: 0.54, zoom: 1.34, roll: 0.004 },
  { t: 45.5, cx: 0.56, cy: 0.51, zoom: 1.18, roll: -0.004 },
  { t: 54.5, cx: 0.52, cy: 0.50, zoom: 1.12, roll: 0.0 },
  // Smooth grand pull back revealing the entire cold-press harbour sheet
  { t: 63.5, cx: 0.50, cy: 0.50, zoom: 0.89, roll: 0.0 },
  { t: 68.0, cx: 0.50, cy: 0.50, zoom: 0.87, roll: 0.0 },
];

export function evaluateFilmCamera(filmId: FilmId, t: number, reducedMotion = false): CameraState {
  if (filmId === 'cafe') return evaluateCafeCamera(t, reducedMotion);

  const ct = clamp(t, 0, HARBOUR_DURATION);
  let k0 = HARBOUR_CAMERA_KEYS[0];
  let k1 = HARBOUR_CAMERA_KEYS[HARBOUR_CAMERA_KEYS.length - 1];
  for (let i = 0; i < HARBOUR_CAMERA_KEYS.length - 1; i++) {
    if (ct >= HARBOUR_CAMERA_KEYS[i].t && ct <= HARBOUR_CAMERA_KEYS[i + 1].t) {
      k0 = HARBOUR_CAMERA_KEYS[i];
      k1 = HARBOUR_CAMERA_KEYS[i + 1];
      break;
    }
  }
  const e = easeInOutCubic((ct - k0.t) / Math.max(1e-4, k1.t - k0.t));
  const breathX = reducedMotion ? 0 : Math.sin(ct * 0.36) * 0.002;
  const breathY = reducedMotion ? 0 : Math.cos(ct * 0.31) * 0.0016;

  // Gentle sway impulse when the brass bell buoy tolls
  let shakeX = 0;
  let shakeY = 0;
  if (!reducedMotion && ct >= HARBOUR_SILENCE_END && ct < HARBOUR_SILENCE_END + 0.65) {
    const dt = ct - HARBOUR_SILENCE_END;
    const decay = Math.exp(-dt * 5.8);
    shakeX = Math.sin(dt * 28) * 5 * decay;
    shakeY = Math.cos(dt * 22) * 3 * decay;
  }

  return {
    cx: lerp(k0.cx, k1.cx, e) + breathX,
    cy: lerp(k0.cy, k1.cy, e) + breathY,
    zoom: lerp(k0.zoom, k1.zoom, e),
    roll: reducedMotion ? 0 : lerp(k0.roll, k1.roll, e),
    shakeX,
    shakeY,
  };
}

export function getFilmInkProgress(filmId: FilmId, t: number): number {
  if (filmId === 'cafe') return getCafeInkProgress(t);
  if (t <= 1.5) return 0;
  return clamp((t - 1.5) / HARBOUR_INK_MAX_TIME, 0, 1);
}

export function getFilmWashProgress(filmId: FilmId, t: number): [number, number, number, number] {
  if (filmId === 'cafe') return getCafeWashProgress(t);
  // Subtle dawn mist only in Act I–II (so the red boat pops as the lone coloured protagonist!),
  // then full harbour morning sea blooms from the boat wake at 39.8s!
  return [
    clamp((t - 12.2) / 5.5, 0, 1.2),
    clamp((t - 20.0) / 8.0, 0, 0.35), // whispered sky hint until full bloom
    clamp((t - 39.8) / 8.2, 0, 1.35),
    clamp((t - 51.0) / 7.8, 0, 1.35),
  ];
}

export function getHarbourPenActivity(t: number): number {
  if (t > 0.3 && t < 2.2) return 0.68;
  if (t >= 2.2 && t < 13.5) return 0.62 + 0.32 * Math.sin(t * 2.4);
  if (t >= 13.5 && t < 16.8) return 0.32;
  if (t > 19.0 && t < 20.5) return 0.55;
  if (t > 40.0 && t < 41.6) return 0.55;
  if (t > 53.5 && t < 55.2) return 0.52;
  if (t > 59.5 && t < 63.8) return 0.54;
  return 0;
}

export const FILM_CATALOG: FilmCatalogEntry[] = [
  {
    id: 'cafe',
    index: '01',
    title: 'Rue des Tilleuls',
    subtitle: 'Four times of day at one corner café',
    musicLabel: '3/4 jazz waltz & pen foley',
    duration: CAFE_DURATION,
    acts: CAFE_ACTS,
    notes: [],
  },
  {
    id: 'harbour',
    index: '02',
    title: 'Quai de Brume',
    subtitle: 'Harbour morning & one red sailboat',
    musicLabel: 'Solo nylon guitar & tide',
    duration: HARBOUR_DURATION,
    acts: HARBOUR_ACTS,
    notes: HARBOUR_NOTES,
  },
];

export function getFilmMeta(id: FilmId): FilmCatalogEntry {
  return FILM_CATALOG.find((f) => f.id === id) ?? FILM_CATALOG[0];
}

export function getFilmActiveAct(film: FilmCatalogEntry, t: number): ActMeta {
  for (let i = film.acts.length - 1; i >= 0; i--) {
    if (t >= film.acts[i].start) return film.acts[i];
  }
  return film.acts[0];
}
