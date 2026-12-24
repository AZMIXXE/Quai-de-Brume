import { buildPenCurve, drawPenStrokeInstant, paintDab } from './penEngine';
import { clamp, createRng, INK_COLOR, range, rgba, shadowMix, smoothstep, type RNG } from './rng';
import { HARBOUR_GEO } from './harbourPainter';
import { PAGE_H, PAGE_W } from './scenePainter';
import { type CameraState, type LayerMode, type PageNote } from './timeline';

// 12 fps boiling dynamic overlay for Film 2: Quai de Brume
// Protagonist: ONE bright vermilion-red sailboat (#c9513c) gliding through an ink-only world until the tide blooms!

function drawRedSailboat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  rock: number,
  t: number,
  rng: RNG,
  showInk: boolean
): void {
  const j = () => (rng() - 0.5) * 1.9;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rock);
  ctx.scale(scale, scale);

  // Subtle paper halo behind protagonist so it reads clearly over quay/water lines
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  const halo = ctx.createRadialGradient(0, -34, 6, 0, -34, 78);
  halo.addColorStop(0, 'rgba(244, 237, 224, 0.72)');
  halo.addColorStop(1, 'rgba(244, 237, 224, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -34, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ALWAYS render the protagonist vermilion-red hull even while the rest of the page is ink-only!
  // Misregistered slightly (+2, +1.5) for authentic pen-and-wash feel
  ctx.save();
  ctx.translate(2.0 + j() * 0.4, 1.5 + j() * 0.4);
  ctx.fillStyle = rgba('#c9513c', 0.88);
  ctx.beginPath();
  ctx.moveTo(-48, -14);
  ctx.lineTo(54, -18);
  ctx.quadraticCurveTo(44, 6, 26, 12);
  ctx.lineTo(-34, 12);
  ctx.quadraticCurveTo(-46, 4, -48, -14);
  ctx.closePath();
  ctx.fill();

  // Violet-mixed shadow strip along lower waterline
  ctx.fillStyle = rgba(shadowMix('#c9513c', 0.42), 0.56);
  ctx.beginPath();
  ctx.moveTo(-42, 0);
  ctx.lineTo(44, -2);
  ctx.quadraticCurveTo(38, 8, 26, 12);
  ctx.lineTo(-34, 12);
  ctx.closePath();
  ctx.fill();

  // Tiny fluttering vermilion pennant at masthead!
  const wave = Math.sin(t * 7.2) * 5;
  ctx.fillStyle = rgba('#c9513c', 0.9);
  ctx.beginPath();
  ctx.moveTo(0, -108);
  ctx.lineTo(-26, -102 + wave);
  ctx.lineTo(0, -96);
  ctx.closePath();
  ctx.fill();

  // Billowing crisp paper-white mainsail & jib (reserved brightest value!)
  ctx.fillStyle = '#f8f2e6';
  ctx.beginPath();
  ctx.moveTo(0, -102);
  ctx.quadraticCurveTo(-34 + wave * 0.5, -64, -28, -24);
  ctx.lineTo(0, -24);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(4, -90);
  ctx.quadraticCurveTo(34 + wave * 0.35, -52, 42, -22);
  ctx.lineTo(4, -24);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Dark sepia fineliner strokes framing hull, mast, rigging & billowing sails
  if (showInk) {
    const hull = buildPenCurve(
      [
        { x: -49, y: -14 },
        { x: 55, y: -19 },
        { x: 40, y: 8 },
        { x: -36, y: 12 },
        { x: -49, y: -14 },
      ],
      rng,
      { width: 2.25, alpha: 0.95 }
    );
    drawPenStrokeInstant(ctx, hull, INK_COLOR, 1);

    ctx.strokeStyle = rgba(INK_COLOR, 0.92);
    ctx.lineWidth = 2.05;
    ctx.lineCap = 'round';
    // Mast & boom
    ctx.beginPath();
    ctx.moveTo(0 + j() * 0.3, -18);
    ctx.lineTo(0 + j() * 0.4, -109);
    ctx.moveTo(-29, -24);
    ctx.lineTo(42, -22);
    ctx.stroke();

    // Mainsail outline
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(0, -102);
    ctx.quadraticCurveTo(-35 + wave * 0.5, -64, -28, -24);
    ctx.moveTo(4, -90);
    ctx.quadraticCurveTo(35 + wave * 0.35, -52, 42, -22);
    ctx.stroke();
  }

  // Soft vermilion reflection rippling underneath hull on harbour water
  ctx.fillStyle = rgba('#c9513c', 0.24);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.ellipse(
      Math.sin(t * 4.2 + i * 1.4) * 6,
      20 + i * 8,
      36 - i * 6,
      2.6,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  ctx.restore();
}

function drawMooredDinghy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  bob: number,
  rng: RNG,
  showInk: boolean,
  showWash: boolean
): void {
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(bob * 0.015);
  ctx.scale(scale, scale);
  if (showWash) {
    paintDab(ctx, 2, -4, 30, 8, 0, '#7c8b9c', 0.42, rng, 'multiply');
  }
  if (showInk) {
    const line = buildPenCurve(
      [
        { x: -32, y: -6 },
        { x: 30, y: -8 },
        { x: 22, y: 6 },
        { x: -24, y: 6 },
        { x: -32, y: -6 },
      ],
      rng,
      { width: 1.7, alpha: 0.85 }
    );
    drawPenStrokeInstant(ctx, line, INK_COLOR, 1);
  }
  ctx.restore();
}

function drawSeagull(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  flap: number,
  rng: RNG
): void {
  const j = () => (rng() - 0.5) * 0.9;
  const wing = Math.sin(flap) * 10;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = rgba(INK_COLOR, 0.78);
  ctx.lineWidth = 1.65;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-18 + j(), -wing);
  ctx.quadraticCurveTo(-8, -8 - wing * 0.3, 0, 0);
  ctx.quadraticCurveTo(8, -8 - wing * 0.3, 18 + j(), -wing);
  ctx.stroke();
  ctx.restore();
}

function drawHarbourCarrotWalker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  phase: number,
  rng: RNG,
  showWash: boolean,
  showInk: boolean
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (showWash) {
    paintDab(ctx, 1, -18, 5.5, 11, 0, '#5a6c82', 0.5, rng, 'multiply');
  }
  if (showInk) {
    ctx.fillStyle = rgba(INK_COLOR, 0.72);
    ctx.beginPath();
    ctx.arc(0, -32, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(INK_COLOR, 0.72);
    ctx.lineWidth = 1.25;
    const sw = Math.sin(phase) * 3.5;
    ctx.beginPath();
    ctx.moveTo(-1.5, -10);
    ctx.lineTo(-sw, 0);
    ctx.moveTo(1.5, -10);
    ctx.lineTo(sw, 0);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderHarbourBoilLayer(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  dpr: number,
  cam: CameraState,
  t: number,
  layerMode: LayerMode,
  washProg: [number, number, number, number],
  notes: PageNote[]
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);

  const fitScale = Math.min(viewW / PAGE_W, viewH / PAGE_H) * cam.zoom;
  ctx.save();
  ctx.translate(viewW * 0.5 + cam.shakeX, viewH * 0.5 + cam.shakeY);
  ctx.rotate(cam.roll);
  ctx.scale(fitScale, fitScale);
  ctx.translate(-cam.cx * PAGE_W, -cam.cy * PAGE_H);

  ctx.beginPath();
  ctx.rect(0, 0, PAGE_W, PAGE_H);
  ctx.clip();

  const boilFrame = Math.floor(t * 12);
  const rng: RNG = createRng(15003 + boilFrame * 149);
  const showInk = layerMode !== 'wash';
  const showWash = layerMode !== 'ink';
  const tideArrived = washProg[2] > 0.15;

  // Moored wooden dinghies gently bobbing near the stone quay
  if (t > 9.2) {
    const enter = smoothstep(9.2, 10.6, t);
    ctx.save();
    ctx.globalAlpha = enter;
    drawMooredDinghy(ctx, 560, 694, 0.92, Math.sin(t * 2.1) * 2.2, rng, showInk, showWash && tideArrived);
    drawMooredDinghy(ctx, 738, 718, 1.04, Math.cos(t * 1.9 + 1) * 2.5, rng, showInk, showWash && tideArrived);
    ctx.restore();
  }

  // Distant carrot people strolling along the stone breakwater pier
  if (t > 16.0) {
    const wp = ((t - 16.0) * 0.025) % 1;
    drawHarbourCarrotWalker(ctx, 1140 + wp * 260, 602, 0.82, t * 4.5, rng, showWash && tideArrived, showInk);
    drawHarbourCarrotWalker(ctx, 1340 - wp * 180, 602, 0.78, t * 4.1 + 2, rng, showWash && tideArrived, showInk);
  }

  // ── Hero Protagonist: The Vermilion-Red Sailboat gliding across the harbour!
  if (t >= 11.2) {
    const enter = smoothstep(11.2, 13.0, t);
    const travel = clamp((t - 11.2) / 55.0, 0, 1);
    // Smooth eased journey: starts near moored quay, rounds lighthouse point, sails into open morning sea
    const boatX = 585 + travel * 790;
    const boatY = 742 - Math.sin(travel * Math.PI * 0.6) * 58 + Math.sin(t * 1.8) * 3.5;
    const boatScale = 1.18 - travel * 0.36;
    const boatRock = Math.sin(t * 2.2) * 0.035;

    ctx.save();
    ctx.globalAlpha = enter;

    // Expanding V-shaped ink wake lines trailing behind the red hull
    if (showInk) {
      for (let w = 1; w <= 3; w++) {
        const len = 34 + w * 28;
        ctx.strokeStyle = rgba(INK_COLOR, 0.36 * (1 - w * 0.22));
        ctx.lineWidth = 1.45;
        ctx.beginPath();
        ctx.moveTo(boatX - 28 * boatScale, boatY + 10);
        ctx.lineTo(boatX - (28 + len) * boatScale, boatY + 10 + w * 11);
        ctx.moveTo(boatX - 26 * boatScale, boatY + 6);
        ctx.lineTo(boatX - (26 + len * 0.88) * boatScale, boatY + 6 - w * 5);
        ctx.stroke();
      }
    }

    drawRedSailboat(ctx, boatX, boatY, boatScale, boatRock, t, rng, showInk);
    ctx.restore();
  }

  // Circling ink seagulls flapping at 12 fps
  if (t > 12.0 && showInk) {
    const gVis = smoothstep(12.0, 14.5, t);
    ctx.save();
    ctx.globalAlpha = gVis;
    drawSeagull(ctx, 1180 + Math.sin(t * 0.55) * 165, 290 + Math.cos(t * 0.85) * 28, 0.92, t * 5.2, rng);
    drawSeagull(ctx, 940 + Math.cos(t * 0.42 + 1) * 190, 240 + Math.sin(t * 0.65) * 24, 0.78, t * 4.8 + 1.6, rng);
    drawSeagull(ctx, 1480 - Math.sin(t * 0.38) * 120, 352 + Math.cos(t * 0.72) * 20, 0.66, t * 5.6 + 2.8, rng);
    ctx.restore();
  }

  // Subtle sea-breeze ink curls sweeping out from headland once sailboat moves
  if (t >= 20.0 && t <= 48.0 && showInk) {
    for (let i = 0; i < 3; i++) {
      const p = ((t * 0.36 + i * 0.33) % 1);
      const head = smoothstep(0, 0.5, p);
      const tail = smoothstep(0.4, 1, p);
      const wx = 340 + i * 260 + p * 360;
      const wy = 410 + i * 74;
      ctx.save();
      ctx.strokeStyle = rgba(INK_COLOR, 0.34 * (1 - Math.abs(p - 0.5) * 1.4));
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let started = false;
      for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        if (f < tail || f > head) continue;
        const px = wx + f * 180;
        const py = wy - Math.sin(f * Math.PI * 2) * 8;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if (started) ctx.stroke();
      ctx.restore();
    }
  }

  // Bell buoy gentle ring ripples right as the tide blooms after the silence cue!
  if (t >= 39.56 && t < 50.0) {
    for (let i = 0; i < 3; i++) {
      const rp = ((t - 39.56) * 0.55 + i * 0.33) % 1;
      ctx.strokeStyle = rgba(INK_COLOR, (1 - rp) * 0.45);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(HARBOUR_GEO.buoyX, HARBOUR_GEO.buoyY + 14, 24 + rp * 82, 7 + rp * 20, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Handwritten nautical margin notes & colophon (left-to-right clip reveal!)
  notes.forEach((note) => {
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
    ctx.beginPath();
    ctx.rect(note.x - 6, note.y - note.size * 1.15, w * rev, note.size * 1.65);
    ctx.clip();
    ctx.fillStyle = rgba(INK_COLOR, note.alpha);
    ctx.fillText(note.text, note.x + range(rng, -0.25, 0.25), note.y + range(rng, -0.2, 0.2));
    ctx.restore();
  });

  ctx.restore();
}
