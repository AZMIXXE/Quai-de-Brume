import { clamp, fbm2D, hexToRgb, mixHex, range, rgba, type RNG, INK_COLOR, PAPER_COLOR } from './rng';

export interface Point {
  x: number;
  y: number;
}

export interface PenStroke {
  points: Point[];
  width: number;
  alpha: number;
  tStart: number;
  tEnd: number;
  gap?: { start: number; end: number }; // fractional [0..1] break mid-stroke
}

export interface PenOpts {
  width?: number;
  alpha?: number;
  wobble?: number;
  overshoot?: number;
  step?: number;
  allowGap?: boolean;
  gapChance?: number;
  tStart?: number;
  tEnd?: number;
}

// Builds a single fineliner stroke with wobble, overshoot, and optional mid-stroke gap
export function buildPenStroke(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rng: RNG,
  opts: PenOpts = {}
): PenStroke {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const nx = len > 1e-4 ? -dy / len : 0;
  const ny = len > 1e-4 ? dx / len : 0;
  const ux = len > 1e-4 ? dx / len : 1;
  const uy = len > 1e-4 ? dy / len : 0;

  const overshoot = opts.overshoot ?? (len > 26 ? range(rng, 2.5, 6.5) : range(rng, 0.5, 2.0));
  const overA = rng() < 0.72 ? overshoot * range(rng, 0.3, 0.9) : 0;
  const overB = rng() < 0.78 ? overshoot * range(rng, 0.4, 1.0) : 0;

  const sx = x1 - ux * overA;
  const sy = y1 - uy * overA;
  const ex = x2 + ux * overB;
  const ey = y2 + uy * overB;

  const totalLen = Math.hypot(ex - sx, ey - sy);
  const step = opts.step ?? 10;
  const segs = Math.max(2, Math.ceil(totalLen / step));
  const wobble = opts.wobble ?? 1.05;
  const phase = range(rng, 0, Math.PI * 2);
  const freq = range(rng, 0.85, 1.6);

  const pts: Point[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const wave =
      Math.sin(t * Math.PI * freq * 2.4 + phase) * 0.55 +
      (rng() - 0.5) * 0.9;
    const taper = Math.sin(Math.min(1, t * 5) * (Math.PI / 2)) * 0.5 + 0.5;
    const off = wave * wobble * taper;
    pts.push({
      x: sx + (ex - sx) * t + nx * off,
      y: sy + (ey - sy) * t + ny * off,
    });
  }

  const allowGap = opts.allowGap ?? len > 72;
  const gapChance = opts.gapChance ?? 0.38;
  let gap: { start: number; end: number } | undefined;
  if (allowGap && rng() < gapChance) {
    const gs = range(rng, 0.24, 0.68);
    const gl = range(rng, 0.05, 0.11);
    gap = { start: gs, end: Math.min(0.88, gs + gl) };
  }

  return {
    points: pts,
    width: opts.width ?? 1.85,
    alpha: opts.alpha ?? 0.94,
    tStart: opts.tStart ?? 0,
    tEnd: opts.tEnd ?? 1,
    gap,
  };
}

// Smooth organic wobbled curve for scallops, foliage rims, silhouettes, wheels, ironwork
export function buildPenCurve(
  controlPoints: Point[],
  rng: RNG,
  opts: PenOpts = {}
): PenStroke {
  const wobble = opts.wobble ?? 0.95;
  const pts: Point[] = [];
  const sub = 6;
  for (let i = 0; i < controlPoints.length - 1; i++) {
    const p0 = controlPoints[i];
    const p1 = controlPoints[i + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const steps = Math.max(2, Math.min(sub, Math.ceil(len / 9)));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const off = (rng() - 0.5) * wobble * 1.4;
      pts.push({
        x: p0.x + dx * t + nx * off,
        y: p0.y + dy * t + ny * off,
      });
    }
  }
  const last = controlPoints[controlPoints.length - 1];
  pts.push({ x: last.x + (rng() - 0.5) * wobble, y: last.y + (rng() - 0.5) * wobble });

  let gap: { start: number; end: number } | undefined;
  if ((opts.allowGap ?? controlPoints.length > 6) && rng() < (opts.gapChance ?? 0.3)) {
    const gs = range(rng, 0.25, 0.72);
    gap = { start: gs, end: Math.min(0.9, gs + range(rng, 0.04, 0.09)) };
  }

  return {
    points: pts,
    width: opts.width ?? 1.85,
    alpha: opts.alpha ?? 0.94,
    tStart: opts.tStart ?? 0,
    tEnd: opts.tEnd ?? 1,
    gap,
  };
}

// Slightly unclosed hand-drawn rectangle (four separate overshooting fineliner strokes)
export function pushPenRect(
  out: PenStroke[],
  x: number,
  y: number,
  w: number,
  h: number,
  rng: RNG,
  opts: PenOpts & { sides?: [boolean, boolean, boolean, boolean] } = {}
): void {
  const sides = opts.sides ?? [true, true, true, true];
  const dt = (opts.tEnd ?? 1) - (opts.tStart ?? 0);
  const t0 = opts.tStart ?? 0;
  const segs: Array<[number, number, number, number]> = [
    [x, y, x + w, y],
    [x + w, y, x + w, y + h],
    [x + w, y + h, x, y + h],
    [x, y + h, x, y],
  ];
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    if (!sides[i]) continue;
    const [ax, ay, bx, by] = segs[i];
    out.push(
      buildPenStroke(ax, ay, bx, by, rng, {
        ...opts,
        tStart: t0 + dt * (idx * 0.22),
        tEnd: t0 + dt * Math.min(1, idx * 0.22 + 0.34),
      })
    );
    idx++;
  }
}

export function buildPenEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: RNG,
  opts: PenOpts & { startAngle?: number; endAngle?: number; segments?: number } = {}
): PenStroke {
  const start = opts.startAngle ?? range(rng, 0, Math.PI * 2);
  const end = opts.endAngle ?? start + Math.PI * 2 + range(rng, -0.18, 0.22); // rarely closes cleanly
  const segments = opts.segments ?? Math.max(14, Math.ceil((rx + ry) * 0.55));
  const wobble = opts.wobble ?? 0.9;
  const pts: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = start + (end - start) * t;
    const rMod = 1 + (rng() - 0.5) * (wobble / Math.max(12, (rx + ry) * 0.5));
    pts.push({
      x: cx + Math.cos(a) * rx * rMod + (rng() - 0.5) * wobble * 0.45,
      y: cy + Math.sin(a) * ry * rMod + (rng() - 0.5) * wobble * 0.45,
    });
  }
  return {
    points: pts,
    width: opts.width ?? 1.75,
    alpha: opts.alpha ?? 0.94,
    tStart: opts.tStart ?? 0,
    tEnd: opts.tEnd ?? 1,
  };
}

// Draw a PenStroke immediately onto a Canvas2D context (for 12fps boiling dynamic overlay)
export function drawPenStrokeInstant(
  ctx: CanvasRenderingContext2D,
  s: PenStroke,
  color = INK_COLOR,
  revealFrac = 1
): void {
  if (revealFrac <= 0 || s.points.length < 2) return;
  const pts = s.points;
  const maxIdx = Math.min(pts.length - 1, Math.floor((pts.length - 1) * revealFrac));
  if (maxIdx < 1) return;

  ctx.strokeStyle = rgba(color, s.alpha);
  ctx.lineWidth = s.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let drawing = false;
  ctx.beginPath();
  for (let i = 0; i <= maxIdx; i++) {
    const frac = i / (pts.length - 1);
    const inGap = s.gap && frac >= s.gap.start && frac <= s.gap.end;
    if (inGap) {
      if (drawing) {
        ctx.stroke();
        ctx.beginPath();
        drawing = false;
      }
      continue;
    }
    const p = pts[i];
    if (!drawing) {
      ctx.moveTo(p.x, p.y);
      drawing = true;
    } else {
      ctx.lineTo(p.x, p.y);
    }
  }
  if (drawing) ctx.stroke();
}

// Bake all static architectural strokes into an RGBA texture:
//   R = ink alpha (0..255)
//   G = normalized draw time high byte (t / maxTime)
//   B = normalized draw time low byte
//   A = 255
// Using an auxiliary offscreen canvas for crisp anti-aliased strokes + fast time packing
export interface BakedInk {
  canvas: HTMLCanvasElement;
  rgbaData: Uint8Array;
  width: number;
  height: number;
  maxTime: number;
}

export function bakeInkTexture(
  width: number,
  height: number,
  strokes: PenStroke[],
  maxTime: number
): BakedInk {
  // Sort by tStart so later overlapping strokes write sensible draw times
  const sorted = [...strokes].sort((a, b) => a.tStart - b.tStart);

  // Canvas 1: anti-aliased ink alpha (drawn in pure black on transparent)
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = width;
  alphaCanvas.height = height;
  const actx = alphaCanvas.getContext('2d', { willReadFrequently: true })!;
  actx.clearRect(0, 0, width, height);

  // Canvas 2: stroke draw-time encoded in R (high) and G (low), rendered without gaps blurring time
  const timeCanvas = document.createElement('canvas');
  timeCanvas.width = width;
  timeCanvas.height = height;
  const tctx = timeCanvas.getContext('2d', { willReadFrequently: true })!;
  tctx.fillStyle = 'rgb(255, 255, 255)';
  tctx.fillRect(0, 0, width, height);
  tctx.lineCap = 'round';
  tctx.lineJoin = 'round';

  for (const s of sorted) {
    if (s.points.length < 2) continue;
    const pts = s.points;
    // Alpha pass
    actx.strokeStyle = `rgba(0,0,0,${clamp(s.alpha, 0, 1).toFixed(3)})`;
    actx.lineWidth = s.width;
    actx.lineCap = 'round';
    actx.lineJoin = 'round';
    actx.beginPath();
    let drawing = false;
    for (let i = 0; i < pts.length; i++) {
      const frac = i / (pts.length - 1);
      const inGap = s.gap && frac >= s.gap.start && frac <= s.gap.end;
      if (inGap) {
        if (drawing) {
          actx.stroke();
          actx.beginPath();
          drawing = false;
        }
        continue;
      }
      if (!drawing) {
        actx.moveTo(pts[i].x, pts[i].y);
        drawing = true;
      } else {
        actx.lineTo(pts[i].x, pts[i].y);
      }
    }
    if (drawing) actx.stroke();

    // Time pass — encode each segment's exact time inside stroke
    const segStep = Math.max(1, Math.floor(pts.length / 8));
    for (let i = 0; i < pts.length - 1; i += segStep) {
      const endIdx = Math.min(pts.length - 1, i + segStep);
      const fMid = (i + endIdx) * 0.5 / (pts.length - 1);
      const tNorm = clamp((s.tStart + (s.tEnd - s.tStart) * fMid) / maxTime, 0, 0.998);
      const hi = Math.floor(tNorm * 255);
      const lo = Math.floor((tNorm * 255 - hi) * 255);
      tctx.strokeStyle = `rgb(${hi}, ${lo}, 0)`;
      tctx.lineWidth = s.width + 1.8;
      tctx.beginPath();
      tctx.moveTo(pts[i].x, pts[i].y);
      for (let k = i + 1; k <= endIdx; k++) {
        tctx.lineTo(pts[k].x, pts[k].y);
      }
      tctx.stroke();
    }
  }

  const aData = actx.getImageData(0, 0, width, height).data;
  const tData = tctx.getImageData(0, 0, width, height).data;
  const packed = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    const inkA = aData[p + 3];
    packed[p] = inkA; // R: ink alpha
    packed[p + 1] = inkA > 0 ? tData[p] : 255; // G: time hi
    packed[p + 2] = inkA > 0 ? tData[p + 1] : 255; // B: time lo
    packed[p + 3] = 255;
  }

  return {
    canvas: alphaCanvas,
    rgbaData: packed,
    width,
    height,
    maxTime,
  };
}

// Generate warm cream cold-press paper canvas with 2-octave fbm mottling and fine tooth grain
export function generatePaperCanvas(width: number, height: number, seed = 42): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const d = img.data;
  const base = hexToRgb(PAPER_COLOR);

  // Use low-res mottling + fast tooth tile hash for silky startup (~40 ms at 2048x1152!)
  const mottleW = 128;
  const mottleH = 72;
  const mottle = new Float32Array(mottleW * mottleH);
  for (let y = 0; y < mottleH; y++) {
    for (let x = 0; x < mottleW; x++) {
      mottle[y * mottleW + x] = fbm2D(x * 0.085, y * 0.085, 2, seed);
    }
  }

  // Tileable 128x128 fine cold-press tooth pattern
  const tile = 128;
  const tooth = new Float32Array(tile * tile);
  for (let y = 0; y < tile; y++) {
    for (let x = 0; x < tile; x++) {
      const n1 = fbm2D(x * 0.24, y * 0.24, 2, seed + 101);
      const n2 = fbm2D(x * 0.62, y * 0.62, 1, seed + 223);
      tooth[y * tile + x] = (n1 * 0.62 + n2 * 0.38 - 0.5) * 2.0;
    }
  }

  const sx = (mottleW - 1) / width;
  const sy = (mottleH - 1) / height;

  for (let y = 0; y < height; y++) {
    const my = y * sy;
    const my0 = Math.floor(my);
    const my1 = Math.min(mottleH - 1, my0 + 1);
    const fy = my - my0;
    const row0 = my0 * mottleW;
    const row1 = my1 * mottleW;
    const tyRow = (y & (tile - 1)) * tile;

    for (let x = 0; x < width; x++) {
      const mx = x * sx;
      const mx0 = Math.floor(mx);
      const mx1 = Math.min(mottleW - 1, mx0 + 1);
      const fx = mx - mx0;

      const m =
        (mottle[row0 + mx0] * (1 - fx) + mottle[row0 + mx1] * fx) * (1 - fy) +
        (mottle[row1 + mx0] * (1 - fx) + mottle[row1 + mx1] * fx) * fy;

      const t = tooth[tyRow + (x & (tile - 1))];
      // Subtle cold-press mottling (~4%) + tactile tooth (~2.6%)
      const lum = 1.0 + (m - 0.5) * 0.068 + t * 0.032;
      const idx = (y * width + x) * 4;
      d[idx] = clamp(Math.round(base.r * lum), 0, 255);
      d[idx + 1] = clamp(Math.round(base.g * lum), 0, 255);
      d[idx + 2] = clamp(Math.round(base.b * (lum - (m - 0.5) * 0.015)), 0, 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Create a noisy rough polygon for misregistered watercolour wash
export function jitterPolygon(pts: Point[], rng: RNG, jitter = 3.5, subdivide = true): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = subdivide ? Math.max(1, Math.min(5, Math.ceil(dist / 26))) : 1;
    const nx = dist > 1e-4 ? -(b.y - a.y) / dist : 0;
    const ny = dist > 1e-4 ? (b.x - a.x) / dist : 0;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const off = (rng() - 0.5) * jitter * 2;
      out.push({
        x: a.x + (b.x - a.x) * t + nx * off,
        y: a.y + (b.y - a.y) * t + ny * off,
      });
    }
  }
  return out;
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Point[]): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) * 0.5;
    const my = (prev.y + curr.y) * 0.5;
    ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
  }
  ctx.closePath();
}

export interface WashOpts {
  alpha?: number;
  layers?: number;
  offsetX?: number;
  offsetY?: number;
  jitter?: number;
  edgeAlpha?: number;
  edgeWidth?: number;
  edgeDarken?: string;
  gradientTo?: string;
  gradientAngle?: number;
  composite?: GlobalCompositeOperation;
}

// Misregistered transparent watercolour wash: 2-3 rough-edged multiply layers + dried rim edge
export function paintWashPoly(
  ctx: CanvasRenderingContext2D,
  rawPts: Point[],
  color: string,
  rng: RNG,
  opts: WashOpts = {}
): void {
  if (rawPts.length < 3) return;
  const layers = opts.layers ?? 2;
  const baseAlpha = opts.alpha ?? 0.52;
  const ox = opts.offsetX ?? range(rng, 1.5, 3.2);
  const oy = opts.offsetY ?? range(rng, 1.2, 2.8);
  const jitter = opts.jitter ?? 3.4;

  // Bounding box for optional soft wash gradient
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of rawPts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  ctx.save();
  ctx.globalCompositeOperation = opts.composite ?? 'multiply';

  const layerAlpha = 1 - Math.pow(1 - clamp(baseAlpha, 0.05, 0.94), 1 / layers);
  let lastPoly: Point[] = rawPts;

  for (let l = 0; l < layers; l++) {
    const shifted = rawPts.map((p) => ({
      x: p.x + ox + (rng() - 0.5) * 2.2,
      y: p.y + oy + (rng() - 0.5) * 2.2,
    }));
    const poly = jitterPolygon(shifted, rng, jitter * (l === 0 ? 1.0 : 0.78));
    lastPoly = poly;
    tracePoly(ctx, poly);

    if (opts.gradientTo) {
      const ang = opts.gradientAngle ?? Math.PI * 0.5;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const rad = Math.max(maxX - minX, maxY - minY) * 0.6;
      const g = ctx.createLinearGradient(
        cx - Math.cos(ang) * rad,
        cy - Math.sin(ang) * rad,
        cx + Math.cos(ang) * rad,
        cy + Math.sin(ang) * rad
      );
      g.addColorStop(0, rgba(color, layerAlpha));
      g.addColorStop(1, rgba(opts.gradientTo, layerAlpha * 0.86));
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = rgba(color, layerAlpha);
    }
    ctx.fill();
  }

  // Dried watercolour rim edge (pigment pools slightly darker along the perimeter)
  const edgeAlpha = opts.edgeAlpha ?? 0.3;
  if (edgeAlpha > 0.02) {
    tracePoly(ctx, lastPoly);
    ctx.strokeStyle = rgba(opts.edgeDarken ?? mixHex(color, '#312630', 0.36), edgeAlpha);
    ctx.lineWidth = opts.edgeWidth ?? 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  ctx.restore();
}

export function paintWashRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  rng: RNG,
  opts: WashOpts = {}
): void {
  paintWashPoly(
    ctx,
    [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    color,
    rng,
    opts
  );
}

// Soft watercolour dab used for leaves, distant blossoms, frayed edge sprays
export function paintDab(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  color: string,
  alpha: number,
  rng: RNG,
  composite: GlobalCompositeOperation = 'multiply'
): void {
  ctx.save();
  ctx.globalCompositeOperation = composite;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const mod = 0.72 + rng() * 0.45;
    const px = Math.cos(a) * rx * mod;
    const py = Math.sin(a) * ry * mod;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(color, alpha);
  ctx.fill();
  ctx.restore();
}

// Granulation pass over a wash canvas: pigment * (0.82 + 0.36 * fbm) subtle cold-press settling
export function applyGranulationAndEdgeFray(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: RNG,
  sprayColor: string,
  seed: number
): void {
  // Subtle granulation on painted pixels only (leaves pure white untouched)
  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;

  const gw = 256;
  const gh = 144;
  const gran = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      gran[y * gw + x] = fbm2D(x * 0.28, y * 0.28, 3, seed);
    }
  }

  const sx = (gw - 1) / width;
  const sy = (gh - 1) / height;

  // Compute noisy frayed page mask simultaneously
  const mw = 128;
  const mh = 72;
  const edgeNoise = new Float32Array(mw * mh);
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      edgeNoise[y * mw + x] = fbm2D(x * 0.14, y * 0.14, 3, seed + 77);
    }
  }

  const padX = width * 0.085;
  const padY = height * 0.092;

  for (let y = 0; y < height; y++) {
    const gy = Math.min(gh - 1, Math.floor(y * sy));
    const my = Math.min(mh - 1, Math.floor((y / height) * (mh - 1)));
    const dyNorm = Math.min(y, height - y) / padY;

    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];

      const gx = Math.min(gw - 1, Math.floor(x * sx));
      const mx = Math.min(mw - 1, Math.floor((x / width) * (mw - 1)));
      const dxNorm = Math.min(x, width - x) / padX;

      // Frayed organic sketchbook margin distance
      const edgeDist = Math.min(dxNorm, dyNorm);
      const en = edgeNoise[my * mw + mx];
      const thresh = 0.72 + (en - 0.5) * 0.92;

      if (edgeDist < thresh - 0.16) {
        d[idx] = 255;
        d[idx + 1] = 255;
        d[idx + 2] = 255;
        d[idx + 3] = 255;
        continue;
      }

      // Soft breakup transition band dissolving into white paper
      let fade = 1;
      if (edgeDist < thresh + 0.12) {
        fade = clamp((edgeDist - (thresh - 0.16)) / 0.28, 0, 1);
        fade = fade * fade;
      }

      // Granulation: stronger on mid-dark washes, untouched on paper white
      const darkness = 1 - (r + g + b) / 765;
      const gv = gran[gy * gw + gx];
      // Modulate saturation/density subtly like pigment pooling in cold-press valleys
      const mult = darkness > 0.02 ? 0.88 + gv * 0.24 : 1;

      const rr = 255 - (255 - r) * fade * mult;
      const gg = 255 - (255 - g) * fade * mult;
      const bb = 255 - (255 - b) * fade * mult;

      d[idx] = clamp(Math.round(rr), 0, 255);
      d[idx + 1] = clamp(Math.round(gg), 0, 255);
      d[idx + 2] = clamp(Math.round(bb), 0, 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Inside white-dab band breaking up the painted perimeter
  for (let i = 0; i < 190; i++) {
    const side = Math.floor(rng() * 4);
    let x = 0,
      y = 0;
    if (side === 0) {
      x = range(rng, padX * 0.7, width - padX * 0.7);
      y = range(rng, padY * 0.65, padY * 1.45);
    } else if (side === 1) {
      x = range(rng, padX * 0.7, width - padX * 0.7);
      y = range(rng, height - padY * 1.45, height - padY * 0.65);
    } else if (side === 2) {
      x = range(rng, padX * 0.65, padX * 1.42);
      y = range(rng, padY * 0.7, height - padY * 0.7);
    } else {
      x = range(rng, width - padX * 1.42, width - padX * 0.65);
      y = range(rng, padY * 0.7, height - padY * 0.7);
    }
    paintDab(ctx, x, y, range(rng, 7, 22), range(rng, 4, 13), range(rng, 0, Math.PI), '#ffffff', range(rng, 0.72, 0.96), rng, 'source-over');
  }

  // Outside coloured-dab spray escaping into the blank cream margin
  for (let i = 0; i < 85; i++) {
    const side = Math.floor(rng() * 4);
    let x = 0,
      y = 0;
    if (side === 0) {
      x = range(rng, padX * 0.9, width - padX * 0.9);
      y = range(rng, padY * 0.35, padY * 0.85);
    } else if (side === 1) {
      x = range(rng, padX * 0.9, width - padX * 0.9);
      y = range(rng, height - padY * 0.85, height - padY * 0.38);
    } else if (side === 2) {
      x = range(rng, padX * 0.36, padX * 0.86);
      y = range(rng, padY * 0.9, height - padY * 0.9);
    } else {
      x = range(rng, width - padX * 0.86, width - padX * 0.36);
      y = range(rng, padY * 0.9, height - padY * 0.9);
    }
    paintDab(ctx, x, y, range(rng, 4, 14), range(rng, 3, 9), range(rng, 0, Math.PI), sprayColor, range(rng, 0.16, 0.42), rng, 'multiply');
  }
}

// Bake 4 noisy organic colour-arrival distance fields into an RGBA texture.
// R = Morning wash arrival (0..1)
// G = Noon wash arrival (0..1)
// B = Golden Hour wash arrival (0..1)
// A = Night Rain wash arrival (0..1)
export interface ArrivalSource {
  x: number;
  y: number;
  delay: number; // 0..1 offset within this act's bloom
  radius: number; // speed multiplier in px
}

export function bakeArrivalTexture(
  width: number,
  height: number,
  actSources: [ArrivalSource[], ArrivalSource[], ArrivalSource[], ArrivalSource[]],
  seed = 99
): Uint8Array {
  // Bake at 512x288 for ultra-fast smooth bilinear upload on GPU
  const data = new Uint8Array(width * height * 4);
  const wScale = 2048 / width;
  const hScale = 1152 / height;

  for (let y = 0; y < height; y++) {
    const wy = y * hScale;
    for (let x = 0; x < width; x++) {
      const wx = x * wScale;
      const n1 = fbm2D(wx * 0.0042, wy * 0.0042, 3, seed);
      const n2 = fbm2D(wx * 0.015, wy * 0.015, 2, seed + 53);
      const ragged = (n1 - 0.5) * 0.34 + (n2 - 0.5) * 0.14;

      const idx = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const srcs = actSources[c];
        let best = 10;
        for (let s = 0; s < srcs.length; s++) {
          const src = srcs[s];
          const d = Math.hypot(wx - src.x, wy - src.y) / src.radius + src.delay;
          if (d < best) best = d;
        }
        const val = clamp(best + ragged * 0.65, 0, 1);
        data[idx + c] = Math.round(val * 255);
      }
    }
  }
  return data;
}
