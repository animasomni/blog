/**
 * Supernova 3D Particle & Audio Reactivity Lab — pure closure factory (no ES classes)
 * for lean Rolldown output (~6-7 KB minified), 60fps sprite-bank rendering,
 * 5 morphing 3D geometries, and zero-CORS Web Audio FFT reactivity.
 */

type ShapeId = "icosa" | "torus" | "helix" | "sphere" | "lorenz";
type PaletteId = "aurora" | "solar" | "abyss" | "matrix";
type AudioSourceId = "local" | "synth";
type Rgb = readonly [number, number, number];
type Vec3 = { x: number; y: number; z: number };

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  s: number; u: number; v: number; g: number; sz: number;
  ci: 0 | 1 | 2;
}

interface Shockwave { x: number; y: number; born: number; str: number }
type AudioCtxWin = Window & { webkitAudioContext?: typeof AudioContext };

const { cos, sin, min, max, hypot, floor, sqrt, PI } = Math;
const TAU = PI * 2;
const GOLDEN = PI * (3 - sqrt(5));
const MAX_P = 1000;
const LORENZ_N = 1200;
const TRACK_URL = "/assets/music/使一颗心免于哀伤-哼唱.mp3";
const NOTES = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
const SHAPES: Record<ShapeId, string> = {
  icosa: "二十面体", torus: "星环环面", helix: "双螺旋链", sphere: "斐波那契", lorenz: "洛伦兹",
};
const PALETTES: Record<PaletteId, readonly [readonly [Rgb, Rgb, Rgb], readonly [Rgb, Rgb, Rgb]]> = {
  aurora: [[[56, 246, 255], [155, 114, 255], [244, 63, 142]], [[10, 145, 162], [92, 68, 224], [204, 42, 118]]],
  solar:  [[[253, 224, 71], [251, 146, 60], [244, 63, 142]],  [[180, 118, 12], [202, 88, 16], [190, 24, 93]]],
  abyss:  [[[56, 246, 255], [59, 130, 246], [52, 211, 153]],  [[8, 145, 178], [29, 78, 216], [5, 150, 105]]],
  matrix: [[[52, 211, 153], [56, 246, 255], [251, 191, 36]],  [[5, 150, 105], [14, 116, 144], [180, 118, 12]]],
};

const PHI = (1 + sqrt(5)) / 2;
const VERTS: Vec3[] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map(([x, y, z]) => {
  const l = hypot(x, y, z) / 1.16;
  return { x: x / l, y: y / l, z: z / l };
});

const EDGES: Array<readonly [number, number]> = [];
for (let i = 0; i < 12; i++) {
  for (let j = i + 1; j < 12; j++) {
    if (hypot(VERTS[i].x - VERTS[j].x, VERTS[i].y - VERTS[j].y, VERTS[i].z - VERTS[j].z) < 1.38) EDGES.push([i, j]);
  }
}

let lorenzCache: Float32Array | null = null;
function getLorenz(): Float32Array {
  if (lorenzCache) return lorenzCache;
  const pts = new Float32Array(LORENZ_N * 3);
  let x = 0.1, y = 0, z = 0;
  const h = 0.0065;
  const step = () => {
    const mx = x + 5 * (y - x) * h;
    const my = y + 0.5 * (x * (28 - z) - y) * h;
    const mz = z + 0.5 * (x * y - (8 / 3) * z) * h;
    x += 10 * (my - mx) * h;
    y += (mx * (28 - mz) - my) * h;
    z += (mx * my - (8 / 3) * mz) * h;
  };
  for (let i = 0; i < 360; i++) step();
  for (let i = 0; i < LORENZ_N; i++) {
    step();
    pts[i * 3] = x * 0.064;
    pts[i * 3 + 1] = -(z - 25) * 0.056;
    pts[i * 3 + 2] = y * 0.056;
  }
  return (lorenzCache = pts);
}

const nowMs = () => performance.now();
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const txt = (el: HTMLElement | null, v: string) => { if (el) el.textContent = v; };
const press = (el: Element | null, v: boolean) => el?.setAttribute("aria-pressed", String(v));
const isShape = (v: string | undefined): v is ShapeId => v !== undefined && v in SHAPES;
const isPalette = (v: string | undefined): v is PaletteId => v !== undefined && v in PALETTES;
const isAudioSrc = (v: string | undefined): v is AudioSourceId => v === "local" || v === "synth";

function makeSprite(rgb: Rgb, dark: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const g = c.getContext("2d");
  if (!g) return c;
  const grad = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  grad.addColorStop(0, dark ? "rgba(255,255,255,0.98)" : rgba(rgb, 0.94));
  grad.addColorStop(dark ? 0.22 : 0.3, rgba(rgb, dark ? 0.8 : 0.46));
  grad.addColorStop(0.6, rgba(rgb, 0.13));
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  return c;
}

function rot3(x: number, y: number, z: number, rx: number, ry: number, out: Vec3): void {
  const cy = cos(ry), sy = sin(ry), cx = cos(rx), sx = sin(rx);
  const z1 = -x * sy + z * cy;
  out.x = x * cy + z * sy;
  out.y = y * cx - z1 * sx;
  out.z = y * sx + z1 * cx;
}

export function mountNovaLab(panel: HTMLElement): () => void {
  const q = <T extends HTMLElement = HTMLElement>(s: string) => panel.querySelector<T>(s);
  const all = <T extends HTMLElement = HTMLElement>(s: string) => Array.from(panel.querySelectorAll<T>(s));
  const canvasEl = q<HTMLCanvasElement>("[data-nova-canvas]");
  const ctx2d = canvasEl?.getContext("2d", { alpha: true });
  if (!canvasEl || !ctx2d) return () => {};
  const canvas = canvasEl, ctx = ctx2d;

  const ac = new AbortController();
  const { signal } = ac;
  const onClick = (el: EventTarget | null, fn: () => void) => el?.addEventListener("click", fn, { signal });
  const lorenz = getLorenz();
  const rmq = window.matchMedia("(prefers-reduced-motion: reduce)");

  const statusEl = q("[data-nova-status]");
  const fpsEl = q('[data-nova-kpi="fps"]'), partEl = q('[data-nova-kpi="particles"]');
  const shapeEl = q('[data-nova-kpi="shape"]'), audioKpi = q('[data-nova-kpi="audio"]');
  const denOut = q('[data-nova-val="density"]'), spdOut = q('[data-nova-val="speed"]'), bstOut = q('[data-nova-val="burst"]');
  const denIn = q<HTMLInputElement>('[data-nova-input="density"]');
  const spdIn = q<HTMLInputElement>('[data-nova-input="speed"]');
  const bstIn = q<HTMLInputElement>('[data-nova-input="burst"]');
  const audioBtn = q<HTMLButtonElement>("[data-nova-audio-toggle]");
  const shapeBtns = all<HTMLButtonElement>("[data-nova-shape]");
  const palBtns = all<HTMLButtonElement>("[data-nova-palette]");
  const srcBtns = all<HTMLButtonElement>("[data-nova-audio-src]");

  const picked = (btns: HTMLButtonElement[], k: string) => btns.find((b) => b.getAttribute("aria-pressed") === "true")?.dataset[k];
  const initS = picked(shapeBtns, "novaShape"), initP = picked(palBtns, "novaPalette"), initA = picked(srcBtns, "novaAudioSrc");
  const rawSpd = spdIn ? Number(spdIn.value) : 1;

  let destroyed = false, rafId = 0, width = 0, height = 0, dpr = 1;
  let isLight = document.documentElement.dataset.theme === "light";
  let reduced = rmq.matches, hidden = document.hidden;

  let shape: ShapeId = isShape(initS) ? initS : "icosa";
  let palette: PaletteId = isPalette(initP) ? initP : "aurora";
  let density = max(240, min(MAX_P, Number(denIn?.value) || 560));
  let spinSpeed = Number.isFinite(rawSpd) ? max(0, min(2.5, rawSpd)) : 1;
  let burstPower = max(0.4, min(2.2, Number(bstIn?.value) || 1));

  let simT = 0, lastFrame = nowMs(), autoY = 0.32, rotX = 0.24, rotY = 0, velX = 0, velY = 0;
  let pDown = false, dragging = false, didDrag = false, chargeT = 0;
  let downX = 0, downY = 0, lastX = 0, lastY = 0, chgX = 0, chgY = 0;
  let fpsFrames = 0, fpsLast = lastFrame, lastAudioPct = -1, lastAudioUi = 0;

  let audioSrc: AudioSourceId = isAudioSrc(initA) ? initA : "local";
  let audioOn = false, audioStarting = false, audioTok = 0, synthTimer = 0, synthStep = 0;
  let aCtx: AudioContext | null = null, analyser: AnalyserNode | null = null;
  let freqData: Uint8Array<ArrayBuffer> | null = null, localEl: HTMLAudioElement | null = null;
  let bass = 0, prevBass = 0, energy = 0, lastBeat = 0;
  const bars = new Float32Array(24);
  const waves: Shockwave[] = [];
  const tVec: Vec3 = { x: 0, y: 0, z: 0 }, rA: Vec3 = { x: 0, y: 0, z: 0 }, rB: Vec3 = { x: 0, y: 0, z: 0 };
  let sprites: HTMLCanvasElement[] = [];

  const getCols = () => PALETTES[palette][isLight ? 1 : 0];
  function rebuildSprites(): void {
    const c = getCols();
    sprites = [makeSprite(c[0], !isLight), makeSprite(c[1], !isLight), makeSprite(c[2], !isLight)];
  }

  function targetOf(p: Particle, idx: number, cnt: number, t: number, out: Vec3): void {
    if (shape === "icosa") {
      if (idx % 7 < 5) {
        const [ia, ib] = EDGES[idx % EDGES.length];
        const a = VERTS[ia], b = VERTS[ib];
        const f = (((p.s + t * 0.13 * (idx % 2 ? -1 : 1)) % 1) + 1) % 1;
        const k = 1 + sin(t * 1.9 + p.s * 6) * 0.042;
        out.x = (a.x + (b.x - a.x) * f) * k;
        out.y = (a.y + (b.y - a.y) * f) * k;
        out.z = (a.z + (b.z - a.z) * f) * k;
      } else {
        const ang = p.v * TAU + t * 0.24, r = 1.42 + p.u * 0.54;
        out.x = cos(ang) * r;
        out.y = sin(ang * 2 + p.s * 6) * 0.56;
        out.z = sin(ang) * r;
      }
      return;
    }
    if (shape === "torus") {
      const u = p.g * TAU + t * 0.22, v = p.v * TAU + u * 2;
      const tube = 0.34 + 0.065 * sin(u * 3 - t * 1.4), ring = 0.96 + tube * cos(v);
      out.x = ring * cos(u);
      out.y = tube * sin(v) + 0.14 * sin(u * 3 + t);
      out.z = ring * sin(u);
      return;
    }
    if (shape === "helix") {
      const turns = 2.5 * TAU;
      if (idx % 5 === 4) {
        const f = floor(p.u * 16) / 15, ang = f * turns + t * 0.55, sp = (p.v * 2 - 1) * 0.72;
        out.x = cos(ang) * sp;
        out.y = (f - 0.5) * 2.25;
        out.z = sin(ang) * sp;
      } else {
        const dir = idx % 2 ? -1 : 1, h = (((p.g + t * 0.045 * dir) % 1) + 1) % 1;
        const ang = h * turns + (dir < 0 ? PI : 0) + t * 0.55, rad = 0.72 + (p.s - 0.5) * 0.13;
        out.x = cos(ang) * rad;
        out.y = (h - 0.5) * 2.38;
        out.z = sin(ang) * rad;
      }
      return;
    }
    if (shape === "sphere") {
      const y = 1 - ((idx + 0.5) / cnt) * 2, rr = sqrt(max(0, 1 - y * y));
      const th = GOLDEN * idx + t * 0.16, br = 1.14 + 0.11 * sin(t * 1.9 + y * 3.8 + p.s * 1.4);
      out.x = cos(th) * rr * br;
      out.y = y * br;
      out.z = sin(th) * rr * br;
      return;
    }
    const pos = (((p.g * LORENZ_N + t * 44) % LORENZ_N) + LORENZ_N) % LORENZ_N;
    const i0 = pos | 0, i1 = (i0 + 1) % LORENZ_N, f = pos - i0, j = (p.s - 0.5) * 0.05;
    out.x = lorenz[i0 * 3] + (lorenz[i1 * 3] - lorenz[i0 * 3]) * f + j;
    out.y = lorenz[i0 * 3 + 1] + (lorenz[i1 * 3 + 1] - lorenz[i0 * 3 + 1]) * f + j;
    out.z = lorenz[i0 * 3 + 2] + (lorenz[i1 * 3 + 2] - lorenz[i0 * 3 + 2]) * f;
  }

  let rngS = 20261225 >>> 0;
  const rand = () => ((rngS = (rngS * 1664525 + 1013904223) >>> 0) / 4294967296);
  const particles: Particle[] = [];
  for (let i = 0; i < MAX_P; i++) {
    const p: Particle = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      s: rand(), u: rand(), v: rand(), g: (i * 0.61803398875) % 1,
      sz: i % 7 >= 5 ? 0.75 + rand() * 1.05 : 1 + rand() * 1.9, ci: (i % 3) as 0 | 1 | 2,
    };
    targetOf(p, i, density, 0, tVec);
    p.x = tVec.x; p.y = tVec.y; p.z = tVec.z;
    particles.push(p);
  }

  function snapAll(): void {
    for (let i = 0; i < MAX_P; i++) {
      const p = particles[i];
      targetOf(p, i, density, simT, tVec);
      p.x = tVec.x; p.y = tVec.y; p.z = tVec.z;
      p.vx = p.vy = p.vz = 0;
    }
  }

  function kick(str: number): void {
    for (let i = 0; i < density; i++) {
      const p = particles[i], len = hypot(p.x, p.y, p.z) || 1, k = (0.36 + p.s * 0.72) * str;
      p.vx += (p.x / len) * k;
      p.vy += (p.y / len + (p.s - 0.5) * 0.35) * k;
      p.vz += (p.z / len) * k;
    }
  }

  function pulse(str: number, sx?: number, sy?: number): void {
    if (reduced) {
      txt(statusEl, "已响应冲击波（减弱动态模式静态显示）");
      return render(nowMs());
    }
    if (waves.length >= 4) waves.shift();
    waves.push({ x: sx ?? width * 0.5, y: sy ?? height * 0.5, born: nowMs(), str });
    kick(str);
    txt(statusEl, `已释放冲击波（${str.toFixed(1)}x）`);
  }

  // ---- Audio Reactivity ----
  function syncAudioUi(): void {
    press(audioBtn, audioOn || audioStarting);
    txt(audioBtn, "音频律动");
    for (const b of srcBtns) press(b, b.dataset.novaAudioSrc === audioSrc);
  }

  function cleanupLocal(ctxObj: AudioContext | null, elObj: HTMLAudioElement | null): void {
    if (elObj) {
      try { elObj.pause(); elObj.removeAttribute("src"); elObj.load(); } catch {}
    }
    if (ctxObj && ctxObj.state !== "closed") void ctxObj.close().catch(() => {});
  }

  function stopAudio(silent = false): void {
    audioTok++; audioOn = false; audioStarting = false;
    if (synthTimer) { window.clearInterval(synthTimer); synthTimer = 0; }
    if (localEl) {
      try { localEl.pause(); localEl.removeAttribute("src"); localEl.load(); } catch {}
      localEl = null;
    }
    if (aCtx) {
      const old = aCtx; aCtx = null; analyser = null; freqData = null;
      if (old.state !== "closed") void old.close().catch(() => {});
    }
    bass = prevBass = energy = 0;
    bars.fill(0);
    txt(audioKpi, "0%");
    lastAudioPct = 0;
    syncAudioUi();
    if (!silent) txt(statusEl, "已停止音频律动");
  }

  function playVoice(acx: AudioContext, dst: AudioNode, type: OscillatorType, f0: number, f1: number, peak: number, dur: number): void {
    const t = acx.currentTime, osc = acx.createOscillator(), g = acx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.65);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(dst);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  async function startAudio(): Promise<void> {
    if (destroyed) return;
    const Ctor = window.AudioContext ?? (window as AudioCtxWin).webkitAudioContext;
    if (!Ctor) return txt(statusEl, "浏览器不支持 Web Audio API");

    const src = audioSrc;
    stopAudio(true);
    const tok = ++audioTok;
    audioStarting = true;
    syncAudioUi();
    document.querySelector<HTMLButtonElement>('#music-dock [data-mp-play][data-playing="true"]')?.click();

    let acx: AudioContext | null = null;
    let el: HTMLAudioElement | null = null;

    try {
      const localAcx = new Ctor();
      acx = localAcx;
      const node = localAcx.createAnalyser();
      node.fftSize = 64; node.smoothingTimeConstant = 0.78;
      aCtx = localAcx; analyser = node;
      freqData = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
      const resumeTask = localAcx.state === "suspended" ? localAcx.resume() : Promise.resolve();
      resumeTask.catch(() => {});

      if (src === "local") {
        el = new Audio(TRACK_URL);
        el.loop = true; el.volume = 0.74;
        localEl = el;
        localAcx.createMediaElementSource(el).connect(node);
        node.connect(localAcx.destination);
        await Promise.all([resumeTask, el.play()]);
        if (destroyed || tok !== audioTok) { cleanupLocal(localAcx, el); return; }
      } else {
        const master = localAcx.createGain(), lp = localAcx.createBiquadFilter();
        master.gain.value = 0.38; lp.type = "lowpass"; lp.frequency.value = 1550;
        lp.connect(master); master.connect(node); node.connect(localAcx.destination);
        await resumeTask;
        if (destroyed || tok !== audioTok) { cleanupLocal(localAcx, el); return; }
        synthStep = 0;
        const tickSynth = () => {
          const st = synthStep++, note = NOTES[(st * 2 + (st >> 2)) % NOTES.length];
          if (st % 4 === 0) playVoice(localAcx, master, "sine", 108, 48, 0.52, 0.36);
          playVoice(localAcx, lp, "triangle", note, note, 0.2, 0.42);
          if (st % 2 === 1) playVoice(localAcx, master, "sine", note * 2, note * 2, 0.075, 0.14);
        };
        tickSynth();
        synthTimer = window.setInterval(() => { if (!destroyed && audioOn && aCtx === localAcx) tickSynth(); }, 260);
      }

      audioStarting = false;
      audioOn = true;
      syncAudioUi();
      const label = src === "local" ? "本地曲目《使一颗心免于哀伤》" : "星海合成节拍";
      txt(statusEl, reduced ? `${label}播放中（减弱动态模式静态显示）` : `${label} FFT 律动中`);
    } catch {
      if (destroyed || tok !== audioTok) { cleanupLocal(acx, el); return; }
      stopAudio(true);
      txt(statusEl, "音频启动失败，请重试或切换星海合成节拍");
    }
  }

  // ---- Resize & PNG Export ----
  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    const w = floor(rect.width), h = floor(rect.height);
    if (w <= 1 || h <= 1) {
      width = height = 0; stopLoop();
      if (audioOn || audioStarting) stopAudio(true);
      return;
    }
    const nextDpr = min(window.devicePixelRatio || 1, w <= 680 ? 1.5 : 2);
    if (w === width && h === height && nextDpr === dpr) return;
    width = w; height = h; dpr = nextDpr;
    canvas.width = max(1, Math.round(w * dpr));
    canvas.height = max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(nowMs());
    startLoop();
  }

  function exportPng(): void {
    if (canvas.width <= 1 || canvas.height <= 1) return;
    const off = document.createElement("canvas");
    off.width = canvas.width; off.height = canvas.height;
    const g = off.getContext("2d");
    if (!g) return;
    const cols = getCols();
    g.fillStyle = isLight ? "#f4f6fc" : "#05060b";
    g.fillRect(0, 0, off.width, off.height);
    const bg = g.createRadialGradient(off.width * 0.5, off.height * 0.48, off.width * 0.05, off.width * 0.5, off.height * 0.5, max(off.width, off.height) * 0.72);
    bg.addColorStop(0, rgba(cols[1], isLight ? 0.14 : 0.22));
    bg.addColorStop(0.55, rgba(cols[0], isLight ? 0.08 : 0.1));
    bg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = bg; g.fillRect(0, 0, off.width, off.height);
    g.drawImage(canvas, 0, 0);
    const a = document.createElement("a");
    a.href = off.toDataURL("image/png");
    a.download = `animasomni-nova-${shape}.png`;
    a.click();
    txt(statusEl, `已导出 animasomni-nova-${shape}.png`);
  }

  // ---- Render ----
  function render(now: number): void {
    if (width <= 1 || height <= 1) return;
    const cols = getCols(), wire = cols[isLight ? 1 : 0];
    const cx = width * 0.5, cy = height * 0.48, fov = 3.9;
    const scale = max(1, min(width, height) * 0.295 * (1 + bass * 0.22));

    ctx.clearRect(0, 0, width, height);
    const aura = ctx.createRadialGradient(cx, cy, scale * 0.1, cx, cy, scale * 2.1);
    aura.addColorStop(0, rgba(cols[1], (isLight ? 0.14 : 0.24) + bass * 0.14));
    aura.addColorStop(0.42, rgba(cols[0], isLight ? 0.08 : 0.11));
    aura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = aura; ctx.fillRect(0, 0, width, height);

    const rx = rotX + (reduced ? 0 : sin(simT * 0.38) * 0.09 * min(1, spinSpeed));
    const ry = autoY + rotY;

    const proj = (x: number, y: number, z: number, out: Vec3): boolean => {
      rot3(x, y, z, rx, ry, out);
      if (out.z > fov - 0.35) return false;
      const p = fov / (fov - out.z);
      out.x = cx + out.x * scale * p;
      out.y = cy + out.y * scale * p;
      return true;
    };

    const trace = (n: number, at: (i: number) => boolean) => {
      ctx.beginPath();
      let open = false;
      for (let i = 0; i <= n; i++) {
        if (!at(i)) continue;
        if (!open) { ctx.moveTo(rA.x, rA.y); open = true; } else ctx.lineTo(rA.x, rA.y);
      }
      ctx.stroke();
    };

    const drawRing = (x: number, y: number, r: number, col: Rgb, a: number, lw: number) => {
      ctx.globalAlpha = a; ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    };

    ctx.save();
    if (!isLight) ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(wire, isLight ? 0.22 : 0.26);

    if (shape === "icosa") {
      const vs = VERTS.map((v) => { const o: Vec3 = { x: 0, y: 0, z: 0 }; proj(v.x, v.y, v.z, o); return o; });
      for (const [ia, ib] of EDGES) {
        const a = vs[ia], b = vs[ib], d = max(0, min(1, ((a.z + b.z) * 0.5 + 1.3) / 2.6));
        ctx.strokeStyle = rgba(wire, +(0.11 + d * 0.36).toFixed(3));
        ctx.lineWidth = 0.85 + d * 0.95;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    } else if (shape === "torus") {
      trace(72, (i) => {
        const u = (i / 72) * TAU, a = u * 2 + simT * 0.22, b = u * 3, r = 0.96 + 0.26 * cos(b);
        return proj(r * cos(a), 0.26 * sin(b), r * sin(a), rA);
      });
    } else if (shape === "helix") {
      for (let r = 0; r < 16; r++) {
        const f = r / 15, ang = f * 2.5 * TAU + simT * 0.55, y = (f - 0.5) * 2.25;
        const hx = cos(ang) * 0.72, hz = sin(ang) * 0.72;
        if (proj(hx, y, hz, rA) && proj(-hx, y, -hz, rB)) {
          ctx.beginPath(); ctx.moveTo(rA.x, rA.y); ctx.lineTo(rB.x, rB.y); ctx.stroke();
        }
      }
    } else if (shape === "sphere") {
      for (let ring = 0; ring < 2; ring++) {
        trace(48, (i) => {
          const a = (i / 48) * TAU;
          return proj(ring ? cos(a) * 0.62 : cos(a) * 1.24, ring ? sin(a) * 1.24 : 0, ring ? cos(a) * 1.074 : sin(a) * 1.24, rA);
        });
      }
    } else {
      trace(floor((LORENZ_N - 1) / 3), (i) => proj(lorenz[i * 9], lorenz[i * 9 + 1], lorenz[i * 9 + 2], rA));
    }

    const sizeMul = (width <= 640 ? 4.3 : 5.2) * (1 + bass * 0.35), alphaBase = isLight ? 0.78 : 0.94;
    for (let i = 0; i < density; i++) {
      const p = particles[i];
      rot3(p.x, p.y, p.z, rx, ry, rA);
      if (rA.z > fov - 0.35) continue;
      const persp = fov / (fov - rA.z), sz = p.sz * persp * sizeMul;
      const da = max(0.15, min(1, (rA.z + 1.65) / 2.75));
      const tw = reduced ? 0.9 : 0.74 + 0.26 * sin(simT * 2.3 + p.s * 18);
      ctx.globalAlpha = da * tw * alphaBase;
      ctx.drawImage(sprites[p.ci], cx + rA.x * scale * persp - sz * 0.5, cy + rA.y * scale * persp - sz * 0.5, sz, sz);
    }

    if (pDown && !dragging && !reduced) {
      const chg = min(1, (now - chargeT) / 900);
      drawRing(chgX, chgY, 16 + (1 - chg) * 28, cols[0], 0.32 + chg * 0.55, 1.6 + chg * 1.4);
    }

    for (let i = waves.length - 1; i >= 0 && !reduced; i--) {
      const sw = waves[i], prog = (now - sw.born) / 1250;
      if (prog >= 1) { waves.splice(i, 1); continue; }
      const r = 16 + (1 - Math.pow(1 - prog, 3)) * min(width, height) * 0.52 * min(1.6, sw.str);
      const a = (1 - prog) * 0.7;
      drawRing(sw.x, sw.y, r, cols[0], a, 2.2 * (1 - prog * 0.55));
      drawRing(sw.x, sw.y, r * 0.74, cols[2], a * 0.72, 1.2);
    }
    ctx.restore();

    let maxB = 0;
    for (let i = 0; i < 24; i++) if (bars[i] > maxB) maxB = bars[i];
    if (audioOn || maxB > 0.015) {
      const span = min(width * 0.76, 440), sx0 = (width - span) * 0.5, stepX = span / 24, bw = max(3, stepX * 0.56);
      for (let i = 0; i < 24; i++) {
        const v = bars[i], bh = 2 + v * 44;
        ctx.fillStyle = rgba(cols[i < 8 ? 0 : i < 16 ? 1 : 2], (isLight ? 0.34 : 0.42) + v * 0.48);
        ctx.fillRect(sx0 + i * stepX + (stepX - bw) * 0.5, height - 10 - bh, bw, bh);
      }
    }
  }

  // ---- Loop ----
  function stopLoop(): void { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } }

  function startLoop(): void {
    if (rafId || destroyed || hidden || reduced || width <= 1 || height <= 1) return;
    lastFrame = fpsLast = nowMs(); fpsFrames = 0;

    const tick = (now: number) => {
      rafId = 0;
      if (destroyed || hidden || reduced || width <= 1 || height <= 1) return;
      const dt = min(max(0, now - lastFrame) / 1000, 0.05);
      lastFrame = now; simT += dt; autoY += dt * 0.26 * spinSpeed;

      if (audioOn && analyser && freqData) {
        analyser.getByteFrequencyData(freqData);
        let bSum = 0, tSum = 0;
        for (let i = 0; i < 24; i++) {
          const val = freqData[i] / 255;
          bars[i] += (val - bars[i]) * 0.36;
          tSum += val;
          if (i < 5) bSum += val;
        }
        const b = bSum / 5;
        bass += (b - bass) * 0.28;
        energy += (tSum / 24 - energy) * 0.22;
        if (b - prevBass > 0.13 && b > 0.38 && now - lastBeat > 240) { kick(b * 0.42 * burstPower); lastBeat = now; }
        prevBass = b;
      } else {
        bass *= 0.88; energy *= 0.88;
        for (let i = 0; i < 24; i++) bars[i] *= 0.84;
      }

      if (!dragging) { rotX += velX; rotY += velY; velX *= 0.93; velY *= 0.93; }

      const pull = pDown && !dragging ? 0.88 : 1, morph = min(1, dt * 5.2);
      for (let i = 0; i < density; i++) {
        const p = particles[i];
        targetOf(p, i, density, simT, tVec);
        p.x += (tVec.x * pull - p.x) * morph + p.vx * dt;
        p.y += (tVec.y * pull - p.y) * morph + p.vy * dt;
        p.z += (tVec.z * pull - p.z) * morph + p.vz * dt;
        p.vx *= 0.91; p.vy *= 0.91; p.vz *= 0.91;
      }

      render(now);

      fpsFrames++;
      if (now - fpsLast >= 500) { txt(fpsEl, String(Math.round((fpsFrames * 1000) / (now - fpsLast)))); fpsFrames = 0; fpsLast = now; }
      if (now - lastAudioUi >= 120) {
        const pct = min(100, Math.round(energy * 100));
        if (pct !== lastAudioPct) { txt(audioKpi, `${pct}%`); lastAudioPct = pct; }
        lastAudioUi = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  // ---- Controls & Canvas Interaction ----
  const bindGroup = (btns: HTMLButtonElement[], fn: (b: HTMLButtonElement) => void) => {
    for (const b of btns) onClick(b, () => fn(b));
  };

  bindGroup(shapeBtns, (btn) => {
    const next = btn.dataset.novaShape;
    if (!isShape(next) || next === shape) return;
    shape = next;
    for (const b of shapeBtns) press(b, b === btn);
    txt(shapeEl, SHAPES[shape]);
    if (reduced) { snapAll(); render(nowMs()); } else kick(0.22);
    txt(statusEl, `切换形态：${SHAPES[shape]}`);
  });

  bindGroup(palBtns, (btn) => {
    const next = btn.dataset.novaPalette;
    if (!isPalette(next) || next === palette) return;
    palette = next;
    for (const b of palBtns) press(b, b === btn);
    rebuildSprites(); render(nowMs());
    txt(statusEl, `切换配色：${btn.textContent?.trim() ?? palette}`);
  });

  bindGroup(srcBtns, (btn) => {
    const next = btn.dataset.novaAudioSrc;
    if (!isAudioSrc(next) || next === audioSrc) return;
    audioSrc = next; syncAudioUi();
    if (audioOn || audioStarting) void startAudio();
    else txt(statusEl, `已选音源：${btn.textContent?.trim() ?? next}`);
  });

  onClick(audioBtn, () => (audioOn || audioStarting ? stopAudio() : void startAudio()));
  onClick(q("[data-nova-pulse]"), () => pulse(1.15 * burstPower));
  onClick(q("[data-nova-export]"), exportPng);

  denIn?.addEventListener("input", () => {
    const prev = density;
    density = max(240, min(MAX_P, Number(denIn.value) || 560));
    txt(denOut, String(density)); txt(partEl, String(density));
    if (reduced) { snapAll(); render(nowMs()); }
    else if (density > prev) {
      for (let i = prev; i < density; i++) {
        const p = particles[i];
        targetOf(p, i, density, simT, tVec);
        p.x = tVec.x; p.y = tVec.y; p.z = tVec.z;
      }
    }
  }, { signal });

  spdIn?.addEventListener("input", () => {
    const v = Number(spdIn.value);
    spinSpeed = Number.isFinite(v) ? max(0, min(2.5, v)) : 0;
    txt(spdOut, `${spinSpeed.toFixed(1)}x`);
  }, { signal });

  bstIn?.addEventListener("input", () => {
    burstPower = max(0.4, min(2.2, Number(bstIn.value) || 1));
    txt(bstOut, `${burstPower.toFixed(1)}x`);
  }, { signal });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const rect = canvas.getBoundingClientRect();
    pDown = true; dragging = didDrag = false; chargeT = nowMs();
    downX = lastX = e.clientX; downY = lastY = e.clientY;
    chgX = e.clientX - rect.left; chgY = e.clientY - rect.top;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  }, { signal });

  canvas.addEventListener("pointermove", (e) => {
    if (!pDown) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    if (!dragging && hypot(e.clientX - downX, e.clientY - downY) > 6) dragging = didDrag = true;
    if (dragging) {
      rotY += dx * 0.0085; rotX += dy * 0.0075;
      velY = reduced ? 0 : dx * 0.0028; velX = reduced ? 0 : dy * 0.0024;
      lastX = e.clientX; lastY = e.clientY;
      if (reduced) render(nowMs());
    }
  }, { signal });

  canvas.addEventListener("pointerup", (e) => {
    if (pDown && !didDrag) {
      const rect = canvas.getBoundingClientRect();
      pulse((0.85 + (min(900, nowMs() - chargeT) / 900) * 1.15) * burstPower, e.clientX - rect.left, e.clientY - rect.top);
    }
    pDown = dragging = false;
    try { if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch {}
  }, { signal });

  canvas.addEventListener("pointercancel", () => { pDown = dragging = false; }, { signal });

  canvas.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); pulse(1.15 * burstPower); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); rotY += e.key === "ArrowRight" ? 0.16 : -0.16; if (reduced) render(nowMs()); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); rotX += e.key === "ArrowDown" ? 0.14 : -0.14; if (reduced) render(nowMs()); }
  }, { signal });

  window.addEventListener("animasomni:theme", () => {
    isLight = document.documentElement.dataset.theme === "light";
    rebuildSprites(); render(nowMs());
  }, { signal });

  document.addEventListener("visibilitychange", () => {
    hidden = document.hidden;
    if (hidden) stopLoop(); else startLoop();
  }, { signal });

  rmq.addEventListener("change", (e) => {
    reduced = e.matches;
    if (reduced) {
      stopLoop(); waves.length = 0; velX = velY = 0; snapAll();
      txt(fpsEl, "静态"); render(nowMs());
    } else startLoop();
  }, { signal });

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    stopLoop();
    stopAudio(true);
    ro.disconnect();
    ac.abort();
  }

  document.addEventListener("astro:before-swap", destroy, { signal });
  window.addEventListener("pagehide", () => stopAudio(true), { signal });

  rebuildSprites();
  syncAudioUi();
  txt(denOut, String(density));
  txt(spdOut, `${spinSpeed.toFixed(1)}x`);
  txt(bstOut, `${burstPower.toFixed(1)}x`);
  txt(partEl, String(density));
  txt(shapeEl, SHAPES[shape]);
  txt(audioKpi, "0%");
  if (reduced) txt(fpsEl, "静态");
  resize();

  return destroy;
}
