import { buildPenCurve, drawPenStrokeInstant, paintDab } from './penEngine';
import { clamp, createRng, INK_COLOR, mixHex, range, rgba, shadowMix, smoothstep, type RNG } from './rng';
import { GEO, PAGE_H, PAGE_W } from './scenePainter';
import { type CameraState, type LayerMode, PAGE_NOTES, SILENCE_END } from './timeline';

// 12 fps boiling dynamic overlay layer:
// - Articulated orthographic figures (hair/head mass, blank face + profile nose tick, tapered limbs, violet shadow side)
// - Distant carrot people
// - Drawn invisible forces (steam curls, wind curls + tumbling leaves, rain streaks + paper ripples)
// - Hand-drawn café fascia signage & hanging sign sway
// - Handwritten margin notes & colophon written left-to-right

interface FigurePose {
  x: number;
  y: number; // ground contact
  scale: number;
  facing: 1 | -1;
  coatColor: string;
  hairColor: string;
  mode: 'walk' | 'stand' | 'sit' | 'brace' | 'read';
  phase: number;
  prop?: 'baguette' | 'tray' | 'paper' | 'cup' | 'umbrella';
  warmSilhouette?: boolean;
}

function drawBoilingFigure(
  ctx: CanvasRenderingContext2D,
  fig: FigurePose,
  rng: RNG,
  showWash: boolean,
  showInk: boolean
): void {
  const s = fig.scale;
  const f = fig.facing;
  const w = () => (rng() - 0.5) * 2.1; // 12 fps boil jitter

  ctx.save();
  ctx.translate(fig.x + w() * 0.4, fig.y + w() * 0.3);
  ctx.scale(f * s, s);

  const bob = fig.mode === 'walk' ? Math.abs(Math.sin(fig.phase)) * -4.2 : fig.mode === 'brace' ? 4 : 0;
  const lean = fig.mode === 'brace' ? 0.16 : fig.mode === 'sit' ? -0.04 : fig.mode === 'read' ? 0.12 : 0.04;
  const hipY = fig.mode === 'sit' ? -30 : -52 + bob;
  const shoulderY = hipY - 46;
  const headY = shoulderY - 22;

  const coat = fig.warmSilhouette ? '#2c211c' : fig.coatColor;
  const shadeCoat = fig.warmSilhouette ? '#1f1713' : shadowMix(fig.coatColor, 0.46);

  // Stride legs (kept compact under hip so poses never splay awkwardly)
  let legL = { hx: -5, hy: hipY + 4, fx: -7, fy: 0 };
  let legR = { hx: 5, hy: hipY + 4, fx: 7, fy: 0 };
  if (fig.mode === 'walk') {
    const sw = Math.sin(fig.phase) * 14;
    legL = { hx: -4, hy: hipY + 4, fx: -sw, fy: -Math.max(0, Math.cos(fig.phase)) * 5 };
    legR = { hx: 4, hy: hipY + 4, fx: sw, fy: -Math.max(0, -Math.cos(fig.phase)) * 5 };
  } else if (fig.mode === 'sit') {
    legL = { hx: -4, hy: hipY + 6, fx: 18, fy: 0 };
    legR = { hx: 2, hy: hipY + 6, fx: 26, fy: 2 };
  }

  // Soft watercolour wash fill (misregistered by 1.6px!)
  if (showWash) {
    ctx.save();
    ctx.translate(1.8 + w() * 0.5, 1.4 + w() * 0.5);
    ctx.globalCompositeOperation = fig.warmSilhouette ? 'source-over' : 'multiply';

    // Coat / torso tapered cross-section
    ctx.fillStyle = rgba(coat, fig.warmSilhouette ? 0.85 : 0.72);
    ctx.beginPath();
    ctx.moveTo(-12 + lean * 20, shoulderY);
    ctx.lineTo(11 + lean * 20, shoulderY + 2);
    ctx.lineTo(15, hipY + (fig.mode === 'sit' ? 8 : 16));
    ctx.lineTo(-16, hipY + (fig.mode === 'sit' ? 8 : 18));
    ctx.closePath();
    ctx.fill();

    // Violet-mixed shadow side slice
    ctx.fillStyle = rgba(shadeCoat, fig.warmSilhouette ? 0.65 : 0.45);
    ctx.beginPath();
    ctx.moveTo(-12 + lean * 20, shoulderY);
    ctx.lineTo(0 + lean * 20, shoulderY + 2);
    ctx.lineTo(-2, hipY + 16);
    ctx.lineTo(-16, hipY + 18);
    ctx.closePath();
    ctx.fill();

    // Unified hair mass (blank face knocked out softly!)
    ctx.fillStyle = rgba(fig.hairColor, fig.warmSilhouette ? 0.88 : 0.78);
    ctx.beginPath();
    ctx.ellipse(-1, headY - 2, 13, 14, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Blank reserved face side
    if (!fig.warmSilhouette) {
      ctx.fillStyle = '#f4ede0';
      ctx.beginPath();
      ctx.ellipse(6.5, headY + 1.5, 6.2, 8.5, 0.1, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.fill();
    }
    ctx.restore();
  }

  // Sepia fineliner outline & limbs
  if (showInk) {
    ctx.strokeStyle = rgba(INK_COLOR, 0.92);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.9;

    // Legs as organic tapered strokes
    const drawLeg = (l: typeof legL) => {
      ctx.beginPath();
      ctx.moveTo(l.hx + w() * 0.4, l.hy);
      const midX = (l.hx + l.fx) * 0.5 + (fig.mode === 'sit' ? 14 : 2) + w() * 0.5;
      const midY = (l.hy + l.fy) * 0.5 - (fig.mode === 'sit' ? 8 : 0);
      ctx.quadraticCurveTo(midX, midY, l.fx + w() * 0.4, l.fy);
      ctx.stroke();
      // Shoe tick
      ctx.beginPath();
      ctx.moveTo(l.fx, l.fy);
      ctx.lineTo(l.fx + 9, l.fy + 1);
      ctx.stroke();
    };
    drawLeg(legL);
    drawLeg(legR);

    // Coat silhouette (overshot slightly, never rigid!)
    ctx.beginPath();
    ctx.moveTo(-12 + lean * 20 + w() * 0.4, shoulderY + w() * 0.3);
    ctx.quadraticCurveTo(-15, hipY - 12, -16 + w() * 0.4, hipY + (fig.mode === 'sit' ? 8 : 18));
    ctx.lineTo(15 + w() * 0.4, hipY + (fig.mode === 'sit' ? 8 : 15));
    ctx.quadraticCurveTo(14 + lean * 10, hipY - 14, 11 + lean * 20 + w() * 0.4, shoulderY + 2);
    ctx.stroke();

    // Flowing wind scarf in Golden Hour brace pose!
    if (fig.mode === 'brace') {
      const scarf = buildPenCurve(
        [
          { x: 6, y: shoulderY + 3 },
          { x: -18, y: shoulderY + 1 + Math.sin(fig.phase * 2) * 5 },
          { x: -42, y: shoulderY - 4 + Math.cos(fig.phase * 2.4) * 6 },
        ],
        rng,
        { width: 2.3, alpha: 0.9 }
      );
      if (showWash) {
        ctx.save();
        ctx.strokeStyle = rgba('#b84b36', 0.72);
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(6, shoulderY + 3);
        ctx.quadraticCurveTo(-18, shoulderY + Math.sin(fig.phase * 2) * 5, -40, shoulderY - 4 + Math.cos(fig.phase * 2.4) * 6);
        ctx.stroke();
        ctx.restore();
      }
      drawPenStrokeInstant(ctx, scarf, INK_COLOR, 1);
    }

    // Hair / head contour + single profile nose tick
    ctx.beginPath();
    ctx.ellipse(w() * 0.3, headY - 1 + w() * 0.3, 12.2, 13.5, 0, Math.PI * 0.25, Math.PI * 1.9);
    ctx.stroke();
    // Nose tick in profile
    if (!fig.warmSilhouette) {
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.moveTo(11, headY - 2);
      ctx.lineTo(14.5, headY + 2);
      ctx.lineTo(10.8, headY + 3.5);
      ctx.stroke();
      ctx.lineWidth = 1.8;
    }

    // Arms & signature story props
    if (fig.prop === 'baguette') {
      // Arm holding a crisp golden baguette under shoulder!
      ctx.beginPath();
      ctx.moveTo(8, shoulderY + 8);
      ctx.lineTo(16, shoulderY + 26);
      ctx.stroke();
      if (showWash) {
        ctx.save();
        ctx.strokeStyle = rgba('#d49e52', 0.75);
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(2, shoulderY + 30);
        ctx.lineTo(28, shoulderY + 6);
        ctx.stroke();
        ctx.restore();
      }
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(1, shoulderY + 31);
      ctx.lineTo(29, shoulderY + 5);
      ctx.stroke();
    } else if (fig.prop === 'paper') {
      // Open folded café newspaper
      if (showWash) {
        ctx.fillStyle = '#f4ede0';
        ctx.fillRect(10, shoulderY + 6, 26, 22);
      }
      ctx.strokeRect(10 + w() * 0.3, shoulderY + 6 + w() * 0.3, 26, 22);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(23, shoulderY + 6);
      ctx.lineTo(23, shoulderY + 28);
      ctx.stroke();
    } else if (fig.prop === 'cup') {
      const lift = Math.sin(fig.phase * 0.8) > 0.35 ? -8 : 0;
      ctx.beginPath();
      ctx.moveTo(9, shoulderY + 10);
      ctx.lineTo(22, shoulderY + 22 + lift);
      ctx.stroke();
      ctx.fillStyle = '#f4ede0';
      ctx.fillRect(21, shoulderY + 15 + lift, 8, 9);
      ctx.strokeRect(21, shoulderY + 15 + lift, 8, 9);
    } else if (fig.prop === 'tray') {
      ctx.beginPath();
      ctx.moveTo(8, shoulderY + 10);
      ctx.lineTo(24, shoulderY + 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(14, shoulderY + 15);
      ctx.lineTo(40, shoulderY + 15);
      ctx.stroke();
      ctx.strokeRect(22, shoulderY + 7, 8, 8);
    }
  }

  ctx.restore();
}

// Distant "carrot people" — one wash blob, two leg lines, one head dot
function drawCarrotPerson(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  phase: number,
  color: string,
  rng: RNG,
  showWash: boolean,
  showInk: boolean
): void {
  const j = () => (rng() - 0.5) * 1.4;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (showWash) {
    paintDab(ctx, 1 + j() * 0.4, -26 + j() * 0.4, 7.5, 16, 0, color, 0.52, rng, 'multiply');
  }
  if (showInk) {
    ctx.fillStyle = rgba(INK_COLOR, 0.72);
    ctx.beginPath();
    ctx.arc(j() * 0.4, -46 + j() * 0.4, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgba(INK_COLOR, 0.72);
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    const sw = Math.sin(phase) * 5;
    ctx.beginPath();
    ctx.moveTo(-2, -16);
    ctx.lineTo(-sw, 0);
    ctx.moveTo(2, -16);
    ctx.lineTo(sw, 0);
    ctx.stroke();
  }
  ctx.restore();
}

// Hand-drawn curling steam / wind lines that draw on and erase from the tail
function drawCurl(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  height: number,
  progress: number,
  alpha: number,
  rng: RNG,
  color = INK_COLOR
): void {
  if (progress <= 0 || progress >= 1) return;
  const head = smoothstep(0.0, 0.55, progress);
  const tail = smoothstep(0.35, 1.0, progress);
  const pts = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    if (f < tail || f > head) continue;
    const px = x + f * len;
    const py = y - Math.sin(f * Math.PI * 2.2) * height + (rng() - 0.5) * 1.4;
    pts.push({ x: px, y: py });
  }
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = rgba(color, alpha * (1 - Math.abs(progress - 0.5) * 0.8));
  ctx.lineWidth = 1.45;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
  ctx.restore();
}

export function renderBoilLayer(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  dpr: number,
  cam: CameraState,
  t: number,
  layerMode: LayerMode,
  washProg: [number, number, number, number]
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);

  const fitScale = Math.min(viewW / PAGE_W, viewH / PAGE_H) * cam.zoom;
  ctx.save();
  ctx.translate(viewW * 0.5 + cam.shakeX, viewH * 0.5 + cam.shakeY);
  ctx.rotate(cam.roll);
  ctx.scale(fitScale, fitScale);
  ctx.translate(-cam.cx * PAGE_W, -cam.cy * PAGE_H);

  // Clip strictly to physical sketchbook paper sheet
  ctx.beginPath();
  ctx.rect(0, 0, PAGE_W, PAGE_H);
  ctx.clip();

  // Quantize animation boil seed at exactly 12 fps!
  const boilFrame = Math.floor(t * 12);
  const rng: RNG = createRng(9001 + boilFrame * 131);

  const showInk = layerMode !== 'wash';
  const showWash = layerMode !== 'ink';
  const washMorning = washProg[0] > 0.1;

  // ── 1. Painted café fascia sign ("CAFÉ DES TILLEULS") once façade ink arrives
  if (t > 7.2 && showInk) {
    const rev = smoothstep(7.2, 8.8, t);
    ctx.save();
    ctx.beginPath();
    ctx.rect(450, 520, 405 * rev, 55);
    ctx.clip();
    ctx.translate(646, 560);
    ctx.rotate(-0.042);
    ctx.font = '600 24px "Caveat", cursive';
    ctx.fillStyle = rgba(INK_COLOR, t > 65 ? 0.55 : 0.84);
    ctx.textAlign = 'center';
    ctx.fillText('Café des Tilleuls', 0, 0);
    ctx.restore();
  }

  // ── 2. Act-driven 12 fps animated figures & distant carrot people ───────────
  // Act I Morning (12.0 – 22.8): Barista steps out with tray, quiet early walker
  if (t >= 11.8 && t < 24.5) {
    const enter = smoothstep(12.2, 13.8, t);
    const fade = 1 - smoothstep(23.0, 24.5, t);
    ctx.save();
    ctx.globalAlpha = enter * fade;
    drawBoilingFigure(
      ctx,
      {
        x: 942 - enter * 46,
        y: 804,
        scale: 1.04,
        facing: -1,
        coatColor: '#c9c2b5', // crisp linen apron over cool sepia shirt
        hairColor: '#4c382e',
        mode: 'stand',
        phase: t * 2.1,
        prop: 'tray',
      },
      rng,
      showWash && washMorning,
      showInk
    );
    ctx.restore();

    // Morning walker gliding softly across the sidewalk
    const wt = clamp((t - 15.0) / 8.5, 0, 1);
    if (wt > 0 && wt < 1) {
      drawBoilingFigure(
        ctx,
        {
          x: 1520 - wt * 1160,
          y: 818,
          scale: 0.94,
          facing: -1,
          coatColor: '#768ca3',
          hairColor: '#3a2c24',
          mode: 'walk',
          phase: t * 5.8,
          prop: 'baguette',
        },
        rng,
        showWash && washProg[0] > 0.25,
        showInk
      );
    }
  }

  // Act II Noon (22.2 – 45.2): Seated patrons, baguette stroller, distant carrot commuters
  if (t >= 22.0 && t < 45.5) {
    const vis = smoothstep(22.2, 23.4, t) * (1 - smoothstep(43.8, 45.4, t));
    ctx.save();
    ctx.globalAlpha = vis;
    // Patron reading newspaper at left table
    drawBoilingFigure(
      ctx,
      {
        x: 492,
        y: 848,
        scale: 0.98,
        facing: 1,
        coatColor: '#b9694f',
        hairColor: '#4a3228',
        mode: 'sit',
        phase: t * 1.4,
        prop: 'paper',
      },
      rng,
      showWash,
      showInk
    );
    // Patron lifting espresso cup across table
    drawBoilingFigure(
      ctx,
      {
        x: 752,
        y: 856,
        scale: 0.98,
        facing: -1,
        coatColor: '#5c7c8a',
        hairColor: '#694a36',
        mode: 'sit',
        phase: t * 1.8,
        prop: 'cup',
      },
      rng,
      showWash,
      showInk
    );

    // Midday stroller moving left → right
    const pt = clamp((t - 25.0) / 14.0, 0, 1);
    if (pt > 0 && pt < 1) {
      drawBoilingFigure(
        ctx,
        {
          x: 240 + pt * 1360,
          y: 830,
          scale: 0.96,
          facing: 1,
          coatColor: '#c9a65a',
          hairColor: '#3a2b25',
          mode: 'walk',
          phase: t * 5.6,
          prop: 'baguette',
        },
        rng,
        showWash,
        showInk
      );
    }

    // Distant carrot people crossing the far avenue depth!
    const cp1 = (t - 22) * 0.065;
    drawCarrotPerson(ctx, 290 + cp1 * 620, 774, 0.78, t * 5.4, '#6e7e94', rng, showWash, showInk);
    drawCarrotPerson(ctx, 1740 - cp1 * 480, 776, 0.75, t * 4.8 + 1.4, '#b86855', rng, showWash, showInk);
    ctx.restore();
  }

  // Act III Golden Hour (44.0 – 64.5): Bracing pedestrian + flapping scarf + gusts & tumbling leaves
  if (t >= 44.0 && t < 65.0) {
    const vis = smoothstep(44.2, 45.2, t) * (1 - smoothstep(63.2, 64.8, t));
    ctx.save();
    ctx.globalAlpha = vis;
    const gShift = smoothstep(49.55, 58.0, t);
    drawBoilingFigure(
      ctx,
      {
        x: 1185 - gShift * 340,
        y: 836,
        scale: 1.0,
        facing: -1,
        coatColor: '#6d6278',
        hairColor: '#3b2922',
        mode: t > 48.0 ? 'brace' : 'walk',
        phase: t * 4.8,
      },
      rng,
      showWash,
      showInk
    );
    ctx.restore();
  }

  // Act IV Night Rain (64.2 – 84.0): Warm silhouetted reader framed inside glowing left café window
  if (t >= 64.0) {
    const vis = smoothstep(64.5, 66.2, t);
    ctx.save();
    ctx.globalAlpha = vis * 0.88;
    drawBoilingFigure(
      ctx,
      {
        x: 562,
        y: 786,
        scale: 0.72,
        facing: 1,
        coatColor: '#2a201b',
        hairColor: '#2a201b',
        mode: 'read',
        phase: t * 0.8,
        prop: 'paper',
        warmSilhouette: true,
      },
      rng,
      showWash,
      showInk
    );
    ctx.restore();
  }

  // ── 3. Drawn Invisible Forces: Espresso Steam, Wind Curls & Tumbling Leaves ─
  // Foreground corner espresso steam (present softly whenever sketched!)
  if (t > 15.6 && showInk) {
    for (let i = 0; i < 2; i++) {
      const sp = ((t * 0.42 + i * 0.5) % 1);
      ctx.save();
      ctx.translate(270 + i * 16, 932);
      ctx.rotate(-Math.PI * 0.5);
      drawCurl(ctx, 0, 0, 48, 6.5, sp, 0.56, rng, INK_COLOR);
      ctx.restore();
    }
  }
  // Café doorway steam plume triggering Morning wash!
  if (t >= 13.4 && t < 24.0 && showInk) {
    for (let i = 0; i < 3; i++) {
      const sp = ((t * 0.55 + i * 0.33) % 1);
      ctx.save();
      ctx.translate(938 + i * 10, 742);
      ctx.rotate(-Math.PI * 0.5);
      drawCurl(ctx, 0, 0, 82, 9, sp, 0.65 * (1 - smoothstep(22, 24, t)), rng, INK_COLOR);
      ctx.restore();
    }
  }

  // Subtle noon breeze curl + golden hour dramatic wind curls & tumbling leaf dabs!
  const windActive = (t >= 23.0 && t <= 28.0) || (t >= SILENCE_END && t <= 59.5);
  if (windActive) {
    const isGust = t >= SILENCE_END;
    const count = isGust ? 6 : 2;
    for (let i = 0; i < count; i++) {
      const speed = isGust ? 0.85 : 0.45;
      const wp = ((t - (isGust ? SILENCE_END : 23)) * speed + i * 0.24) % 1;
      const wy = isGust ? 380 + i * 86 : 440 + i * 150;
      const wx = isGust ? 260 + wp * 420 : 480 + wp * 260;
      if (showInk) {
        drawCurl(ctx, wx, wy, isGust ? 420 : 210, isGust ? 22 : 12, wp, isGust ? 0.72 : 0.44, rng, INK_COLOR);
      }
      // Trailing autumn leaf dabs tumbling on the golden gust!
      if (isGust && showWash) {
        for (let l = 0; l < 4; l++) {
          const lx = wx + wp * 380 + l * 62 + Math.sin(t * 5 + i + l) * 28;
          const ly = wy + Math.cos(t * 6 + i * 2 + l) * 24 + l * 10;
          const col = mixHex('#cf7b34', '#d8a63c', (l % 2) * 0.7);
          paintDab(ctx, lx, ly, 8.5, 4.5, t * 4 + l * 1.4, col, 0.78, rng, 'multiply');
        }
      }
    }
  }

  // ── 4. Act IV Night Rain: slanting sepia rain strokes & wet cobble ripples ──
  if (t >= 64.6) {
    const rVis = smoothstep(64.6, 67.5, t);
    // Raindrops drawn lightly in ink + pale paper-reserve rain highlight streaks
    const rainCount = 46;
    for (let i = 0; i < rainCount; i++) {
      const rxBase = ((i * 197 + 130) % 1760) + 140;
      const speed = 520 + (i % 5) * 95;
      const ry = ((t * speed + i * 133) % 860) + 110;
      const rx = rxBase - (ry - 110) * 0.14;
      if (showInk) {
        ctx.strokeStyle = rgba('#dde3ee', 0.28 * rVis);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 26);
        ctx.stroke();
      }
    }
    // Expanding puddle ripple ellipses on wet cobbles
    for (let i = 0; i < 6; i++) {
      const rp = (t * 0.85 + i * 0.19) % 1;
      const rpx = 420 + ((i * 238) % 1180);
      const rpy = 895 + (i % 3) * 26;
      ctx.strokeStyle = rgba('#e9d4a0', (1 - rp) * 0.42 * rVis);
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.ellipse(rpx, rpy, 6 + rp * 28, 2 + rp * 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle warm lantern breathing shimmer halo
    if (showWash) {
      const pulse = 1 + Math.sin(t * 2.4) * 0.06;
      const g = ctx.createRadialGradient(GEO.lanternX, GEO.lanternY, 4, GEO.lanternX, GEO.lanternY, 150 * pulse);
      g.addColorStop(0, `rgba(255, 240, 178, ${(0.28 * rVis).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(244, 192, 82, ${(0.11 * rVis).toFixed(3)})`);
      g.addColorStop(1, 'rgba(244, 192, 82, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(GEO.lanternX, GEO.lanternY, 150 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── 5. Handwritten Margin Notes & Colophon (left-to-right clip reveal!) ─────
  PAGE_NOTES.forEach((note) => {
    if (t < note.start) return;
    const rev = clamp((t - note.start) / note.duration, 0, 1);
    const fontStr =
      note.font === 'hand'
        ? `600 ${note.size}px "Caveat", cursive`
        : `${note.size}px "Reenie Beanie", cursive`;

    ctx.save();
    ctx.font = fontStr;
    ctx.textBaseline = 'alphabetic';
    const w = ctx.measureText(note.text).width + 24;
    // Left-to-right handwriting reveal clip moving with the camera
    ctx.beginPath();
    ctx.rect(note.x - 6, note.y - note.size * 1.15, w * rev, note.size * 1.65);
    ctx.clip();

    // Very subtle 0.25px pen wobble so handwriting feels alive on the page
    ctx.fillStyle = rgba(INK_COLOR, note.alpha);
    ctx.fillText(note.text, note.x + range(rng, -0.25, 0.25), note.y + range(rng, -0.2, 0.2));
    ctx.restore();
  });

  ctx.restore();
}
