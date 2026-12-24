import { type BakedScene, PAGE_H, PAGE_W } from './scenePainter';
import { type CameraState, type LayerMode } from './timeline';

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Multiplies cold-press paper tooth × 4 sequential ragged wet-front washes × stroke-order sepia ink
const FRAG_SRC = `
precision mediump float;

varying vec2 vUv;

uniform sampler2D uPaper;
uniform sampler2D uInk;
uniform sampler2D uWash0;
uniform sampler2D uWash1;
uniform sampler2D uWash2;
uniform sampler2D uWash3;
uniform sampler2D uArrival;

uniform vec2 uViewport;   // CSS/device pixels
uniform vec2 uPageSize;   // virtual page pixels (2048 x 1152)
uniform vec2 uCamCenter;  // normalized 0..1
uniform float uCamZoom;
uniform float uCamRoll;
uniform vec2 uShake;      // viewport px

uniform float uInkTime;   // 0..1
uniform vec4 uWashProg;   // progress of each of the 4 washes (0..1.35)
uniform int uLayerMode;   // 0 = combined, 1 = ink only, 2 = wash only

vec2 screenToPage(vec2 uv) {
  vec2 px = uv * uViewport - uViewport * 0.5 - uShake;
  float c = cos(-uCamRoll);
  float s = sin(-uCamRoll);
  vec2 r = vec2(px.x * c - px.y * s, px.x * s + px.y * c);
  float fitScale = min(uViewport.x / uPageSize.x, uViewport.y / uPageSize.y) * uCamZoom;
  // Slightly allow zoom 1.0 to fill nicely while pull-back (0.87) shows walnut desk mat
  vec2 pagePx = r / fitScale + uCamCenter * uPageSize;
  return pagePx / uPageSize;
}

// Compute revealed wash contribution and darkened wet-front band behind the ragged edge
vec3 applyWash(vec3 baseWash, vec3 nextWash, float arrival, float prog) {
  if (prog <= 0.001) return baseWash;
  // Smooth ragged edge width
  float edge = smoothstep(arrival - 0.055, arrival + 0.035, prog);
  // Subtle darkened wet-edge rim right behind the advancing pigment front
  float behind = clamp((prog - arrival) / 0.085, 0.0, 1.0);
  float frontBand = sin(behind * 3.14159265) * step(arrival - 0.03, prog) * step(prog, arrival + 0.095);
  vec3 dampWash = mix(nextWash, nextWash * vec3(0.84, 0.81, 0.86), frontBand * 0.55);
  return mix(baseWash, dampWash, edge);
}

void main() {
  vec2 pUv = screenToPage(vUv);

  // Espresso-walnut studio desk surround when camera pulls back past the sketchbook edges
  vec3 deskBase = vec3(0.11, 0.094, 0.082);
  float deskVig = 1.0 - 0.28 * dot(vUv - 0.5, vUv - 0.5) * 2.2;
  vec3 deskCol = deskBase * deskVig;

  // Soft realistic drop shadow beneath physical sketchbook sheet
  vec2 shadowUv = pUv - vec2(0.008, 0.014);
  float insideShadow =
    smoothstep(-0.025, 0.008, shadowUv.x) *
    smoothstep(1.025, 0.992, shadowUv.x) *
    smoothstep(-0.038, 0.012, shadowUv.y) *
    smoothstep(1.038, 0.988, shadowUv.y);
  vec3 outsideCol = mix(deskCol, deskCol * 0.36, insideShadow * 0.72);

  // Outside the physical cold-press paper bounds
  if (pUv.x < 0.0 || pUv.x > 1.0 || pUv.y < 0.0 || pUv.y > 1.0) {
    gl_FragColor = vec4(outsideCol, 1.0);
    return;
  }

  vec3 paper = texture2D(uPaper, pUv).rgb;
  vec4 arr = texture2D(uArrival, pUv);

  vec3 washCol = vec3(1.0);
  if (uLayerMode != 1) {
    vec3 w0 = texture2D(uWash0, pUv).rgb;
    vec3 w1 = texture2D(uWash1, pUv).rgb;
    vec3 w2 = texture2D(uWash2, pUv).rgb;
    vec3 w3 = texture2D(uWash3, pUv).rgb;

    washCol = applyWash(washCol, w0, arr.r, uWashProg.x);
    washCol = applyWash(washCol, w1, arr.g, uWashProg.y);
    washCol = applyWash(washCol, w2, arr.b, uWashProg.z);
    washCol = applyWash(washCol, w3, arr.a, uWashProg.w);
  }

  // Multiply paper tooth with transparent watercolour washes
  vec3 col = paper * washCol;

  // Sepia fineliner ink revealed strictly in baked stroke order
  if (uLayerMode != 2 && uInkTime > 0.001) {
    vec4 inkSample = texture2D(uInk, pUv);
    float inkA = inkSample.r;
    float drawT = inkSample.g + inkSample.b / 255.0;
    float reveal = smoothstep(drawT - 0.008, drawT + 0.002, uInkTime + 0.001);
    vec3 sepiaInk = vec3(0.172, 0.129, 0.098);
    // Ink sits on top of paper/wash with slight multiply absorption
    float finalInk = inkA * reveal;
    col = mix(col, sepiaInk * (0.9 + 0.15 * paper), finalInk);
  }

  // Subtle physical paper deckle highlight right along sheet border
  float borderDist = min(min(pUv.x, 1.0 - pUv.x) * 1.777, min(pUv.y, 1.0 - pUv.y));
  float edgeWear = smoothstep(0.0, 0.005, borderDist);
  col = mix(col * 0.9, col, edgeWear);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class SketchCompositor {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private textures: WebGLTexture[] = [];
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private scene: BakedScene;

  constructor(canvas: HTMLCanvasElement, scene: BakedScene) {
    this.canvas = canvas;
    this.scene = scene;
    const gl =
      (canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false }) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (gl) {
      this.gl = gl;
      this.initGL(gl);
    } else {
      this.fallbackCtx = canvas.getContext('2d');
    }
  }

  private compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader error: ${log}`);
    }
    return sh;
  }

  private createTextureFromCanvas(gl: WebGLRenderingContext, src: HTMLCanvasElement): WebGLTexture {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    this.textures.push(tex);
    return tex;
  }

  private createTextureFromBytes(
    gl: WebGLRenderingContext,
    bytes: Uint8Array,
    w: number,
    h: number,
    linear = true
  ): WebGLTexture {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    this.textures.push(tex);
    return tex;
  }

  private initGL(gl: WebGLRenderingContext): void {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    this.program = prog;
    gl.useProgram(prog);

    // Full-screen quad
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    // Upload baked textures
    this.createTextureFromCanvas(gl, this.scene.paperCanvas); // unit 0
    this.createTextureFromBytes(gl, this.scene.ink.rgbaData, this.scene.ink.width, this.scene.ink.height, false); // unit 1 (nearest so draw time never blurs!)
    this.createTextureFromCanvas(gl, this.scene.washCanvases[0]); // unit 2
    this.createTextureFromCanvas(gl, this.scene.washCanvases[1]); // unit 3
    this.createTextureFromCanvas(gl, this.scene.washCanvases[2]); // unit 4
    this.createTextureFromCanvas(gl, this.scene.washCanvases[3]); // unit 5
    this.createTextureFromBytes(gl, this.scene.arrivalData, this.scene.arrivalW, this.scene.arrivalH, true); // unit 6

    const names = [
      'uPaper',
      'uInk',
      'uWash0',
      'uWash1',
      'uWash2',
      'uWash3',
      'uArrival',
      'uViewport',
      'uPageSize',
      'uCamCenter',
      'uCamZoom',
      'uCamRoll',
      'uShake',
      'uInkTime',
      'uWashProg',
      'uLayerMode',
    ];
    names.forEach((n) => {
      this.uniforms[n] = gl.getUniformLocation(prog, n);
    });

    gl.uniform1i(this.uniforms.uPaper, 0);
    gl.uniform1i(this.uniforms.uInk, 1);
    gl.uniform1i(this.uniforms.uWash0, 2);
    gl.uniform1i(this.uniforms.uWash1, 3);
    gl.uniform1i(this.uniforms.uWash2, 4);
    gl.uniform1i(this.uniforms.uWash3, 5);
    gl.uniform1i(this.uniforms.uArrival, 6);
    gl.uniform2f(this.uniforms.uPageSize, PAGE_W, PAGE_H);
  }

  public render(
    viewW: number,
    viewH: number,
    dpr: number,
    cam: CameraState,
    inkProgress: number,
    washProg: [number, number, number, number],
    layerMode: LayerMode
  ): void {
    const pw = Math.max(1, Math.round(viewW * dpr));
    const ph = Math.max(1, Math.round(viewH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }

    if (this.gl && this.program) {
      const gl = this.gl;
      gl.viewport(0, 0, pw, ph);
      gl.useProgram(this.program);
      for (let i = 0; i < 7; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      }
      gl.uniform2f(this.uniforms.uViewport, viewW, viewH);
      gl.uniform2f(this.uniforms.uCamCenter, cam.cx, cam.cy);
      gl.uniform1f(this.uniforms.uCamZoom, cam.zoom);
      gl.uniform1f(this.uniforms.uCamRoll, cam.roll);
      gl.uniform2f(this.uniforms.uShake, cam.shakeX, cam.shakeY);
      gl.uniform1f(this.uniforms.uInkTime, inkProgress);
      gl.uniform4f(this.uniforms.uWashProg, washProg[0], washProg[1], washProg[2], washProg[3]);
      gl.uniform1i(this.uniforms.uLayerMode, layerMode === 'combined' ? 0 : layerMode === 'ink' ? 1 : 2);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    // Canvas 2D fallback (if WebGL is unavailable)
    const ctx = this.fallbackCtx;
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1c1815';
    ctx.fillRect(0, 0, viewW, viewH);

    const fitScale = Math.min(viewW / PAGE_W, viewH / PAGE_H) * cam.zoom;
    ctx.save();
    ctx.translate(viewW * 0.5 + cam.shakeX, viewH * 0.5 + cam.shakeY);
    ctx.rotate(cam.roll);
    ctx.scale(fitScale, fitScale);
    ctx.translate(-cam.cx * PAGE_W, -cam.cy * PAGE_H);

    ctx.drawImage(this.scene.paperCanvas, 0, 0);
    if (layerMode !== 'ink') {
      ctx.globalCompositeOperation = 'multiply';
      for (let i = 0; i < 4; i++) {
        if (washProg[i] > 0.01) {
          ctx.globalAlpha = Math.min(1, washProg[i]);
          ctx.drawImage(this.scene.washCanvases[i], 0, 0);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (layerMode !== 'wash' && inkProgress > 0.01) {
      ctx.globalAlpha = Math.min(1, inkProgress * 1.4);
      ctx.drawImage(this.scene.ink.canvas, 0, 0);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  public dispose(): void {
    if (this.gl) {
      const gl = this.gl;
      this.textures.forEach((t) => gl.deleteTexture(t));
      if (this.program) gl.deleteProgram(this.program);
    }
  }
}
