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
  type PenStroke,
  type Point,
} from './penEngine';
import { createRng, hazeMix, mixHex, range, shadowMix, type RNG } from './rng';
import { type BakedScene, PAGE_H, PAGE_W } from './scenePainter';

// Quai de Brume — Harbour Morning & the One Red Sailboat
// Completely different colour grammar from Rue des Tilleuls:
//   Ink-only world with one vermilion-red sailboat (rendered dynamically at 12 fps),
//   followed by cool cerulean & sandy limestone morning harbour wash blooming from the bow wake!

export const HARBOUR_INK_MAX_TIME = 15.2;

export const HARBOUR_GEO = {
  horizonY: 548,
  lighthouseX: 1365,
  lighthouseBaseY: 604,
  lighthouseTopY: 318,
  quayY: 688,
  pierEndX: 1475,
  buoyX: 1598,
  buoyY: 668,
};

function buildHarbourStrokes(rng: RNG): PenStroke[] {
  const s: PenStroke[] = [];
  const push = (st: PenStroke) => s.push(st);

  // ── 0.0 – 1.8s: Calm sea horizon & distant headland contour ────────────────
  push(buildPenStroke(155, HARBOUR_GEO.horizonY, 1890, HARBOUR_GEO.horizonY - 4, rng, { width: 1.55, alpha: 0.72, tStart: 0.0, tEnd: 1.05 }));

  // Distant coastal headland rising on the left-center horizon (thin airy ink)
  push(
    buildPenCurve(
      [
        { x: 165, y: 546 },
        { x: 310, y: 492 },
        { x: 475, y: 452 },
        { x: 645, y: 468 },
        { x: 785, y: 512 },
        { x: 912, y: 546 },
      ],
      rng,
      { width: 1.35, alpha: 0.62, tStart: 0.65, tEnd: 1.85 }
    )
  );

  // Distant tiny harbour town silhouettes nestled under headland
  const distantHouses = [
    { x: 332, y: 516, w: 38, h: 32 },
    { x: 374, y: 506, w: 42, h: 42 },
    { x: 424, y: 512, w: 34, h: 36 },
    { x: 468, y: 498, w: 48, h: 50 },
    { x: 526, y: 518, w: 40, h: 30 },
    { x: 582, y: 524, w: 32, h: 24 },
  ];
  distantHouses.forEach((h, i) => {
    const ts = 1.6 + i * 0.22;
    pushPenRect(s, h.x, h.y, h.w, h.h, rng, { width: 1.15, alpha: 0.6, tStart: ts, tEnd: ts + 0.35, sides: [true, true, false, true] });
    push(buildPenStroke(h.x - 3, h.y, h.x + h.w / 2, h.y - 14, rng, { width: 1.15, alpha: 0.6, tStart: ts + 0.14, tEnd: ts + 0.4 }));
    push(buildPenStroke(h.x + h.w / 2, h.y - 14, h.x + h.w + 3, h.y, rng, { width: 1.15, alpha: 0.6, tStart: ts + 0.2, tEnd: ts + 0.46 }));
  });

  // ── 2.8 – 6.2s: Stone Breakwater Pier & Hero Striped Lighthouse ────────────
  // Long low stone breakwater reaching across right-center harbour
  push(
    buildPenCurve(
      [
        { x: 1082, y: 604 },
        { x: 1295, y: 598 },
        { x: 1472, y: 602 },
        { x: 1482, y: 644 },
        { x: 1094, y: 638 },
        { x: 1082, y: 604 },
      ],
      rng,
      { width: 2.0, tStart: 2.8, tEnd: 3.9 }
    )
  );
  // Sparse masonry block joints along breakwater face
  for (let i = 0; i < 12; i++) {
    const bx = 1120 + i * 29;
    push(buildPenStroke(bx, 608, bx + range(rng, -2, 2), 634, rng, { width: 1.0, alpha: 0.48, tStart: 3.4 + i * 0.04, tEnd: 3.7 + i * 0.04 }));
  }

  // Hero cylindrical lighthouse tower
  const lx = HARBOUR_GEO.lighthouseX;
  const lBot = HARBOUR_GEO.lighthouseBaseY;
  const lTop = HARBOUR_GEO.lighthouseTopY;
  push(buildPenStroke(lx - 38, lBot, lx - 22, lTop + 44, rng, { width: 2.3, tStart: 3.85, tEnd: 4.55 }));
  push(buildPenStroke(lx + 38, lBot, lx + 22, lTop + 44, rng, { width: 2.3, tStart: 4.0, tEnd: 4.7 }));
  // Gallery walkway ledge & railing
  push(buildPenStroke(lx - 34, lTop + 44, lx + 34, lTop + 44, rng, { width: 2.2, tStart: 4.55, tEnd: 4.88 }));
  push(buildPenStroke(lx - 34, lTop + 28, lx + 34, lTop + 28, rng, { width: 1.5, tStart: 4.68, tEnd: 4.98 }));
  for (let r = -3; r <= 3; r++) {
    push(buildPenStroke(lx + r * 10, lTop + 28, lx + r * 10, lTop + 44, rng, { width: 1.1, alpha: 0.72, tStart: 4.8, tEnd: 5.05 }));
  }
  // Lantern room glass cage & domed cupola
  push(buildPenStroke(lx - 20, lTop + 28, lx - 20, lTop - 6, rng, { width: 1.9, tStart: 4.9, tEnd: 5.2 }));
  push(buildPenStroke(lx + 20, lTop + 28, lx + 20, lTop - 6, rng, { width: 1.9, tStart: 4.96, tEnd: 5.25 }));
  push(buildPenStroke(lx - 24, lTop - 6, lx + 24, lTop - 6, rng, { width: 1.95, tStart: 5.08, tEnd: 5.34 }));
  push(
    buildPenCurve(
      [
        { x: lx - 22, y: lTop - 6 },
        { x: lx - 12, y: lTop - 28 },
        { x: lx, y: lTop - 36 },
        { x: lx + 12, y: lTop - 28 },
        { x: lx + 22, y: lTop - 6 },
      ],
      rng,
      { width: 2.0, tStart: 5.18, tEnd: 5.56 }
    )
  );
  // Finial lightning spire
  push(buildPenStroke(lx, lTop - 36, lx, lTop - 52, rng, { width: 1.5, tStart: 5.45, tEnd: 5.68 }));
  // Lighthouse painted stripe lines + two tiny porthole windows
  push(buildPenStroke(lx - 32, 474, lx + 32, 474, rng, { width: 1.5, alpha: 0.78, tStart: 5.3, tEnd: 5.6 }));
  push(buildPenStroke(lx - 28, 412, lx + 28, 412, rng, { width: 1.5, alpha: 0.78, tStart: 5.4, tEnd: 5.7 }));
  pushPenRect(s, lx - 6, 496, 12, 18, rng, { width: 1.4, tStart: 5.55, tEnd: 5.8 });
  pushPenRect(s, lx - 5, 434, 10, 15, rng, { width: 1.35, tStart: 5.68, tEnd: 5.9 });
  // Small keeper's cottage beside tower
  pushPenRect(s, lx - 126, 548, 86, 56, rng, { width: 1.75, tStart: 5.55, tEnd: 6.05, sides: [true, true, false, true] });
  push(buildPenStroke(lx - 134, 548, lx - 83, 514, rng, { width: 1.8, tStart: 5.85, tEnd: 6.18 }));
  push(buildPenStroke(lx - 83, 514, lx - 36, 548, rng, { width: 1.8, tStart: 5.95, tEnd: 6.26 }));
  pushPenRect(s, lx - 102, 568, 20, 20, rng, { width: 1.25, tStart: 6.05, tEnd: 6.3 });

  // ── 6.2 – 9.6s: Foreground stone quay wall, wooden bollards & coiled rope ──
  // Curved foreground harbour seawall sweeping diagonally from left edge
  push(
    buildPenCurve(
      [
        { x: 145, y: 696 },
        { x: 390, y: 718 },
        { x: 650, y: 758 },
        { x: 895, y: 834 },
        { x: 1095, y: 952 },
      ],
      rng,
      { width: 2.35, tStart: 6.3, tEnd: 7.4 }
    )
  );
  // Lower edge of heavy limestone coping blocks
  push(
    buildPenCurve(
      [
        { x: 145, y: 726 },
        { x: 390, y: 748 },
        { x: 650, y: 788 },
        { x: 895, y: 866 },
        { x: 1085, y: 974 },
      ],
      rng,
      { width: 1.85, tStart: 6.65, tEnd: 7.65 }
    )
  );
  // Vertical quay wall descending into rippling harbour water
  push(buildPenStroke(410, 748, 410, 862, rng, { width: 1.75, alpha: 0.78, tStart: 7.4, tEnd: 7.85 }));
  push(buildPenStroke(650, 788, 650, 916, rng, { width: 1.85, alpha: 0.82, tStart: 7.52, tEnd: 8.0 }));
  push(buildPenStroke(895, 866, 895, 962, rng, { width: 1.9, alpha: 0.85, tStart: 7.68, tEnd: 8.15 }));
  // Suggested weathered quay stones
  for (let i = 0; i < 14; i++) {
    const u = i / 13;
    const sx = 180 + u * 780;
    const sy = 716 + u * u * 165;
    push(buildPenStroke(sx, sy + 18, sx + range(rng, 20, 42), sy + 20 + range(rng, -2, 3), rng, { width: 1.05, alpha: 0.45, tStart: 7.8 + i * 0.05, tEnd: 8.1 + i * 0.05 }));
  }

  // Heavy mooring bollards along the quay edge
  const bollards = [
    { x: 326, y: 726, s: 0.92 },
    { x: 618, y: 766, s: 1.08 },
    { x: 874, y: 846, s: 1.24 },
  ];
  bollards.forEach((b, i) => {
    const ts = 8.1 + i * 0.36;
    const h = 44 * b.s;
    const w = 16 * b.s;
    push(buildPenStroke(b.x - w, b.y, b.x - w * 0.8, b.y - h, rng, { width: 2.1, tStart: ts, tEnd: ts + 0.25 }));
    push(buildPenStroke(b.x + w, b.y, b.x + w * 0.8, b.y - h, rng, { width: 2.1, tStart: ts + 0.06, tEnd: ts + 0.32 }));
    push(buildPenEllipse(b.x, b.y - h, w * 1.15, w * 0.44, rng, { width: 2.1, tStart: ts + 0.14, tEnd: ts + 0.4 }));
    // Coiled mooring rope around middle bollard
    if (i === 1 || i === 2) {
      for (let k = 0; k < 3; k++) {
        push(buildPenEllipse(b.x, b.y - 6 - k * 7, w * 1.32, w * 0.42, rng, { width: 1.55, alpha: 0.84, tStart: ts + 0.28 + k * 0.07, tEnd: ts + 0.5 + k * 0.07 }));
      }
    }
  });

  // ── 9.5 – 12.2s: Bell buoy, wooden pilings & soft harbour water dashes ─────
  // Distant weathered pilings sticking out of tide on the left
  const pilings = [
    { x: 268, y: 626, h: 78 },
    { x: 314, y: 634, h: 64 },
    { x: 468, y: 648, h: 86 },
  ];
  pilings.forEach((p, i) => {
    const ts = 9.6 + i * 0.22;
    push(buildPenStroke(p.x - 6, p.y, p.x - 5, p.y - p.h, rng, { width: 1.9, tStart: ts, tEnd: ts + 0.28 }));
    push(buildPenStroke(p.x + 6, p.y, p.x + 5, p.y - p.h, rng, { width: 1.85, tStart: ts + 0.06, tEnd: ts + 0.34 }));
    push(buildPenStroke(p.x - 7, p.y - p.h, p.x + 7, p.y - p.h, rng, { width: 1.75, tStart: ts + 0.15, tEnd: ts + 0.4 }));
  });

  // Channel bell buoy beyond the breakwater (rings when red sailboat clears point!)
  const bbx = HARBOUR_GEO.buoyX;
  const bby = HARBOUR_GEO.buoyY;
  push(buildPenEllipse(bbx, bby + 16, 28, 9, rng, { width: 1.75, tStart: 10.3, tEnd: 10.6 }));
  push(buildPenStroke(bbx - 20, bby + 14, bbx - 8, bby - 28, rng, { width: 1.7, tStart: 10.45, tEnd: 10.75 }));
  push(buildPenStroke(bbx + 20, bby + 14, bbx + 8, bby - 28, rng, { width: 1.7, tStart: 10.52, tEnd: 10.82 }));
  push(buildPenStroke(bbx - 12, bby - 12, bbx + 12, bby - 12, rng, { width: 1.4, tStart: 10.6, tEnd: 10.86 }));
  push(buildPenEllipse(bbx, bby - 32, 7, 7, rng, { width: 1.6, tStart: 10.7, tEnd: 10.95 }));

  // Sparse horizontal water wave ticks across harbour basin
  for (let i = 0; i < 46; i++) {
    const wy = range(rng, 578, 938);
    const wx = range(rng, wy < 700 ? 190 : 840, 1820);
    const wLen = range(rng, 22, 76);
    push(
      buildPenStroke(wx, wy, wx + wLen, wy + range(rng, -1.5, 1.5), rng, {
        width: range(rng, 0.85, 1.4),
        alpha: range(rng, 0.28, 0.56),
        tStart: 10.8 + i * 0.055,
        tEnd: 11.4 + i * 0.055,
        allowGap: false,
      })
    );
  }

  // ── 13.4 – 15.2s: Quiet sailor's diary detail on lower-left margin: brass compass
  const cx = 310;
  const cy = 918;
  push(buildPenEllipse(cx, cy, 48, 22, rng, { width: 1.85, alpha: 0.82, tStart: 13.5, tEnd: 14.05 }));
  push(buildPenEllipse(cx, cy, 38, 17, rng, { width: 1.25, alpha: 0.68, tStart: 13.8, tEnd: 14.25 }));
  // Compass rose ticks + needle
  push(buildPenStroke(cx, cy - 16, cx, cy + 16, rng, { width: 1.2, alpha: 0.72, tStart: 14.05, tEnd: 14.4 }));
  push(buildPenStroke(cx - 34, cy, cx + 34, cy, rng, { width: 1.15, alpha: 0.68, tStart: 14.15, tEnd: 14.48 }));
  push(buildPenStroke(cx - 18, cy - 9, cx + 22, cy + 10, rng, { width: 1.8, alpha: 0.88, tStart: 14.3, tEnd: 14.72 }));
  // Folded nautical chart corner tucked under compass
  push(buildPenStroke(215, 902, 412, 878, rng, { width: 1.3, alpha: 0.62, tStart: 14.45, tEnd: 14.88 }));
  push(buildPenStroke(412, 878, 444, 962, rng, { width: 1.25, alpha: 0.58, tStart: 14.65, tEnd: 15.12 }));

  return s;
}

function paintHarbourWashPlate(mode: 'mist' | 'sky' | 'harbour' | 'sun', seed: number): HTMLCanvasElement {
  const rng = createRng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  if (mode === 'mist') {
    // Ultra-delicate dawn pearl mist along far horizon only (lets the red boat pop starkly!)
    paintWashRect(ctx, 160, 440, 1740, 210, '#c6d1d9', rng, {
      alpha: 0.24,
      layers: 2,
      jitter: 14,
      edgeAlpha: 0.0,
      gradientTo: '#e5dfd2',
      gradientAngle: Math.PI * 0.5,
    });
    applyGranulationAndEdgeFray(ctx, PAGE_W, PAGE_H, rng, '#a6bccb', seed + 19);
    return canvas;
  }

  if (mode === 'sky') {
    // Soft cerulean morning sky wash + bright paper-reserved clouds
    paintWashRect(ctx, 120, 110, 1810, 450, '#9dbcd1', rng, {
      alpha: 0.46,
      layers: 2,
      jitter: 12,
      edgeAlpha: 0.06,
      gradientTo: '#d3e1ea',
      gradientAngle: Math.PI * 0.5,
    });
    const clouds = [
      { cx: 480, cy: 238, rx: 145, ry: 34 },
      { cx: 990, cy: 196, rx: 168, ry: 36 },
      { cx: 1630, cy: 248, rx: 122, ry: 28 },
    ];
    clouds.forEach((c) => {
      paintDab(ctx, c.cx, c.cy, c.rx, c.ry, -0.02, '#ffffff', 0.88, rng, 'source-over');
      paintDab(ctx, c.cx + 14, c.cy + c.ry * 0.45, c.rx * 0.84, c.ry * 0.42, 0.02, '#9eb4c8', 0.22, rng, 'multiply');
    });
    applyGranulationAndEdgeFray(ctx, PAGE_W, PAGE_H, rng, '#92b4cb', seed + 37);
    return canvas;
  }

  if (mode === 'harbour' || mode === 'sun') {
    const isSun = mode === 'sun';
    // Sky glaze
    paintWashRect(ctx, 120, 110, 1810, 452, isSun ? '#8cb2ce' : '#9ab9ce', rng, {
      alpha: isSun ? 0.52 : 0.44,
      layers: 2,
      jitter: 12,
      edgeAlpha: 0.05,
      gradientTo: isSun ? '#f0dfbe' : '#d2dfe8',
      gradientAngle: Math.PI * 0.5,
    });
    // Paper-white reserved morning clouds with violet-grey bellies
    [
      { cx: 480, cy: 238, rx: 145, ry: 34 },
      { cx: 990, cy: 196, rx: 168, ry: 36 },
      { cx: 1630, cy: 248, rx: 122, ry: 28 },
    ].forEach((c) => {
      paintDab(ctx, c.cx, c.cy, c.rx, c.ry, -0.02, '#ffffff', 0.88, rng, 'source-over');
      paintDab(ctx, c.cx + 12, c.cy + c.ry * 0.48, c.rx * 0.82, c.ry * 0.42, 0.02, isSun ? '#baa8a8' : '#9cb1c4', 0.22, rng, 'multiply');
    });

    // Distant hazy coastal headland (mixed 50% with haze)
    paintWashPoly(
      ctx,
      [
        { x: 165, y: 546 },
        { x: 310, y: 492 },
        { x: 475, y: 452 },
        { x: 645, y: 468 },
        { x: 785, y: 512 },
        { x: 912, y: 546 },
      ],
      hazeMix('#7a8e8a', 0.52),
      rng,
      { alpha: 0.46, offsetX: -2, offsetY: 1.5, edgeAlpha: 0.16 }
    );

    // Harbour sea basin (cool cerulean-teal deepening toward lower right!)
    paintWashRect(ctx, 130, HARBOUR_GEO.horizonY, 1790, 440, isSun ? '#6b9ab4' : '#7aa2b8', rng, {
      alpha: isSun ? 0.58 : 0.5,
      layers: 2,
      jitter: 8,
      edgeAlpha: 0.12,
      gradientTo: isSun ? '#507b9a' : '#58829d',
      gradientAngle: Math.PI * 0.5,
    });

    // Sparkling reserved sunlight path across the morning harbour water
    if (isSun) {
      for (let i = 0; i < 14; i++) {
        const sy = 562 + i * 22;
        const spread = 52 + i * 16;
        paintDab(
          ctx,
          1210 + range(rng, -spread * 0.4, spread * 0.4),
          sy,
          range(rng, 22, 68),
          range(rng, 4, 8.5),
          0,
          '#fff6db',
          range(rng, 0.48, 0.85),
          rng,
          'source-over'
        );
      }
    }

    // Stone breakwater & keeper's cottage
    paintWashPoly(
      ctx,
      [
        { x: 1082, y: 604 },
        { x: 1472, y: 602 },
        { x: 1482, y: 644 },
        { x: 1094, y: 638 },
      ],
      isSun ? '#cbb896' : '#c0b29b',
      rng,
      { alpha: 0.62, offsetX: 2, offsetY: 1.8, edgeAlpha: 0.3 }
    );
    paintWashRect(ctx, HARBOUR_GEO.lighthouseX - 126, 548, 86, 56, '#ded0b6', rng, { alpha: 0.58, offsetX: 1.8, offsetY: 1.5, edgeAlpha: 0.28 });
    paintWashPoly(
      ctx,
      [
        { x: HARBOUR_GEO.lighthouseX - 134, y: 548 },
        { x: HARBOUR_GEO.lighthouseX - 83, y: 514 },
        { x: HARBOUR_GEO.lighthouseX - 36, y: 548 },
      ],
      '#6c788a',
      rng,
      { alpha: 0.62, offsetX: 1.5, offsetY: -1, edgeAlpha: 0.3 }
    );

    // Hero striped lighthouse (reserved cream body + vermilion bands matching the sailboat!)
    const lx = HARBOUR_GEO.lighthouseX;
    paintWashPoly(
      ctx,
      [
        { x: lx - 38, y: HARBOUR_GEO.lighthouseBaseY },
        { x: lx + 38, y: HARBOUR_GEO.lighthouseBaseY },
        { x: lx + 22, y: HARBOUR_GEO.lighthouseTopY + 44 },
        { x: lx - 22, y: HARBOUR_GEO.lighthouseTopY + 44 },
      ],
      isSun ? '#eee2ca' : '#e4dac5',
      rng,
      { alpha: 0.65, offsetX: -1.8, offsetY: 1, edgeAlpha: 0.28 }
    );
    // Right violet-grey shadow side of cylinder
    paintWashPoly(
      ctx,
      [
        { x: lx + 4, y: HARBOUR_GEO.lighthouseBaseY },
        { x: lx + 38, y: HARBOUR_GEO.lighthouseBaseY },
        { x: lx + 22, y: HARBOUR_GEO.lighthouseTopY + 44 },
        { x: lx + 4, y: HARBOUR_GEO.lighthouseTopY + 44 },
      ],
      shadowMix('#cfc5b4', 0.44),
      rng,
      { alpha: 0.42, layers: 1, edgeAlpha: 0 }
    );
    // Signature vermilion lighthouse band & cupola matching protagonist sailboat!
    paintWashPoly(
      ctx,
      [
        { x: lx - 32, y: 474 },
        { x: lx + 32, y: 474 },
        { x: lx + 28, y: 412 },
        { x: lx - 28, y: 412 },
      ],
      '#c9513c',
      rng,
      { alpha: 0.72, offsetX: 2.2, offsetY: 1.5, edgeAlpha: 0.3 }
    );
    paintWashPoly(
      ctx,
      [
        { x: lx - 22, y: HARBOUR_GEO.lighthouseTopY - 6 },
        { x: lx, y: HARBOUR_GEO.lighthouseTopY - 36 },
        { x: lx + 22, y: HARBOUR_GEO.lighthouseTopY - 6 },
      ],
      '#c9513c',
      rng,
      { alpha: 0.74, offsetX: 1.5, offsetY: -1.5, edgeAlpha: 0.28 }
    );
    // Warm paper lantern glow in sun mode
    paintDab(ctx, lx, HARBOUR_GEO.lighthouseTopY + 12, 24, 18, 0, '#fff4cf', 0.9, rng, 'source-over');
    if (isSun) {
      paintDab(ctx, lx, HARBOUR_GEO.lighthouseTopY + 12, 34, 24, 0, '#f2c864', 0.35, rng, 'multiply');
    }

    // Foreground warm limestone quay & coiled sandy rope
    paintWashPoly(
      ctx,
      [
        { x: 145, y: 696 },
        { x: 390, y: 718 },
        { x: 650, y: 758 },
        { x: 895, y: 834 },
        { x: 1095, y: 952 },
        { x: 1085, y: 990 },
        { x: 145, y: 990 },
      ],
      isSun ? '#decba5' : '#d2c0a0',
      rng,
      { alpha: 0.64, offsetX: -2, offsetY: 2.2, edgeAlpha: 0.32 }
    );
    // Cool violet quay drop shadow on vertical seawall
    paintWashPoly(
      ctx,
      [
        { x: 145, y: 726 },
        { x: 650, y: 788 },
        { x: 895, y: 866 },
        { x: 1085, y: 974 },
        { x: 1085, y: 992 },
        { x: 145, y: 992 },
      ],
      shadowMix('#8fa0ae', 0.48),
      rng,
      { alpha: 0.38, layers: 1, edgeAlpha: 0.14 }
    );
    // Rope & bollards
    paintWashRect(ctx, 600, 728, 38, 42, '#c8a86b', rng, { alpha: 0.72, offsetX: 1.5, offsetY: 1.2, edgeAlpha: 0.25 });
    paintWashRect(ctx, 855, 804, 42, 46, '#c8a86b', rng, { alpha: 0.72, offsetX: 1.5, offsetY: 1.2, edgeAlpha: 0.25 });
    // Brass compass warmth on foreground margin
    paintDab(ctx, 310, 918, 46, 21, 0, '#c8a258', 0.56, rng, 'multiply');
    paintDab(ctx, 330, 922, 86, 36, -0.1, mixHex('#e8dcc4', '#d4c3a4', 0.4), 0.35, rng, 'multiply');

    applyGranulationAndEdgeFray(ctx, PAGE_W, PAGE_H, rng, isSun ? '#759db4' : '#85a6ba', seed + 91);
    return canvas;
  }

  return canvas;
}

export function bakeHarbourScene(): BakedScene {
  const paperCanvas = generatePaperCanvas(PAGE_W, PAGE_H, 108);
  const inkRng = createRng(20261015);
  const strokes = buildHarbourStrokes(inkRng);
  const ink = bakeInkTexture(PAGE_W, PAGE_H, strokes, HARBOUR_INK_MAX_TIME);

  const washCanvases: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] = [
    paintHarbourWashPlate('mist', 5101),
    paintHarbourWashPlate('sky', 5202),
    paintHarbourWashPlate('harbour', 5303),
    paintHarbourWashPlate('sun', 5404),
  ];

  // Arrival fields: mist gently from horizon -> sky softly overhead -> FULL harbour blooming from the red sailboat wake!
  const arrivalW = 512;
  const arrivalH = 288;
  const arrivalData = bakeArrivalTexture(
    arrivalW,
    arrivalH,
    [
      // Act I: whisper of dawn horizon mist
      [{ x: 1024, y: 540, delay: 0.0, radius: 1950 }],
      // Act II: sky stays clean or very pale dawn edge (mostly ink-only showcase!)
      [{ x: 1365, y: 318, delay: 0.15, radius: 2100 }],
      // Act III: FULL harbour morning wash radiates outward from the sailboat clearing the lighthouse!
      [
        { x: 1220, y: 690, delay: 0.0, radius: 1550 },
        { x: 1365, y: 420, delay: 0.16, radius: 1450 },
      ],
      // Act IV: warm sparkling morning sunlight sweeps across water & lighthouse!
      [
        { x: 1440, y: 320, delay: 0.0, radius: 1850 },
        { x: 1120, y: 660, delay: 0.18, radius: 1650 },
      ],
    ],
    808
  );

  return {
    paperCanvas,
    ink,
    washCanvases,
    arrivalData,
    arrivalW,
    arrivalH,
    treeLeafCenters: [],
  };
}
