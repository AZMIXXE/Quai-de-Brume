import {
  applyGranulationAndEdgeFray,
  bakeArrivalTexture,
  bakeInkTexture,
  buildPenCurve,
  buildPenEllipse,
  buildPenStroke,
  generatePaperCanvas,
  paintDab,
  paintWashPoly,
  paintWashRect,
  pushPenRect,
  type BakedInk,
  type PenStroke,
  type Point,
} from './penEngine';
import { createRng, hazeMix, mixHex, range, rgba, shadowMix, type RNG } from './rng';
import { INK_MAX_TIME } from './timeline';

export const PAGE_W = 2048;
export const PAGE_H = 1152;

export interface BakedScene {
  paperCanvas: HTMLCanvasElement;
  ink: BakedInk;
  washCanvases: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  arrivalData: Uint8Array;
  arrivalW: number;
  arrivalH: number;
  treeLeafCenters: Array<{ x: number; y: number; r: number }>;
}

// Helper to interpolate along a quad corner perspective edge
function pLerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Key architectural geometry shared identically between ink and all four washes
const GEO = {
  // Left receding wall of hero corner café
  leftTL: { x: 405, y: 295 },
  leftTR: { x: 862, y: 264 },
  leftBR: { x: 862, y: 804 },
  leftBL: { x: 405, y: 782 },

  // Chamfered / curved corner bay (focal heart of the café)
  midTL: { x: 862, y: 264 },
  midTR: { x: 1052, y: 264 },
  midBR: { x: 1052, y: 808 },
  midBL: { x: 862, y: 804 },

  // Right receding wall
  rightTL: { x: 1052, y: 264 },
  rightTR: { x: 1485, y: 312 },
  rightBR: { x: 1485, y: 786 },
  rightBL: { x: 1052, y: 808 },

  // Roofline mansard
  roofLTop: { x: 452, y: 222 },
  roofM1Top: { x: 874, y: 190 },
  roofM2Top: { x: 1042, y: 190 },
  roofRTop: { x: 1445, y: 244 },

  // Awning anchor line
  awningLeftTop: { x: 416, y: 584 },
  awningMidLTop: { x: 858, y: 572 },
  awningMidRTop: { x: 1056, y: 572 },
  awningRightTop: { x: 1416, y: 590 },

  // Hero street lamppost & lantern
  lampX: 1118,
  lampTopY: 424,
  lampBaseY: 858,
  lanternX: 1118,
  lanternY: 402,

  // Hero doorway & chalkboard
  doorX: 957,
  doorY: 798,

  // Plane tree root
  treeBaseX: 1588,
  treeBaseY: 836,
};

// Foliage cluster descriptors shared between ink scallops and wash leaf dabs
const TREE_CLUSTERS = [
  { cx: 1515, cy: 332, rx: 142, ry: 98 },
  { cx: 1665, cy: 288, rx: 155, ry: 112 },
  { cx: 1392, cy: 392, rx: 108, ry: 78 },
  { cx: 1742, cy: 408, rx: 122, ry: 88 },
  { cx: 1565, cy: 426, rx: 128, ry: 86 },
  { cx: 1478, cy: 238, rx: 112, ry: 76 },
  { cx: 1648, cy: 196, rx: 102, ry: 68 },
  { cx: 1796, cy: 308, rx: 88, ry: 72 },
];

// Generate all deterministic sepia fineliner strokes with authentic stroke order times
function buildArchitecturalStrokes(rng: RNG): PenStroke[] {
  const s: PenStroke[] = [];
  const push = (stroke: PenStroke) => s.push(stroke);

  // ── 0.0 – 1.8s: Quick sighting horizon & hero corner spine ─────────────────
  push(buildPenStroke(175, 780, 860, 804, rng, { width: 1.9, tStart: 0.0, tEnd: 0.72 }));
  push(buildPenStroke(860, 804, 1054, 808, rng, { width: 2.0, tStart: 0.65, tEnd: 1.05 }));
  push(buildPenStroke(1054, 808, 1840, 776, rng, { width: 1.8, tStart: 0.95, tEnd: 1.55 }));

  // Vertical corner spines establishing the mass immediately
  push(buildPenStroke(GEO.leftTR.x, GEO.leftTR.y, GEO.leftBR.x, GEO.leftBR.y, rng, { width: 2.35, tStart: 1.15, tEnd: 1.75 }));
  push(buildPenStroke(GEO.midTR.x, GEO.midTR.y, GEO.midBR.x, GEO.midBR.y, rng, { width: 2.35, tStart: 1.35, tEnd: 1.92 }));

  // ── 1.8 – 4.8s: Hero building silhouette, mansard roof, cornices, chimneys ──
  // Left wing silhouette & cornice
  push(buildPenStroke(GEO.leftTL.x, GEO.leftTL.y, GEO.leftBL.x, GEO.leftBL.y, rng, { width: 2.1, tStart: 1.7, tEnd: 2.25 }));
  push(buildPenStroke(GEO.leftTL.x, GEO.leftTL.y, GEO.leftTR.x, GEO.leftTR.y, rng, { width: 2.2, tStart: 1.9, tEnd: 2.45 }));
  push(buildPenStroke(GEO.leftTL.x - 8, GEO.leftTL.y + 12, GEO.leftTR.x + 4, GEO.leftTR.y + 11, rng, { width: 1.65, tStart: 2.1, tEnd: 2.55 }));
  // Corner cornice
  push(buildPenStroke(GEO.midTL.x, GEO.midTL.y, GEO.midTR.x, GEO.midTR.y, rng, { width: 2.2, tStart: 2.35, tEnd: 2.75 }));
  push(buildPenStroke(GEO.midTL.x - 4, GEO.midTL.y + 11, GEO.midTR.x + 4, GEO.midTR.y + 11, rng, { width: 1.65, tStart: 2.48, tEnd: 2.86 }));
  // Right wing cornice & edge
  push(buildPenStroke(GEO.rightTL.x, GEO.rightTL.y, GEO.rightTR.x, GEO.rightTR.y, rng, { width: 2.1, tStart: 2.65, tEnd: 3.15 }));
  push(buildPenStroke(GEO.rightTL.x - 2, GEO.rightTL.y + 11, GEO.rightTR.x + 6, GEO.rightTR.y + 12, rng, { width: 1.6, tStart: 2.8, tEnd: 3.24 }));
  push(buildPenStroke(GEO.rightTR.x, GEO.rightTR.y, GEO.rightBR.x, GEO.rightBR.y, rng, { width: 1.95, tStart: 3.05, tEnd: 3.55 }));

  // Mansard zinc roof lines & ridge
  push(buildPenStroke(GEO.leftTL.x + 4, GEO.leftTL.y, GEO.roofLTop.x, GEO.roofLTop.y, rng, { width: 2.0, tStart: 3.2, tEnd: 3.52 }));
  push(buildPenStroke(GEO.roofLTop.x, GEO.roofLTop.y, GEO.roofM1Top.x, GEO.roofM1Top.y, rng, { width: 2.1, tStart: 3.4, tEnd: 3.85 }));
  push(buildPenStroke(GEO.roofM1Top.x, GEO.roofM1Top.y, GEO.roofM2Top.x, GEO.roofM2Top.y, rng, { width: 2.1, tStart: 3.75, tEnd: 4.05 }));
  push(buildPenStroke(GEO.roofM2Top.x, GEO.roofM2Top.y, GEO.roofRTop.x, GEO.roofRTop.y, rng, { width: 2.0, tStart: 3.95, tEnd: 4.38 }));
  push(buildPenStroke(GEO.roofRTop.x, GEO.roofRTop.y, GEO.rightTR.x - 4, GEO.rightTR.y, rng, { width: 1.9, tStart: 4.25, tEnd: 4.55 }));

  // Selective zinc roof seam ticks (suggest rather than describe!)
  for (let i = 0; i < 8; i++) {
    const u = 0.08 + i * 0.12 + range(rng, -0.02, 0.02);
    const top = pLerp(GEO.roofLTop, GEO.roofM1Top, u);
    const bot = pLerp(GEO.leftTL, GEO.leftTR, u);
    push(buildPenStroke(top.x, top.y, bot.x, bot.y, rng, { width: 1.15, alpha: 0.62, tStart: 3.6 + i * 0.08, tEnd: 3.85 + i * 0.08, gapChance: 0.6 }));
  }
  for (let i = 0; i < 6; i++) {
    const u = 0.1 + i * 0.15 + range(rng, -0.02, 0.02);
    const top = pLerp(GEO.roofM2Top, GEO.roofRTop, u);
    const bot = pLerp(GEO.rightTL, GEO.rightTR, u);
    push(buildPenStroke(top.x, top.y, bot.x, bot.y, rng, { width: 1.1, alpha: 0.56, tStart: 4.0 + i * 0.08, tEnd: 4.25 + i * 0.08, gapChance: 0.6 }));
  }

  // Chimneys & clay pots
  const chimneys = [
    { x: 515, y: 162, w: 46, h: 66 },
    { x: 1308, y: 178, w: 50, h: 68 },
  ];
  chimneys.forEach((c, idx) => {
    const ts = 4.2 + idx * 0.3;
    pushPenRect(s, c.x, c.y, c.w, c.h, rng, { width: 1.75, tStart: ts, tEnd: ts + 0.35, sides: [true, true, false, true] });
    for (let p = 0; p < 3; p++) {
      const px = c.x + 10 + p * 13;
      push(buildPenStroke(px, c.y, px + 1, c.y - 16, rng, { width: 1.35, tStart: ts + 0.25 + p * 0.06, tEnd: ts + 0.4 + p * 0.06 }));
      push(buildPenStroke(px + 8, c.y, px + 7, c.y - 16, rng, { width: 1.35, tStart: ts + 0.27 + p * 0.06, tEnd: ts + 0.42 + p * 0.06 }));
      push(buildPenStroke(px - 1, c.y - 16, px + 9, c.y - 16, rng, { width: 1.25, tStart: ts + 0.32 + p * 0.06, tEnd: ts + 0.45 + p * 0.06 }));
    }
  });

  // Roof dormers (subtle gables)
  const dormers = [
    { x: 618, y: 214, w: 48, h: 52 },
    { x: 758, y: 204, w: 48, h: 54 },
    { x: 932, y: 196, w: 52, h: 56 },
    { x: 1188, y: 216, w: 48, h: 50 },
  ];
  dormers.forEach((d, i) => {
    const ts = 4.35 + i * 0.14;
    pushPenRect(s, d.x, d.y + 12, d.w, d.h - 12, rng, { width: 1.5, tStart: ts, tEnd: ts + 0.22, sides: [true, true, false, true] });
    push(buildPenStroke(d.x - 4, d.y + 12, d.x + d.w / 2, d.y - 6, rng, { width: 1.6, tStart: ts + 0.1, tEnd: ts + 0.24 }));
    push(buildPenStroke(d.x + d.w / 2, d.y - 6, d.x + d.w + 4, d.y + 12, rng, { width: 1.6, tStart: ts + 0.16, tEnd: ts + 0.3 }));
    // Tiny cross-bar hint
    push(buildPenStroke(d.x + d.w / 2, d.y + 18, d.x + d.w / 2, d.y + d.h - 6, rng, { width: 1.0, alpha: 0.75, tStart: ts + 0.2, tEnd: ts + 0.32 }));
  });

  // Horizontal stringcourse ledges (2nd & 3rd floor dividers)
  const ledgeT0 = 4.75;
  push(buildPenStroke(GEO.leftTL.x - 6, 442, GEO.leftTR.x + 2, 424, rng, { width: 1.75, tStart: ledgeT0, tEnd: ledgeT0 + 0.35 }));
  push(buildPenStroke(GEO.midTL.x - 2, 424, GEO.midTR.x + 2, 424, rng, { width: 1.75, tStart: ledgeT0 + 0.25, tEnd: ledgeT0 + 0.45 }));
  push(buildPenStroke(GEO.rightTL.x - 2, 424, GEO.rightTR.x + 4, 446, rng, { width: 1.7, tStart: ledgeT0 + 0.35, tEnd: ledgeT0 + 0.7 }));

  // ── 4.8 – 7.9s: Selective French windows, shutters, wrought-iron balconies ──
  const drawFrenchWindow = (
    cx: number,
    cy: number,
    w: number,
    h: number,
    skewY: number,
    tStart: number,
    balcony = false
  ) => {
    const x1 = cx - w / 2;
    const x2 = cx + w / 2;
    const yt1 = cy - h / 2 - skewY;
    const yt2 = cy - h / 2 + skewY;
    const yb1 = cy + h / 2 - skewY * 0.5;
    const yb2 = cy + h / 2 + skewY * 0.5;

    // Outer frame (slightly unclosed, human reportage feel)
    push(buildPenStroke(x1, yt1, x2, yt2, rng, { width: 1.6, tStart, tEnd: tStart + 0.16 }));
    push(buildPenStroke(x2, yt2, x2, yb2, rng, { width: 1.55, tStart: tStart + 0.08, tEnd: tStart + 0.26 }));
    push(buildPenStroke(x1, yt1, x1, yb1, rng, { width: 1.55, tStart: tStart + 0.12, tEnd: tStart + 0.28 }));
    push(buildPenStroke(x1 - 5, yb1, x2 + 5, yb2, rng, { width: 1.7, tStart: tStart + 0.2, tEnd: tStart + 0.34 }));

    // Selective mullions (suggest panes instead of drawing a mechanical grid)
    push(buildPenStroke(cx, (yt1 + yt2) * 0.5 + 3, cx, (yb1 + yb2) * 0.5 - 3, rng, { width: 1.15, alpha: 0.8, tStart: tStart + 0.22, tEnd: tStart + 0.36, gapChance: 0.5 }));
    if (rng() < 0.78) {
      const midY = cy - h * 0.12;
      push(buildPenStroke(x1 + 4, midY - skewY * 0.6, x2 - 4, midY + skewY * 0.6, rng, { width: 1.0, alpha: 0.68, tStart: tStart + 0.24, tEnd: tStart + 0.36 }));
    }

    // Loose shutters flanking the opening
    const sw = w * 0.28;
    push(buildPenStroke(x1 - sw, yt1 + 3, x1 - sw, yb1 - 2, rng, { width: 1.25, alpha: 0.8, tStart: tStart + 0.28, tEnd: tStart + 0.4 }));
    push(buildPenStroke(x2 + sw, yt2 + 3, x2 + sw, yb2 - 2, rng, { width: 1.25, alpha: 0.8, tStart: tStart + 0.3, tEnd: tStart + 0.42 }));
    // Two brief shutter louvre ticks
    for (let k = 0; k < 2; k++) {
      const ly = yt1 + h * (0.28 + k * 0.36);
      push(buildPenStroke(x1 - sw + 3, ly, x1 - 3, ly, rng, { width: 0.9, alpha: 0.52, tStart: tStart + 0.32, tEnd: tStart + 0.44 }));
      push(buildPenStroke(x2 + 3, ly + skewY, x2 + sw - 3, ly + skewY, rng, { width: 0.9, alpha: 0.52, tStart: tStart + 0.34, tEnd: tStart + 0.45 }));
    }

    // Juliet wrought-iron balcony railing
    if (balcony) {
      const bTop = yb1 - h * 0.32;
      const bBot = yb1 + 3;
      push(buildPenStroke(x1 - 12, bTop - skewY * 0.4, x2 + 12, bTop + skewY * 0.4, rng, { width: 1.65, tStart: tStart + 0.3, tEnd: tStart + 0.48 }));
      push(buildPenStroke(x1 - 12, bTop - skewY * 0.4, x1 - 12, bBot, rng, { width: 1.35, tStart: tStart + 0.34, tEnd: tStart + 0.48 }));
      push(buildPenStroke(x2 + 12, bTop + skewY * 0.4, x2 + 12, bBot + skewY, rng, { width: 1.35, tStart: tStart + 0.36, tEnd: tStart + 0.5 }));
      const bars = 6;
      for (let b = 1; b < bars; b++) {
        const bx = x1 - 8 + ((x2 - x1 + 16) * b) / bars;
        push(buildPenStroke(bx, bTop + (b / bars) * skewY * 0.6, bx, bBot + (b / bars) * skewY * 0.6, rng, { width: 1.05, alpha: 0.78, tStart: tStart + 0.38, tEnd: tStart + 0.52 }));
      }
      // Subtle iron scroll circle in center
      push(buildPenEllipse(cx, (bTop + bBot) * 0.5 + skewY * 0.2, 10, 9, rng, { width: 1.05, alpha: 0.75, tStart: tStart + 0.42, tEnd: tStart + 0.54 }));
    }
  };

  // Top floor (2nd story) windows
  drawFrenchWindow(515, 366, 52, 86, -4, 4.95, true);
  drawFrenchWindow(655, 355, 56, 90, -4, 5.2, false);
  drawFrenchWindow(786, 344, 56, 92, -3, 5.45, true);
  drawFrenchWindow(957, 340, 62, 94, 0, 5.65, true); // hero center corner window
  drawFrenchWindow(1162, 348, 54, 90, 3, 5.88, true);
  drawFrenchWindow(1312, 362, 50, 84, 3.5, 6.1, false);

  // Lower floor (1st story above awning) windows
  drawFrenchWindow(515, 514, 52, 82, -3, 6.3, true);
  drawFrenchWindow(655, 504, 56, 86, -3, 6.5, true);
  drawFrenchWindow(786, 496, 56, 88, -2, 6.7, true);
  drawFrenchWindow(957, 496, 62, 90, 0, 6.88, true);
  drawFrenchWindow(1162, 502, 54, 86, 2.5, 7.08, false);
  drawFrenchWindow(1312, 514, 48, 80, 3, 7.25, true);

  // Subtle limestone ashlar block hints near corners (sparingly!)
  const ashlarY = [312, 348, 392, 464, 518, 558];
  ashlarY.forEach((ay, i) => {
    push(buildPenStroke(854, ay, 874, ay, rng, { width: 1.05, alpha: 0.45, tStart: 5.5 + i * 0.1, tEnd: 5.65 + i * 0.1 }));
    push(buildPenStroke(1042, ay, 1062, ay, rng, { width: 1.05, alpha: 0.45, tStart: 5.7 + i * 0.1, tEnd: 5.85 + i * 0.1 }));
  });

  // ── Ground Floor Café Storefront, Arched Doorway & Striped Awning ───────────
  // Awning top rail & scalloped valance
  const awningPoints: Point[] = [
    { x: 410, y: 582 },
    { x: 856, y: 570 },
    { x: 1058, y: 570 },
    { x: 1418, y: 590 },
  ];
  for (let i = 0; i < awningPoints.length - 1; i++) {
    push(
      buildPenStroke(
        awningPoints[i].x,
        awningPoints[i].y,
        awningPoints[i + 1].x,
        awningPoints[i + 1].y,
        rng,
        { width: 2.3, tStart: 6.75 + i * 0.18, tEnd: 7.05 + i * 0.18 }
      )
    );
  }
  // Sloped front lip of awning
  const lipL = { x: 382, y: 650 };
  const lipM1 = { x: 852, y: 642 };
  const lipM2 = { x: 1062, y: 642 };
  const lipR = { x: 1438, y: 656 };
  push(buildPenStroke(410, 582, lipL.x, lipL.y, rng, { width: 1.9, tStart: 7.0, tEnd: 7.18 }));
  push(buildPenStroke(1418, 590, lipR.x, lipR.y, rng, { width: 1.9, tStart: 7.15, tEnd: 7.3 }));
  push(buildPenStroke(856, 570, lipM1.x, lipM1.y, rng, { width: 1.75, tStart: 7.1, tEnd: 7.25 }));
  push(buildPenStroke(1058, 570, lipM2.x, lipM2.y, rng, { width: 1.75, tStart: 7.18, tEnd: 7.32 }));

  // Awning fabric ribs
  const drawAwningRibs = (t0: Point, t1: Point, b0: Point, b1: Point, count: number, ts: number) => {
    for (let i = 1; i < count; i++) {
      const u = i / count;
      const pTop = pLerp(t0, t1, u);
      const pBot = pLerp(b0, b1, u);
      push(buildPenStroke(pTop.x, pTop.y, pBot.x, pBot.y, rng, { width: 1.15, alpha: 0.72, tStart: ts + i * 0.03, tEnd: ts + i * 0.03 + 0.12, gapChance: 0.45 }));
    }
  };
  drawAwningRibs(awningPoints[0], awningPoints[1], lipL, lipM1, 10, 7.25);
  drawAwningRibs(awningPoints[1], awningPoints[2], lipM1, lipM2, 5, 7.45);
  drawAwningRibs(awningPoints[2], awningPoints[3], lipM2, lipR, 8, 7.58);

  // Scalloped bottom valance fringe
  const drawScallops = (b0: Point, b1: Point, count: number, ts: number) => {
    const pts: Point[] = [];
    for (let i = 0; i < count; i++) {
      const a = pLerp(b0, b1, i / count);
      const m = pLerp(b0, b1, (i + 0.5) / count);
      const c = pLerp(b0, b1, (i + 1) / count);
      pts.push(a);
      pts.push({ x: m.x, y: m.y + 18 + (rng() - 0.5) * 3 });
      pts.push(c);
    }
    push(buildPenCurve(pts, rng, { width: 1.7, tStart: ts, tEnd: ts + 0.42, allowGap: false }));
  };
  drawScallops(lipL, lipM1, 10, 7.35);
  drawScallops(lipM1, lipM2, 5, 7.55);
  drawScallops(lipM2, lipR, 8, 7.68);

  // Ground-floor café window frames & arched corner entrance
  // Left big café window
  pushPenRect(s, 452, 672, 178, 114, rng, { width: 1.9, tStart: 7.75, tEnd: 8.15 });
  push(buildPenStroke(541, 674, 541, 782, rng, { width: 1.35, alpha: 0.78, tStart: 7.9, tEnd: 8.1 }));
  pushPenRect(s, 658, 674, 160, 116, rng, { width: 1.9, tStart: 7.95, tEnd: 8.3 });
  push(buildPenStroke(738, 676, 738, 788, rng, { width: 1.35, alpha: 0.78, tStart: 8.1, tEnd: 8.28 }));

  // Corner arched doorway
  const doorL = 910;
  const doorR = 1004;
  push(buildPenStroke(doorL, 712, doorL, 804, rng, { width: 2.2, tStart: 8.15, tEnd: 8.4 }));
  push(buildPenStroke(doorR, 712, doorR, 806, rng, { width: 2.2, tStart: 8.22, tEnd: 8.46 }));
  push(buildPenEllipse(957, 712, 47, 36, rng, { startAngle: Math.PI, endAngle: Math.PI * 2, width: 2.2, tStart: 8.3, tEnd: 8.56 }));
  // Door center seam + handle dot
  push(buildPenStroke(957, 680, 957, 805, rng, { width: 1.3, alpha: 0.82, tStart: 8.42, tEnd: 8.62 }));
  push(buildPenStroke(910, 728, 1004, 728, rng, { width: 1.4, tStart: 8.45, tEnd: 8.65 }));

  // Right big café window
  pushPenRect(s, 1094, 674, 186, 116, rng, { width: 1.85, tStart: 8.38, tEnd: 8.75 });
  push(buildPenStroke(1188, 676, 1188, 786, rng, { width: 1.3, alpha: 0.76, tStart: 8.5, tEnd: 8.7 }));
  // Small side service window
  pushPenRect(s, 1312, 678, 92, 104, rng, { width: 1.7, tStart: 8.6, tEnd: 8.9 });

  // Brief glass diagonal reflection ticks
  const refl = [
    [474, 692, 502, 728],
    [486, 690, 514, 726],
    [682, 695, 708, 730],
    [1116, 694, 1142, 728],
  ];
  refl.forEach(([ax, ay, bx, by], idx) => {
    push(buildPenStroke(ax, ay, bx, by, rng, { width: 1.0, alpha: 0.42, tStart: 8.68 + idx * 0.06, tEnd: 8.8 + idx * 0.06 }));
  });

  // ── 8.8 – 10.6s: Distant receding street buildings (lighter line weight) ──
  // Left distant block
  push(buildPenStroke(405, 360, 212, 420, rng, { width: 1.4, alpha: 0.72, tStart: 8.85, tEnd: 9.2 }));
  push(buildPenStroke(212, 420, 212, 772, rng, { width: 1.35, alpha: 0.68, tStart: 9.0, tEnd: 9.35 }));
  push(buildPenStroke(304, 392, 304, 774, rng, { width: 1.2, alpha: 0.58, tStart: 9.15, tEnd: 9.48 }));
  push(buildPenStroke(405, 360, 355, 316, rng, { width: 1.25, alpha: 0.62, tStart: 9.2, tEnd: 9.45 }));
  push(buildPenStroke(355, 316, 232, 378, rng, { width: 1.25, alpha: 0.58, tStart: 9.3, tEnd: 9.55 }));
  // Suggested distant window ticks
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const wx = 248 + col * 86;
      const wy = 468 + row * 82 - col * 18;
      pushPenRect(s, wx, wy, 28, 42, rng, { width: 1.05, alpha: 0.52, tStart: 9.45 + row * 0.06, tEnd: 9.65 + row * 0.06, sides: [true, true, false, true] });
    }
  }

  // Right distant block
  push(buildPenStroke(1485, 398, 1790, 444, rng, { width: 1.35, alpha: 0.65, tStart: 9.65, tEnd: 10.0 }));
  push(buildPenStroke(1790, 444, 1790, 774, rng, { width: 1.25, alpha: 0.58, tStart: 9.85, tEnd: 10.2 }));
  push(buildPenStroke(1668, 426, 1668, 778, rng, { width: 1.15, alpha: 0.52, tStart: 9.95, tEnd: 10.25 }));
  for (let row = 0; row < 2; row++) {
    const wx = 1712;
    const wy = 516 + row * 94;
    pushPenRect(s, wx, wy, 32, 46, rng, { width: 1.0, alpha: 0.48, tStart: 10.1 + row * 0.1, tEnd: 10.35 + row * 0.1, sides: [true, true, false, true] });
  }

  // ── 10.6 – 13.0s: Bistro tables, bentwood chairs, chalkboard, lamp, bike ────
  const drawBistroSet = (tx: number, ty: number, ts: number, leftChair: boolean, rightChair: boolean) => {
    // Round marble tabletop ellipse
    push(buildPenEllipse(tx, ty, 38, 11, rng, { width: 1.9, tStart: ts, tEnd: ts + 0.22 }));
    // Center pedestal + tripod base
    push(buildPenStroke(tx, ty + 11, tx, ty + 62, rng, { width: 2.0, tStart: ts + 0.12, tEnd: ts + 0.26 }));
    push(buildPenStroke(tx, ty + 58, tx - 18, ty + 70, rng, { width: 1.7, tStart: ts + 0.18, tEnd: ts + 0.3 }));
    push(buildPenStroke(tx, ty + 58, tx + 18, ty + 70, rng, { width: 1.7, tStart: ts + 0.2, tEnd: ts + 0.32 }));
    // Tiny espresso cup silhouette
    push(buildPenStroke(tx - 10, ty - 1, tx - 10, ty - 10, rng, { width: 1.25, tStart: ts + 0.24, tEnd: ts + 0.34 }));
    push(buildPenStroke(tx - 1, ty - 1, tx - 1, ty - 10, rng, { width: 1.25, tStart: ts + 0.26, tEnd: ts + 0.35 }));
    push(buildPenStroke(tx - 13, ty - 1, tx + 2, ty - 1, rng, { width: 1.25, tStart: ts + 0.28, tEnd: ts + 0.36 }));

    const drawChair = (cx: number, facing: number, cts: number) => {
      // Curved bentwood backrest
      push(buildPenEllipse(cx - facing * 14, ty - 18, 11, 20, rng, { startAngle: Math.PI * 0.9, endAngle: Math.PI * 2.15, width: 1.55, tStart: cts, tEnd: cts + 0.2 }));
      // Seat
      push(buildPenStroke(cx - 18, ty + 18, cx + 16, ty + 18, rng, { width: 1.7, tStart: cts + 0.1, tEnd: cts + 0.24 }));
      // Thin legs
      push(buildPenStroke(cx - 15, ty + 18, cx - 18, ty + 68, rng, { width: 1.45, tStart: cts + 0.14, tEnd: cts + 0.28 }));
      push(buildPenStroke(cx + 12, ty + 18, cx + 16, ty + 68, rng, { width: 1.45, tStart: cts + 0.16, tEnd: cts + 0.3 }));
    };
    if (leftChair) drawChair(tx - 48, 1, ts + 0.18);
    if (rightChair) drawChair(tx + 48, -1, ts + 0.26);
  };

  drawBistroSet(532, 782, 10.6, true, true);
  drawBistroSet(712, 790, 10.95, true, true);
  drawBistroSet(1242, 790, 11.28, true, true);

  // Sidewalk A-frame chalkboard menu beside the arched door
  pushPenRect(s, 822, 742, 42, 56, rng, { width: 1.85, tStart: 11.55, tEnd: 11.88 });
  push(buildPenStroke(864, 744, 876, 800, rng, { width: 1.65, tStart: 11.72, tEnd: 11.9 }));
  push(buildPenStroke(824, 798, 820, 814, rng, { width: 1.65, tStart: 11.75, tEnd: 11.92 }));
  push(buildPenStroke(862, 798, 862, 814, rng, { width: 1.65, tStart: 11.78, tEnd: 11.94 }));
  // Squiggly chalk menu lines
  for (let i = 0; i < 4; i++) {
    push(buildPenStroke(829, 756 + i * 9, 855 - (i % 2) * 8, 756 + i * 9, rng, { width: 1.0, alpha: 0.72, tStart: 11.82 + i * 0.04, tEnd: 11.98 + i * 0.04 }));
  }

  // Hero fluted street lamppost & hanging hexagonal lantern
  const lx = GEO.lampX;
  push(buildPenStroke(lx - 4, GEO.lampBaseY, lx - 2, GEO.lampTopY, rng, { width: 2.3, tStart: 11.85, tEnd: 12.22 }));
  push(buildPenStroke(lx + 4, GEO.lampBaseY, lx + 2, GEO.lampTopY, rng, { width: 2.2, tStart: 11.92, tEnd: 12.26 }));
  // Ornate stepped base
  push(buildPenStroke(lx - 14, GEO.lampBaseY, lx + 14, GEO.lampBaseY, rng, { width: 2.4, tStart: 12.1, tEnd: 12.28 }));
  push(buildPenStroke(lx - 10, GEO.lampBaseY - 46, lx + 10, GEO.lampBaseY - 46, rng, { width: 2.1, tStart: 12.15, tEnd: 12.32 }));
  push(buildPenStroke(lx - 13, GEO.lampBaseY, lx - 9, GEO.lampBaseY - 46, rng, { width: 1.85, tStart: 12.18, tEnd: 12.34 }));
  push(buildPenStroke(lx + 13, GEO.lampBaseY, lx + 9, GEO.lampBaseY - 46, rng, { width: 1.85, tStart: 12.2, tEnd: 12.36 }));
  // Lantern glass cage & cap
  const ly = GEO.lanternY;
  push(buildPenStroke(lx - 18, ly + 20, lx + 18, ly + 20, rng, { width: 1.8, tStart: 12.22, tEnd: 12.38 }));
  push(buildPenStroke(lx - 24, ly - 16, lx + 24, ly - 16, rng, { width: 1.9, tStart: 12.26, tEnd: 12.42 }));
  push(buildPenStroke(lx - 18, ly + 20, lx - 24, ly - 16, rng, { width: 1.75, tStart: 12.28, tEnd: 12.44 }));
  push(buildPenStroke(lx + 18, ly + 20, lx + 24, ly - 16, rng, { width: 1.75, tStart: 12.3, tEnd: 12.45 }));
  push(buildPenStroke(lx, ly + 20, lx, ly - 16, rng, { width: 1.25, alpha: 0.78, tStart: 12.32, tEnd: 12.46 }));
  push(buildPenStroke(lx - 26, ly - 16, lx, ly - 38, rng, { width: 1.85, tStart: 12.34, tEnd: 12.48 }));
  push(buildPenStroke(lx + 26, ly - 16, lx, ly - 38, rng, { width: 1.85, tStart: 12.36, tEnd: 12.5 }));

  // Vintage roadster bicycle leaning beside the lamppost
  const bx1 = 1002, bx2 = 1084, byW = 842;
  push(buildPenEllipse(bx1, byW, 29, 29, rng, { width: 2.0, tStart: 12.4, tEnd: 12.66 }));
  push(buildPenEllipse(bx2, byW, 29, 29, rng, { width: 2.0, tStart: 12.48, tEnd: 12.74 }));
  // Sparse spokes (suggest motion/delicacy, never 32 CAD lines!)
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 4) + 0.2;
    push(buildPenStroke(bx1 - Math.cos(a) * 26, byW - Math.sin(a) * 26, bx1 + Math.cos(a) * 26, byW + Math.sin(a) * 26, rng, { width: 0.85, alpha: 0.42, tStart: 12.6, tEnd: 12.78 }));
    push(buildPenStroke(bx2 - Math.cos(a) * 26, byW - Math.sin(a) * 26, bx2 + Math.cos(a) * 26, byW + Math.sin(a) * 26, rng, { width: 0.85, alpha: 0.42, tStart: 12.65, tEnd: 12.82 }));
  }
  // Frame diamond
  push(buildPenStroke(bx1, byW, bx1 + 36, byW - 2, rng, { width: 1.75, tStart: 12.62, tEnd: 12.8 }));
  push(buildPenStroke(bx1, byW, bx1 + 26, byW - 38, rng, { width: 1.75, tStart: 12.65, tEnd: 12.82 }));
  push(buildPenStroke(bx1 + 36, byW - 2, bx1 + 26, byW - 38, rng, { width: 1.75, tStart: 12.68, tEnd: 12.85 }));
  push(buildPenStroke(bx1 + 26, byW - 38, bx2 - 12, byW - 40, rng, { width: 1.75, tStart: 12.7, tEnd: 12.86 }));
  push(buildPenStroke(bx1 + 36, byW - 2, bx2 - 12, byW - 40, rng, { width: 1.75, tStart: 12.72, tEnd: 12.88 }));
  push(buildPenStroke(bx2, byW, bx2 - 15, byW - 54, rng, { width: 1.8, tStart: 12.74, tEnd: 12.92 }));
  // Curved handlebars & saddle
  push(buildPenCurve([{ x: bx2 - 26, y: byW - 56 }, { x: bx2 - 14, y: byW - 58 }, { x: bx2 - 4, y: byW - 49 }], rng, { width: 1.8, tStart: 12.8, tEnd: 12.96 }));
  push(buildPenStroke(bx1 + 17, byW - 44, bx1 + 34, byW - 45, rng, { width: 2.3, tStart: 12.82, tEnd: 12.98 }));

  // ── 13.0 – 14.8s: Hero Plane Tree trunk, limbs & scalloped foliage outline ──
  const tx = GEO.treeBaseX;
  const ty = GEO.treeBaseY;
  push(buildPenCurve([{ x: tx - 30, y: ty }, { x: tx - 22, y: 690 }, { x: tx - 18, y: 540 }, { x: tx - 48, y: 420 }], rng, { width: 2.5, tStart: 13.0, tEnd: 13.5 }));
  push(buildPenCurve([{ x: tx + 32, y: ty }, { x: tx + 24, y: 695 }, { x: tx + 22, y: 548 }, { x: tx + 62, y: 424 }], rng, { width: 2.45, tStart: 13.1, tEnd: 13.58 }));
  // Subtle bark plate hints
  for (let i = 0; i < 6; i++) {
    const by = 570 + i * 38;
    push(buildPenStroke(tx - 12 + (i % 2) * 16, by, tx - 8 + (i % 2) * 16, by + 18, rng, { width: 1.1, alpha: 0.56, tStart: 13.3 + i * 0.05, tEnd: 13.55 + i * 0.05 }));
  }
  // Scalloped outline fragments ONLY on outer edge of foliage canopy (never solid closed circles!)
  TREE_CLUSTERS.forEach((cl, ci) => {
    const frags = 3;
    for (let f = 0; f < frags; f++) {
      const a0 = range(rng, 0, Math.PI * 2);
      const pts: Point[] = [];
      const steps = 6;
      for (let k = 0; k <= steps; k++) {
        const a = a0 + (k / steps) * range(rng, 0.85, 1.35);
        const scall = 1 + Math.sin(k * 2.1) * 0.09 + (rng() - 0.5) * 0.07;
        pts.push({
          x: cl.cx + Math.cos(a) * cl.rx * scall,
          y: cl.cy + Math.sin(a) * cl.ry * scall,
        });
      }
      push(buildPenCurve(pts, rng, { width: 1.5, alpha: 0.82, tStart: 13.55 + ci * 0.14 + f * 0.05, tEnd: 14.05 + ci * 0.14 + f * 0.05, gapChance: 0.45 }));
    }
  });

  // ── 14.7 – 15.6s: Sidewalk curb, cobblestones & foreground coffee cup ─────
  // Sweeping curb line curving around corner
  push(
    buildPenCurve(
      [
        { x: 185, y: 836 },
        { x: 560, y: 866 },
        { x: 938, y: 882 },
        { x: 1265, y: 862 },
        { x: 1845, y: 830 },
      ],
      rng,
      { width: 2.15, tStart: 14.65, tEnd: 15.05 }
    )
  );
  push(
    buildPenCurve(
      [
        { x: 195, y: 850 },
        { x: 560, y: 880 },
        { x: 938, y: 896 },
        { x: 1265, y: 876 },
        { x: 1835, y: 842 },
      ],
      rng,
      { width: 1.35, alpha: 0.72, tStart: 14.78, tEnd: 15.12 }
    )
  );
  // Sparse cobblestone arc marks suggesting paving without noise clutter
  for (let i = 0; i < 42; i++) {
    const cx = range(rng, 255, 1730);
    const cy = range(rng, 888, 976);
    const cw = range(rng, 18, 44);
    push(
      buildPenStroke(cx, cy, cx + cw, cy + range(rng, -2.5, 2.5), rng, {
        width: range(rng, 0.9, 1.35),
        alpha: range(rng, 0.34, 0.62),
        tStart: 14.88 + i * 0.012,
        tEnd: 15.12 + i * 0.012,
        allowGap: false,
      })
    );
  }

  // Quiet foreground sketchbook diary touch: espresso cup, saucer & croissant on lower-left margin edge
  const cupX = 278;
  const cupY = 958;
  push(buildPenEllipse(cupX, cupY + 12, 46, 13, rng, { width: 1.75, alpha: 0.78, tStart: 15.1, tEnd: 15.32 }));
  push(buildPenEllipse(cupX, cupY - 12, 26, 7.5, rng, { width: 1.7, alpha: 0.82, tStart: 15.18, tEnd: 15.36 }));
  push(buildPenCurve([{ x: cupX - 26, y: cupY - 11 }, { x: cupX - 21, y: cupY + 10 }, { x: cupX + 21, y: cupY + 10 }, { x: cupX + 26, y: cupY - 11 }], rng, { width: 1.75, alpha: 0.82, tStart: 15.22, tEnd: 15.44 }));
  push(buildPenEllipse(cupX + 27, cupY, 8, 9, rng, { startAngle: -1.1, endAngle: 1.2, width: 1.6, alpha: 0.8, tStart: 15.34, tEnd: 15.48 }));
  // Small spoon resting on saucer
  push(buildPenStroke(cupX + 12, cupY + 16, cupX + 52, cupY + 12, rng, { width: 1.3, alpha: 0.72, tStart: 15.38, tEnd: 15.52 }));
  // Little croissant crescent
  push(buildPenCurve([{ x: 344, y: 974 }, { x: 368, y: 952 }, { x: 404, y: 956 }, { x: 422, y: 974 }, { x: 392, y: 968 }, { x: 366, y: 969 }, { x: 344, y: 974 }], rng, { width: 1.45, alpha: 0.74, tStart: 15.35, tEnd: 15.58 }));

  return s;
}

interface TimePalette {
  name: string;
  skyTop: string;
  skyBot: string;
  cloudTint: string;
  wallLit: string;
  wallMid: string;
  wallShade: string;
  roof: string;
  awningStripeA: string;
  awningStripeB: string;
  windowGlass: string;
  windowGlow: string;
  leafBase: string;
  leafLit: string;
  leafShade: string;
  trunk: string;
  cobble: string;
  sidewalk: string;
  shadowTint: string;
  shadowAlpha: number;
  sprayColor: string;
  distantTint: string;
  lanternGlow: string;
  nightMode?: boolean;
  goldenMode?: boolean;
  noonMode?: boolean;
}

const PALETTES: [TimePalette, TimePalette, TimePalette, TimePalette] = [
  // I. Morning (07:15) — cool mist, cerulean sky, soft limestone, sage plane tree
  {
    name: 'morning',
    skyTop: '#8db2cf',
    skyBot: '#c6d8e6',
    cloudTint: '#a8b7c9',
    wallLit: '#dfd1b6',
    wallMid: '#d5c4a3',
    wallShade: shadowMix('#d1bfa0', 0.36),
    roof: '#838ea0',
    awningStripeA: '#ca7c69',
    awningStripeB: '#ebe0cd',
    windowGlass: '#7f93a8',
    windowGlow: '#f2dc9b',
    leafBase: '#a8ba81',
    leafLit: '#94b15d',
    leafShade: shadowMix('#6c8b4e', 0.32),
    trunk: '#8f8476',
    cobble: '#b8b2a9',
    sidewalk: '#d4cab9',
    shadowTint: '#625878',
    shadowAlpha: 0.24,
    sprayColor: '#8faec9',
    distantTint: hazeMix('#c9beb0', 0.56),
    lanternGlow: '#f2d98d',
  },
  // II. Noon (12:30) — bright crisp summer sun, vivid terracotta awning, sharp violet shadows
  {
    name: 'noon',
    skyTop: '#7ea6cc',
    skyBot: '#bfd8ea',
    cloudTint: '#a4b7cb',
    wallLit: '#ebd5a3',
    wallMid: '#dfc690',
    wallShade: shadowMix('#d5bc89', 0.44),
    roof: '#7c879b',
    awningStripeA: '#c4543c',
    awningStripeB: '#f2e8d6',
    windowGlass: '#5f7690',
    windowGlow: '#fae0a2',
    leafBase: '#97b25f',
    leafLit: '#86ab44',
    leafShade: shadowMix('#52743c', 0.42),
    trunk: '#8c7a67',
    cobble: '#afa8a2',
    sidewalk: '#d8cca9',
    shadowTint: '#524669',
    shadowAlpha: 0.36,
    sprayColor: '#c4573e',
    distantTint: hazeMix('#c8c1b5', 0.5),
    lanternGlow: '#f6d884',
    noonMode: true,
  },
  // III. Golden Hour (17:40) — apricot sky, amber sienna walls, deep indigo-violet long shadows
  {
    name: 'golden',
    skyTop: '#c48382',
    skyBot: '#edc086',
    cloudTint: '#d6998a',
    wallLit: '#e8ad6c',
    wallMid: '#d58c56',
    wallShade: shadowMix('#a46c5c', 0.54, '#4c3f66'),
    roof: '#6b657e',
    awningStripeA: '#b44536',
    awningStripeB: '#e8caa0',
    windowGlass: '#685978',
    windowGlow: '#ffcf6b',
    leafBase: '#b99c4e',
    leafLit: '#d8a63c',
    leafShade: shadowMix('#87623a', 0.48, '#4e4163'),
    trunk: '#756054',
    cobble: '#9e8886',
    sidewalk: '#c7a485',
    shadowTint: '#483b64',
    shadowAlpha: 0.44,
    sprayColor: '#cf7d46',
    distantTint: hazeMix('#c29f95', 0.52, '#d4b5a6'),
    lanternGlow: '#ffcb57',
    goldenMode: true,
  },
  // IV. Night Rain (21:20) — Prussian violet wash, wet cobbles, warm glowing paper reserves
  {
    name: 'night',
    skyTop: '#2f3854',
    skyBot: '#4c5a7e',
    cloudTint: '#363f5b',
    wallLit: '#6c7289',
    wallMid: '#585f78',
    wallShade: '#3d425a',
    roof: '#2f354b',
    awningStripeA: '#6c3b3d',
    awningStripeB: '#857d8a',
    windowGlass: '#32394e',
    windowGlow: '#f2bd52',
    leafBase: '#455754',
    leafLit: '#546b5c',
    leafShade: '#2e3844',
    trunk: '#433e47',
    cobble: '#3b4158',
    sidewalk: '#4c5168',
    shadowTint: '#25283d',
    shadowAlpha: 0.5,
    sprayColor: '#485678',
    distantTint: '#49506b',
    lanternGlow: '#f7c552',
    nightMode: true,
  },
];

// Paint one complete misregistered watercolour wash plate onto a white canvas
function paintWashPlate(pal: TimePalette, seed: number): HTMLCanvasElement {
  const rng = createRng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // ── 1. Soft sky washes fading upward (clouds left as bright paper reserves!) ─
  paintWashRect(ctx, 130, 108, 1780, 520, pal.skyTop, rng, {
    alpha: pal.nightMode ? 0.82 : 0.48,
    layers: 2,
    offsetX: 0,
    offsetY: 0,
    jitter: 12,
    edgeAlpha: 0.08,
    gradientTo: pal.skyBot,
    gradientAngle: Math.PI * 0.5,
  });

  // Soft extra sky glaze on lower horizon for atmospheric depth
  paintWashPoly(
    ctx,
    [
      { x: 145, y: 245 },
      { x: 1890, y: 255 },
      { x: 1890, y: 740 },
      { x: 145, y: 740 },
    ],
    pal.skyBot,
    rng,
    { alpha: pal.nightMode ? 0.62 : 0.34, layers: 2, jitter: 10, edgeAlpha: 0.0 }
  );

  // Cloud paper-reserves (knocked white softly with tinted cloud belly underneath!)
  if (!pal.nightMode) {
    const clouds = [
      { cx: 345, cy: 205, rx: 118, ry: 34 },
      { cx: 1190, cy: 175, rx: 138, ry: 32 },
      { cx: 1525, cy: 222, rx: 92, ry: 26 },
    ];
    clouds.forEach((c) => {
      paintDab(ctx, c.cx, c.cy, c.rx, c.ry, -0.04, '#ffffff', 0.86, rng, 'source-over');
      paintDab(ctx, c.cx + 12, c.cy + c.ry * 0.52, c.rx * 0.86, c.ry * 0.45, 0.02, pal.cloudTint, 0.24, rng, 'multiply');
    });
  }

  // ── 2. Distant receding street blocks (mixed ~50% with haze) ────────────────
  paintWashPoly(
    ctx,
    [
      { x: 212, y: 420 },
      { x: 405, y: 360 },
      { x: 405, y: 782 },
      { x: 212, y: 772 },
    ],
    pal.distantTint,
    rng,
    { alpha: pal.nightMode ? 0.72 : 0.46, offsetX: -2, offsetY: 2, edgeAlpha: 0.22 }
  );
  paintWashPoly(
    ctx,
    [
      { x: 1485, y: 398 },
      { x: 1790, y: 444 },
      { x: 1790, y: 774 },
      { x: 1485, y: 786 },
    ],
    pal.distantTint,
    rng,
    { alpha: pal.nightMode ? 0.72 : 0.42, offsetX: 2.5, offsetY: 1.5, edgeAlpha: 0.22 }
  );

  // ── 3. Hero corner café walls (misregistered 2–3 px from sepia ink!) ────────
  // Left wall (sunlit side in Morning, Noon & Golden Hour!)
  paintWashPoly(
    ctx,
    [GEO.leftTL, GEO.leftTR, GEO.leftBR, GEO.leftBL],
    pal.wallLit,
    rng,
    { alpha: pal.nightMode ? 0.76 : 0.62, offsetX: -2.4, offsetY: 2.0, layers: 2, edgeAlpha: 0.34, gradientTo: pal.wallMid, gradientAngle: 0.1 }
  );
  // Corner chamfer bay
  paintWashPoly(
    ctx,
    [GEO.midTL, GEO.midTR, GEO.midBR, GEO.midBL],
    pal.wallMid,
    rng,
    { alpha: pal.nightMode ? 0.78 : 0.58, offsetX: 1.6, offsetY: 2.2, layers: 2, edgeAlpha: 0.3 }
  );
  // Right wall (cool violet-mixed shadow side!)
  paintWashPoly(
    ctx,
    [GEO.rightTL, GEO.rightTR, GEO.rightBR, GEO.rightBL],
    pal.wallShade,
    rng,
    { alpha: pal.nightMode ? 0.84 : 0.64, offsetX: 2.8, offsetY: 1.8, layers: 2, edgeAlpha: 0.36 }
  );

  // Mansard zinc roof wash
  paintWashPoly(
    ctx,
    [GEO.roofLTop, GEO.roofM1Top, GEO.roofM2Top, GEO.roofRTop, GEO.rightTR, GEO.midTR, GEO.midTL, GEO.leftTL],
    pal.roof,
    rng,
    { alpha: pal.nightMode ? 0.86 : 0.64, offsetX: -1.5, offsetY: -2.2, layers: 2, edgeAlpha: 0.38 }
  );

  // Chimneys wash
  paintWashRect(ctx, 515, 162, 46, 66, pal.wallMid, rng, { alpha: 0.56, offsetX: 2, offsetY: -1.5, edgeAlpha: 0.32 });
  paintWashRect(ctx, 1308, 178, 50, 68, pal.wallShade, rng, { alpha: 0.58, offsetX: 2, offsetY: -1.5, edgeAlpha: 0.32 });

  // Windows washes (cool blue-grey glass normally, glowing golden reserves in Night!)
  const upperWins = [
    { x: 489, y: 323, w: 52, h: 86, lit: false },
    { x: 627, y: 310, w: 56, h: 90, lit: Boolean(pal.nightMode) }, // cozy glowing upstairs room at night!
    { x: 758, y: 298, w: 56, h: 92, lit: false },
    { x: 926, y: 293, w: 62, h: 94, lit: false },
    { x: 1135, y: 303, w: 54, h: 90, lit: false },
    { x: 1287, y: 320, w: 50, h: 84, lit: false },
    { x: 489, y: 473, w: 52, h: 82, lit: false },
    { x: 627, y: 461, w: 56, h: 86, lit: false },
    { x: 758, y: 452, w: 56, h: 88, lit: false },
    { x: 926, y: 451, w: 62, h: 90, lit: Boolean(pal.goldenMode) },
    { x: 1135, y: 459, w: 54, h: 86, lit: false },
    { x: 1288, y: 474, w: 48, h: 80, lit: false },
  ];
  upperWins.forEach((w) => {
    if (w.lit && pal.nightMode) {
      // Clear warm paper reserve then glaze golden lamplight inside!
      paintDab(ctx, w.x + w.w * 0.5, w.y + w.h * 0.5, w.w * 0.72, w.h * 0.65, 0, '#fff7dc', 0.9, rng, 'source-over');
      paintWashRect(ctx, w.x, w.y, w.w, w.h, pal.windowGlow, rng, { alpha: 0.78, offsetX: 0.8, offsetY: 1, edgeAlpha: 0.25 });
    } else {
      paintWashRect(ctx, w.x, w.y, w.w, w.h, w.lit ? pal.windowGlow : pal.windowGlass, rng, {
        alpha: pal.nightMode ? 0.82 : 0.44,
        offsetX: range(rng, 1.2, 2.5),
        offsetY: range(rng, 1.0, 2.4),
        edgeAlpha: 0.28,
      });
    }
  });

  // ── 4. Ground-floor glowing café windows & arched door ──────────────────────
  const cafeWins = [
    { x: 452, y: 672, w: 178, h: 114 },
    { x: 658, y: 674, w: 160, h: 116 },
    { x: 910, y: 682, w: 94, h: 122 },
    { x: 1094, y: 674, w: 186, h: 116 },
    { x: 1312, y: 678, w: 92, h: 104 },
  ];
  cafeWins.forEach((cw) => {
    if (pal.nightMode || pal.goldenMode) {
      // Paper-white reserve knocked out so the café glows vividly from inside!
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = pal.nightMode ? '#fff3cc' : '#fff6de';
      ctx.fillRect(cw.x + 2, cw.y + 2, cw.w - 4, cw.h - 4);
      ctx.restore();
      paintWashRect(ctx, cw.x, cw.y, cw.w, cw.h, pal.windowGlow, rng, {
        alpha: pal.nightMode ? 0.72 : 0.36,
        offsetX: 1.5,
        offsetY: 1.5,
        edgeAlpha: 0.24,
        gradientTo: pal.nightMode ? '#db8e38' : '#e6a85c',
      });
    } else {
      paintWashRect(ctx, cw.x, cw.y, cw.w, cw.h, pal.windowGlass, rng, {
        alpha: 0.48,
        offsetX: 1.8,
        offsetY: 1.5,
        edgeAlpha: 0.26,
      });
      // Soft golden hint inside morning/noon doorway
      paintWashRect(ctx, cw.x + 8, cw.y + 12, cw.w - 16, cw.h - 24, pal.windowGlow, rng, {
        alpha: 0.16,
        layers: 1,
        edgeAlpha: 0,
      });
    }
  });

  // ── 5. Striped Scalloped Café Awning (signature colour anchor!) ──────────────
  const paintAwningStripes = (t0: Point, t1: Point, b0: Point, b1: Point, count: number) => {
    for (let i = 0; i < count; i++) {
      const u0 = i / count;
      const u1 = (i + 1) / count;
      const p0 = pLerp(t0, t1, u0);
      const p1 = pLerp(t0, t1, u1);
      const p2 = pLerp(b0, b1, u1);
      const p3 = pLerp(b0, b1, u0);
      const col = i % 2 === 0 ? pal.awningStripeA : pal.awningStripeB;
      paintWashPoly(
        ctx,
        [p0, p1, { x: p2.x, y: p2.y + 16 }, { x: p3.x, y: p3.y + 16 }],
        col,
        rng,
        { alpha: i % 2 === 0 ? (pal.nightMode ? 0.78 : 0.74) : 0.24, layers: 2, offsetX: -1.6, offsetY: 1.8, jitter: 1.8, edgeAlpha: 0.28 }
      );
    }
  };
  paintAwningStripes({ x: 410, y: 582 }, { x: 856, y: 570 }, { x: 382, y: 650 }, { x: 852, y: 642 }, 10);
  paintAwningStripes({ x: 856, y: 570 }, { x: 1058, y: 570 }, { x: 852, y: 642 }, { x: 1062, y: 642 }, 5);
  paintAwningStripes({ x: 1058, y: 570 }, { x: 1418, y: 590 }, { x: 1062, y: 642 }, { x: 1438, y: 656 }, 8);

  // ── 6. Sidewalk, curb & cobblestones + warm reflections in Night Rain ───────
  paintWashPoly(
    ctx,
    [
      { x: 170, y: 780 },
      { x: 860, y: 804 },
      { x: 1054, y: 808 },
      { x: 1860, y: 774 },
      { x: 1860, y: 842 },
      { x: 938, y: 890 },
      { x: 170, y: 844 },
    ],
    pal.sidewalk,
    rng,
    { alpha: pal.nightMode ? 0.78 : 0.44, layers: 2, jitter: 4.5, edgeAlpha: 0.28 }
  );

  paintWashPoly(
    ctx,
    [
      { x: 160, y: 844 },
      { x: 938, y: 890 },
      { x: 1875, y: 838 },
      { x: 1875, y: 985 },
      { x: 160, y: 985 },
    ],
    pal.cobble,
    rng,
    { alpha: pal.nightMode ? 0.86 : 0.48, layers: 2, jitter: 5.5, edgeAlpha: 0.22, gradientTo: mixHex(pal.cobble, pal.shadowTint, 0.25), gradientAngle: Math.PI * 0.5 }
  );

  // Wet rain golden reflections on cobbles in Act IV Night Rain!
  if (pal.nightMode) {
    const reflSpots = [
      { x: 540, y: 865, w: 150, h: 95 },
      { x: 740, y: 874, w: 140, h: 90 },
      { x: 955, y: 882, w: 96, h: 98 },
      { x: 1120, y: 885, w: 118, h: 96 },
      { x: 1186, y: 868, w: 120, h: 80 },
    ];
    reflSpots.forEach((rf) => {
      for (let k = 0; k < 5; k++) {
        paintDab(
          ctx,
          rf.x + range(rng, -rf.w * 0.24, rf.w * 0.24),
          rf.y + k * 17,
          rf.w * range(rng, 0.28, 0.52),
          range(rng, 4.5, 9),
          0,
          pal.lanternGlow,
          range(rng, 0.3, 0.55),
          rng,
          'source-over'
        );
      }
    });
  }

  // ── 7. Time-of-day Cast Shadows (cool violet-mixed!) ────────────────────────
  if (pal.noonMode) {
    // Crisp midday awning drop shadow + leaning bicycle & lamppost shadows
    paintWashPoly(
      ctx,
      [
        { x: 420, y: 654 },
        { x: 1420, y: 660 },
        { x: 1445, y: 746 },
        { x: 440, y: 738 },
      ],
      pal.shadowTint,
      rng,
      { alpha: pal.shadowAlpha * 0.9, layers: 1, edgeAlpha: 0.16 }
    );
    // Sidewalk table shadows tilting slightly right
    [532, 712, 1242].forEach((tx) => {
      paintDab(ctx, tx + 22, 856, 46, 11, 0.08, pal.shadowTint, pal.shadowAlpha * 0.85, rng, 'multiply');
    });
  } else if (pal.goldenMode) {
    // Long dramatic late-afternoon shadows stretching across the street rightward!
    paintWashPoly(
      ctx,
      [
        { x: 430, y: 654 },
        { x: 1430, y: 658 },
        { x: 1620, y: 804 },
        { x: 580, y: 792 },
      ],
      pal.shadowTint,
      rng,
      { alpha: pal.shadowAlpha * 0.65, layers: 1, edgeAlpha: 0.18 }
    );
    [532, 712, 1242].forEach((tx) => {
      paintWashPoly(
        ctx,
        [
          { x: tx - 14, y: 850 },
          { x: tx + 18, y: 850 },
          { x: tx + 195, y: 904 },
          { x: tx + 115, y: 912 },
        ],
        pal.shadowTint,
        rng,
        { alpha: pal.shadowAlpha * 0.56, layers: 1, edgeAlpha: 0.12 }
      );
    });
  } else if (!pal.nightMode) {
    // Soft morning mist shadow tucked directly under the awning
    paintWashPoly(
      ctx,
      [
        { x: 424, y: 652 },
        { x: 1412, y: 656 },
        { x: 1416, y: 702 },
        { x: 428, y: 696 },
      ],
      pal.shadowTint,
      rng,
      { alpha: pal.shadowAlpha * 0.65, layers: 1, edgeAlpha: 0.1 }
    );
  }

  // Chalkboard slate wash
  paintWashRect(ctx, 823, 743, 40, 54, '#3e4246', rng, { alpha: 0.72, offsetX: 1, offsetY: 1, edgeAlpha: 0.18 });

  // ── 8. Hero Plane Tree: pale base → light & shadow masses → leaf dabs + holes
  // Trunk wash
  paintWashPoly(
    ctx,
    [
      { x: GEO.treeBaseX - 28, y: GEO.treeBaseY },
      { x: GEO.treeBaseX + 30, y: GEO.treeBaseY },
      { x: GEO.treeBaseX + 22, y: 510 },
      { x: GEO.treeBaseX - 18, y: 510 },
    ],
    pal.trunk,
    rng,
    { alpha: pal.nightMode ? 0.85 : 0.66, offsetX: 2.2, offsetY: 0, edgeAlpha: 0.34 }
  );

  // Layer A: pale base wash across canopy
  TREE_CLUSTERS.forEach((cl) => {
    paintDab(ctx, cl.cx + 2, cl.cy + 2, cl.rx * 0.96, cl.ry * 0.94, range(rng, -0.2, 0.2), pal.leafBase, pal.nightMode ? 0.72 : 0.42, rng, 'multiply');
  });
  // Layer B: directional light & violet-mixed shadow masses
  TREE_CLUSTERS.forEach((cl) => {
    paintDab(ctx, cl.cx - cl.rx * 0.22, cl.cy - cl.ry * 0.2, cl.rx * 0.72, cl.ry * 0.64, -0.15, pal.leafLit, pal.nightMode ? 0.56 : 0.44, rng, 'multiply');
    paintDab(ctx, cl.cx + cl.rx * 0.22, cl.cy + cl.ry * 0.24, cl.rx * 0.74, cl.ry * 0.62, 0.18, pal.leafShade, pal.nightMode ? 0.72 : 0.42, rng, 'multiply');
  });
  // Layer C: leaf-sized dabs coloured by light direction
  TREE_CLUSTERS.forEach((cl) => {
    for (let i = 0; i < 32; i++) {
      const a = range(rng, 0, Math.PI * 2);
      const rad = Math.sqrt(rng()) * 1.02;
      const dx = cl.cx + Math.cos(a) * cl.rx * rad;
      const dy = cl.cy + Math.sin(a) * cl.ry * rad;
      const isLit = Math.cos(a + 0.65) < 0.0;
      const col = isLit ? pal.leafLit : pal.leafShade;
      paintDab(ctx, dx, dy, range(rng, 9, 20), range(rng, 5, 11), range(rng, 0, Math.PI), col, pal.nightMode ? 0.48 : 0.36, rng, 'multiply');
    }
    // White sky-hole reserves peeking near canopy rim
    for (let h = 0; h < 6; h++) {
      const a = range(rng, 0, Math.PI * 2);
      const rad = range(rng, 0.55, 0.92);
      paintDab(
        ctx,
        cl.cx + Math.cos(a) * cl.rx * rad,
        cl.cy + Math.sin(a) * cl.ry * rad,
        range(rng, 7, 15),
        range(rng, 5, 10),
        range(rng, 0, Math.PI),
        pal.nightMode ? pal.skyBot : '#ffffff',
        pal.nightMode ? 0.48 : 0.85,
        rng,
        'source-over'
      );
    }
  });

  // ── 9. Glowing Street Lantern reserve halo (especially dramatic in Night!) ──
  if (pal.nightMode || pal.goldenMode) {
    const rad = pal.nightMode ? 128 : 54;
    const g = ctx.createRadialGradient(GEO.lanternX, GEO.lanternY, 4, GEO.lanternX, GEO.lanternY, rad);
    if (pal.nightMode) {
      g.addColorStop(0, 'rgba(255, 244, 198, 0.96)');
      g.addColorStop(0.26, 'rgba(247, 198, 86, 0.72)');
      g.addColorStop(0.58, 'rgba(235, 172, 72, 0.24)');
      g.addColorStop(1, 'rgba(235, 172, 72, 0)');
    } else {
      g.addColorStop(0, 'rgba(255, 232, 155, 0.65)');
      g.addColorStop(1, 'rgba(255, 210, 120, 0)');
    }
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(GEO.lanternX, GEO.lanternY, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Light warm coffee wash inside foreground espresso cup
  paintDab(ctx, 278, 946, 20, 5.5, 0, '#6a4630', 0.56, rng, 'multiply');
  paintDab(ctx, 384, 962, 34, 10, 0.05, '#cf944f', 0.46, rng, 'multiply');

  // Scattered fallen leaves on golden-hour cobblestones
  if (pal.goldenMode) {
    for (let i = 0; i < 36; i++) {
      const lx = range(rng, 440, 1720);
      const ly = range(rng, 836, 962);
      const col = rng() < 0.55 ? '#c76c34' : '#d89b3b';
      paintDab(ctx, lx, ly, range(rng, 5, 10), range(rng, 2.5, 5), range(rng, 0, Math.PI), col, 0.62, rng, 'multiply');
    }
  }

  // ── 10. Cold-press granulation & frayed organic sketchbook page edges ───────
  applyGranulationAndEdgeFray(ctx, PAGE_W, PAGE_H, rng, pal.sprayColor, seed + 303);

  return canvas;
}

// Bake the entire deterministic urban-sketch café once on mount
export function bakeFullScene(): BakedScene {
  const paperCanvas = generatePaperCanvas(PAGE_W, PAGE_H, 42);
  const inkRng = createRng(20261014);
  const strokes = buildArchitecturalStrokes(inkRng);
  const ink = bakeInkTexture(PAGE_W, PAGE_H, strokes, INK_MAX_TIME);

  const washCanvases: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] = [
    paintWashPlate(PALETTES[0], 1101),
    paintWashPlate(PALETTES[1], 2202),
    paintWashPlate(PALETTES[2], 3303),
    paintWashPlate(PALETTES[3], 4404),
  ];

  // Bake 4 noisy organic colour-arrival distance fields anchored to story events!
  const arrivalW = 512;
  const arrivalH = 288;
  const arrivalData = bakeArrivalTexture(
    arrivalW,
    arrivalH,
    [
      // Act I Morning: blooms outward from the café doorway & espresso steam + sky corner
      [
        { x: GEO.doorX, y: GEO.doorY - 60, delay: 0.0, radius: 1380 },
        { x: 640, y: 260, delay: 0.22, radius: 1450 },
      ],
      // Act II Noon: crisp sun pours from upper-left & awning terrace
      [
        { x: 380, y: 180, delay: 0.0, radius: 1950 },
        { x: 760, y: 615, delay: 0.14, radius: 1550 },
      ],
      // Act III Golden Hour: bursts westward from left-edge sunset gust across façade
      [
        { x: 220, y: 420, delay: 0.0, radius: 1980 },
        { x: 1560, y: 360, delay: 0.28, radius: 1400 },
      ],
      // Act IV Night Rain: multiple falling rain-dot blooms sweeping top margin downward
      [
        { x: 520, y: 110, delay: 0.0, radius: 1350 },
        { x: 1180, y: 120, delay: 0.08, radius: 1350 },
        { x: 1620, y: 140, delay: 0.14, radius: 1350 },
        { x: 960, y: 860, delay: 0.26, radius: 1200 },
      ],
    ],
    707
  );

  return {
    paperCanvas,
    ink,
    washCanvases,
    arrivalData,
    arrivalW,
    arrivalH,
    treeLeafCenters: TREE_CLUSTERS.map((c) => ({ x: c.cx, y: c.cy, r: (c.rx + c.ry) * 0.5 })),
  };
}

export { GEO };
