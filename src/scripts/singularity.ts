/**
 * Animasomni Supernova Core — Zero-dependency 60fps Additive-Glow 3D Particle Canvas.
 * Locks the ambient visual to the crystalline "nova" icosahedron lattice with glowing
 * particles flowing along its 30 edges, outer nebula embers, interactive 3D tilt, and
 * click/hold shockwave pulses; dims gracefully to "reading" on long-form article pages.
 */

export type SingularityMode = "nova" | "reading";

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  seed: number;
  angle: number;
  orbitR: number;
  size: number;
  colorIdx: 0 | 1 | 2 | 3; // 0 cyan, 1 violet, 2 rose, 3 gold-white
  layer: number;
}

interface Shockwave {
  x: number;
  y: number;
  born: number;
  duration: number;
  strength: number;
}

interface TrailDot {
  x: number;
  y: number;
  born: number;
}

interface SpriteBank {
  dark: HTMLCanvasElement[];
  light: HTMLCanvasElement[];
}

const PHI = (1 + Math.sqrt(5)) / 2;
const NOVA_VERTS = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map(([x, y, z]) => {
  const l = Math.hypot(x, y, z);
  return { x: (x / l) * 1.15, y: (y / l) * 1.15, z: (z / l) * 1.15 };
});

const NOVA_EDGES: Array<[number, number]> = [];
for (let i = 0; i < NOVA_VERTS.length; i++) {
  for (let j = i + 1; j < NOVA_VERTS.length; j++) {
    const a = NOVA_VERTS[i];
    const b = NOVA_VERTS[j];
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1.32) {
      NOVA_EDGES.push([i, j]);
    }
  }
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeGlowSprite(rgb: [number, number, number], coreWhite: boolean): HTMLCanvasElement {
  const size = 48;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  if (coreWhite) {
    grad.addColorStop(0, "rgba(255,255,255,0.98)");
    grad.addColorStop(0.22, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.78)`);
  } else {
    grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.92)`);
    grad.addColorStop(0.3, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.42)`);
  }
  grad.addColorStop(0.6, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.12)`);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function buildSprites(): SpriteBank {
  return {
    dark: [
      makeGlowSprite([56, 246, 255], true),   // Electric Cyan
      makeGlowSprite([155, 114, 255], true),  // Ultraviolet
      makeGlowSprite([244, 63, 142], true),   // Neon Rose
      makeGlowSprite([251, 191, 36], true),   // Solar Gold
    ],
    light: [
      makeGlowSprite([10, 145, 162], false),
      makeGlowSprite([92, 68, 224], false),
      makeGlowSprite([204, 42, 118], false),
      makeGlowSprite([198, 126, 22], false),
    ],
  };
}

function rotate3(x: number, y: number, z: number, rx: number, ry: number): { x: number; y: number; z: number } {
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y2 = y * cx - z1 * sx;
  const z2 = y * sx + z1 * cx;
  return { x: x1, y: y2, z: z2 };
}

class SingularityEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private host: HTMLElement;
  private sprites: SpriteBank;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private isMobile = false;

  private mode: SingularityMode = "nova";
  private rafId = 0;
  private lastTime = performance.now();
  private simTime = 0;
  private hidden = false;
  private isLight = false;
  private reducedMotion = false;
  private reducedMotionQuery: MediaQueryList;
  private ac = new AbortController();

  private activeCount = 640;
  private lowPower = false;
  private emaDt = 16.7;
  private slowFrames = 0;

  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private trail: TrailDot[] = [];

  private pointerX = 0;
  private pointerY = 0;
  private targetPX = 0;
  private targetPY = 0;
  private mouseX = -9999;
  private mouseY = -9999;

  private dragRotX = 0;
  private dragRotY = 0;
  private scrollPitch = 0;
  private targetScrollPitch = 0;
  private warpOffset = 0;
  private velRotX = 0;
  private velRotY = 0;
  private pointerDown = false;
  private dragging = false;
  private didDrag = false;
  private chargeStart = 0;
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(canvas: HTMLCanvasElement, host: HTMLElement) {
    this.canvas = canvas;
    this.host = host;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("2D context unavailable");
    this.ctx = ctx;
    this.sprites = buildSprites();
    this.hidden = document.hidden;
    this.reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reducedMotion = this.reducedMotionQuery.matches;
    this.host.dataset.reducedMotion = String(this.reducedMotion);

    this.initParticles();
    this.resize(false);
    this.bindEvents();
    this.syncPage(this.readPageMode());
  }

  private readPageMode(): SingularityMode {
    return document.body.dataset.field === "reading" ? "reading" : "nova";
  }

  private computeBaseBudget(): number {
    if (this.isMobile) return 300;
    const cores = navigator.hardwareConcurrency;
    if (cores && cores <= 4) return 420;
    return this.particles.length;
  }

  private initParticles(): void {
    const rand = makeRng(20261225);
    const total = 640;
    this.particles = [];
    for (let i = 0; i < total; i++) {
      // Mod-7 stratification preserves all 3 layers & uniform 30-edge coverage at any budget
      const mod = i % 7;
      const layer = mod < 4 ? 0 : mod < 6 ? 1 : 2;
      const orbitR =
        layer === 0
          ? 0.56 + Math.pow(rand(), 0.72) * 1.15
          : layer === 1
            ? 0.42 + rand() * 0.9
            : 1.45 + rand() * 1.3;
      const angle = rand() * Math.PI * 2;
      const seed = rand();
      const colorIdx: 0 | 1 | 2 | 3 =
        orbitR < 0.78 ? 0 : orbitR < 1.18 ? 1 : rand() > 0.35 ? 2 : 3;

      const p: Particle = {
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        seed,
        angle,
        orbitR,
        size: layer === 2 ? 0.6 + rand() * 1.1 : 0.9 + rand() * 2.1,
        colorIdx,
        layer,
      };
      // Seed directly onto the Nova icosahedron lattice so first paint is instant
      const pos = this.computeTarget(p, i, 0);
      p.x = pos.x;
      p.y = pos.y;
      p.z = pos.z;
      this.particles.push(p);
    }
  }

  public isAttachedTo(canvas: HTMLCanvasElement, host: HTMLElement): boolean {
    return this.canvas === canvas && this.host === host;
  }

  public destroy(): void {
    this.stopLoop();
    this.ac.abort();
  }

  public resize(redraw = true): void {
    this.width = Math.max(1, window.innerWidth || 0);
    this.height = Math.max(1, window.innerHeight || 0);
    this.isMobile = this.width <= 768;
    const baseBudget = this.computeBaseBudget();
    this.activeCount = this.lowPower ? Math.min(this.activeCount, baseBudget) : baseBudget;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2);
    this.canvas.width = Math.max(1, Math.round(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * this.dpr));
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (redraw && this.particles.length) {
      this.render(performance.now());
    }
  }

  public setMode(next: SingularityMode): void {
    this.mode = next;
    this.host.dataset.field = next;
    this.render(performance.now());
    if (next === "reading" && this.shockwaves.length === 0) {
      this.stopLoop();
    } else {
      this.startLoop();
    }
  }

  public syncPage(next: SingularityMode): void {
    this.isLight = document.documentElement.dataset.theme === "light";
    if (!this.reducedMotion) {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      this.targetScrollPitch = (window.scrollY / max) * 0.65;
    }
    this.setMode(next);
  }

  public syncTheme(): void {
    this.isLight = document.documentElement.dataset.theme === "light";
    this.render(performance.now());
  }

  public warp(dir: number): void {
    if (this.mode === "reading" || this.reducedMotion) return;
    this.warpOffset = Math.max(-0.45, Math.min(0.45, this.warpOffset + dir * 0.28));
    this.velRotY += dir * 0.042;
    this.velRotX += dir * 0.014;
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      p.vz += dir * (0.28 + p.seed * 0.55);
    }
    this.startLoop();
  }

  public burst(strength = 1.0, clientX?: number, clientY?: number): void {
    if (this.mode === "reading" || this.reducedMotion) return;
    const { cx, cy } = this.getAnchor();
    const sx = clientX ?? cx;
    const sy = clientY ?? cy;

    if (this.shockwaves.length >= 4) this.shockwaves.shift();
    this.shockwaves.push({
      x: sx,
      y: sy,
      born: performance.now(),
      duration: 1350,
      strength,
    });

    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      const len = Math.hypot(p.x, p.y, p.z) || 1;
      const kick = (0.35 + p.seed * 0.75) * strength;
      p.vx += (p.x / len) * kick;
      p.vy += (p.y / len + (p.seed - 0.5) * 0.4) * kick;
      p.vz += (p.z / len) * kick;
    }
    this.startLoop();
  }

  private resetDynamicMotion(): void {
    this.shockwaves.length = 0;
    this.trail.length = 0;
    this.warpOffset = 0;
    this.velRotX = 0;
    this.velRotY = 0;
    this.dragRotX = 0;
    this.dragRotY = 0;
    this.pointerX = 0;
    this.pointerY = 0;
    this.targetPX = 0;
    this.targetPY = 0;
    this.mouseX = -9999;
    this.mouseY = -9999;
    this.scrollPitch = 0;
    this.targetScrollPitch = 0;
    this.pointerDown = false;
    this.dragging = false;
    this.didDrag = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const pos = this.computeTarget(p, i, this.simTime);
      p.x = pos.x;
      p.y = pos.y;
      p.z = pos.z;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
    }
  }

  private getAnchor(): { cx: number; cy: number; scale: number } {
    if (this.isMobile) {
      const cx = this.width * 0.5;
      const cy = this.height * 0.46;
      const scale = Math.min(this.width * 0.35, 155);
      return { cx, cy, scale };
    }
    const cx = this.width * 0.72;
    const cy = this.height * 0.48;
    const scale = Math.min(this.width * 0.21, this.height * 0.31, 255);
    return { cx, cy, scale };
  }

  private isInteractive(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        "a, button, input, textarea, select, pre, code, table, details, summary, [role='dialog'], .gb-frame, .mp-backdrop"
      )
    );
  }

  private bindEvents(): void {
    const { signal } = this.ac;

    window.addEventListener("resize", () => this.resize(), { passive: true, signal });
    window.addEventListener(
      "scroll",
      () => {
        if (this.reducedMotion || this.mode === "reading") return;
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        this.targetScrollPitch = (window.scrollY / max) * 0.65;
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "pointermove",
      (e) => {
        if (this.reducedMotion) return;
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        if (this.width > 0 && this.height > 0) {
          this.targetPX = (e.clientX / this.width - 0.5) * 2;
          this.targetPY = (e.clientY / this.height - 0.5) * 2;
        }
        if (!this.isMobile && !this.lowPower && this.mode !== "reading") {
          this.trail.push({ x: e.clientX, y: e.clientY, born: performance.now() });
          if (this.trail.length > 18) this.trail.shift();
        }

        if (!this.pointerDown || this.mode === "reading") return;
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        const tdx = Math.abs(e.clientX - this.downX);
        const tdy = Math.abs(e.clientY - this.downY);

        if (!this.dragging && (tdx > 8 || (e.pointerType !== "touch" && tdy > 8))) {
          if (e.pointerType === "touch" && tdy > tdx * 1.1) {
            this.pointerDown = false;
            return;
          }
          this.dragging = true;
          this.didDrag = true;
        }
        if (this.dragging) {
          this.dragRotY += dx * 0.008;
          this.dragRotX += dy * 0.007;
          this.velRotY = dx * 0.0024;
          this.velRotX = dy * 0.002;
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        }
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "pointerdown",
      (e) => {
        if (this.reducedMotion || this.mode === "reading" || this.isInteractive(e.target)) return;
        this.pointerDown = true;
        this.dragging = false;
        this.didDrag = false;
        this.chargeStart = performance.now();
        this.downX = e.clientX;
        this.downY = e.clientY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "pointerup",
      (e) => {
        if (!this.reducedMotion && this.pointerDown && !this.didDrag && !this.isInteractive(e.target)) {
          const heldMs = Math.min(900, performance.now() - this.chargeStart);
          const power = 0.85 + (heldMs / 900) * 1.15;
          this.burst(power, e.clientX, e.clientY);
        }
        this.pointerDown = false;
        this.dragging = false;
      },
      { passive: true, signal }
    );

    window.addEventListener(
      "pointercancel",
      () => {
        this.pointerDown = false;
        this.dragging = false;
      },
      { passive: true, signal }
    );

    document.addEventListener(
      "visibilitychange",
      () => {
        this.hidden = document.hidden;
        if (this.hidden) {
          this.stopLoop();
        } else {
          this.lastTime = performance.now();
          this.slowFrames = 0;
          this.startLoop();
        }
      },
      { signal }
    );

    this.reducedMotionQuery.addEventListener(
      "change",
      (e) => {
        this.reducedMotion = e.matches;
        this.host.dataset.reducedMotion = String(this.reducedMotion);
        if (this.reducedMotion) {
          this.stopLoop();
          this.resetDynamicMotion();
          this.render(performance.now());
        } else {
          this.lastTime = performance.now();
          this.emaDt = 16.7;
          this.slowFrames = 0;
          this.render(performance.now());
          this.startLoop();
        }
      },
      { signal }
    );

    window.addEventListener("animasomni:theme", () => this.syncTheme(), { signal });
  }

  private computeTarget(p: Particle, idx: number, t: number): { x: number; y: number; z: number } {
    if (p.layer < 2) {
      const edge = NOVA_EDGES[idx % NOVA_EDGES.length];
      const a = NOVA_VERTS[edge[0]];
      const b = NOVA_VERTS[edge[1]];
      const frac = (p.seed + t * 0.12 * (idx % 2 === 0 ? 1 : -1) + 10) % 1;
      const pulse = 1 + Math.sin(t * 1.8 + p.seed * 6) * 0.04;
      return {
        x: (a.x + (b.x - a.x) * frac) * pulse,
        y: (a.y + (b.y - a.y) * frac) * pulse,
        z: (a.z + (b.z - a.z) * frac) * pulse,
      };
    }
    const ang = p.angle + t * 0.22;
    return {
      x: Math.cos(ang) * p.orbitR * 0.95,
      y: Math.sin(ang * 2 + p.seed * 6) * 0.65,
      z: Math.sin(ang) * p.orbitR * 0.95,
    };
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private startLoop(): void {
    if (this.rafId || this.hidden || this.reducedMotion) return;
    if (this.mode === "reading" && this.shockwaves.length === 0) return;

    this.lastTime = performance.now();
    const tick = (now: number) => {
      this.rafId = 0;
      if (this.hidden || this.reducedMotion) return;

      const rawDtMs = now - this.lastTime;
      this.lastTime = now;

      // Adaptive frame-budget throttling: step down particles & drop trails on sustained slow frames
      if (rawDtMs > 0 && rawDtMs < 250) {
        this.emaDt = this.emaDt * 0.9 + rawDtMs * 0.1;
        if (this.emaDt > 36) {
          this.slowFrames++;
          if (this.slowFrames > 30) {
            this.lowPower = true;
            this.trail.length = 0;
            if (this.activeCount > 260) {
              this.activeCount = Math.max(260, this.activeCount - 100);
            }
            this.slowFrames = 0;
          }
        } else {
          this.slowFrames = 0;
        }
      }

      const dt = Math.min(Math.max(0, rawDtMs) / 1000, 0.05);
      this.simTime += dt;

      this.pointerX += (this.targetPX - this.pointerX) * 0.07;
      this.pointerY += (this.targetPY - this.pointerY) * 0.07;
      this.scrollPitch += (this.targetScrollPitch - this.scrollPitch) * 0.08;
      this.warpOffset *= 0.91;

      if (!this.dragging) {
        this.dragRotX += this.velRotX;
        this.dragRotY += this.velRotY;
        this.velRotX *= 0.93;
        this.velRotY *= 0.93;
        this.dragRotX *= 0.986;
        this.dragRotY *= 0.986;
      }

      const holding = this.pointerDown && !this.dragging;
      const pull = holding ? 0.92 : 1.0;

      for (let i = 0; i < this.activeCount; i++) {
        const p = this.particles[i];
        const target = this.computeTarget(p, i, this.simTime);
        const tx = target.x * pull;
        const ty = target.y * pull;
        const tz = target.z * pull;

        p.x += (tx - p.x) * Math.min(1, dt * 4.8) + p.vx * dt;
        p.y += (ty - p.y) * Math.min(1, dt * 4.8) + p.vy * dt;
        p.z += (tz - p.z) * Math.min(1, dt * 4.8) + p.vz * dt;
        p.vx *= 0.91;
        p.vy *= 0.91;
        p.vz *= 0.91;
      }

      this.render(now);

      if (this.mode !== "reading" || this.shockwaves.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private render(now: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (w <= 1 || h <= 1) return;

    const anchor = this.getAnchor();
    const cx = anchor.cx;
    const cy = anchor.cy;
    const scale = Math.max(1, anchor.scale * (1 + this.warpOffset * 0.36));
    const isLight = this.isLight;
    const bank = isLight ? this.sprites.light : this.sprites.dark;

    ctx.clearRect(0, 0, w, h);

    // 1. Volumetric aurora backdrop glow behind supernova core
    const aura = ctx.createRadialGradient(cx, cy, scale * 0.12, cx, cy, scale * 2.45);
    if (isLight) {
      aura.addColorStop(0, "rgba(92, 68, 224, 0.14)");
      aura.addColorStop(0.42, "rgba(10, 145, 162, 0.08)");
      aura.addColorStop(1, "rgba(0,0,0,0)");
    } else {
      aura.addColorStop(0, "rgba(139, 92, 246, 0.24)");
      aura.addColorStop(0.35, "rgba(56, 246, 255, 0.11)");
      aura.addColorStop(0.68, "rgba(244, 63, 142, 0.05)");
      aura.addColorStop(1, "rgba(0,0,0,0)");
    }
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    const rx = this.reducedMotion
      ? 0.26
      : 0.26 +
        Math.sin(this.simTime * 0.32) * 0.09 -
        this.pointerY * 0.24 +
        this.scrollPitch +
        this.dragRotX;
    const ry = this.reducedMotion
      ? 0.34
      : this.simTime * 0.18 +
        this.pointerX * 0.34 +
        this.scrollPitch * 1.15 +
        this.dragRotY;
    const fov = 3.8;

    // 2. Glowing Supernova Core icosahedron energy wireframe
    ctx.save();
    if (!isLight) ctx.globalCompositeOperation = "lighter";
    const verts = NOVA_VERTS.map((v) => {
      const rp = rotate3(v.x, v.y, v.z, rx, ry);
      const persp = fov / (fov - rp.z);
      return { x: cx + rp.x * scale * persp, y: cy + rp.y * scale * persp, z: rp.z };
    });
    for (const [ia, ib] of NOVA_EDGES) {
      const a = verts[ia];
      const b = verts[ib];
      const depth = Math.max(0, Math.min(1, ((a.z + b.z) * 0.5 + 1.3) / 2.6));
      ctx.strokeStyle = isLight
        ? `rgba(92, 68, 224, ${(0.12 + depth * 0.35).toFixed(3)})`
        : `rgba(125, 220, 255, ${(0.1 + depth * 0.36).toFixed(3)})`;
      ctx.lineWidth = 0.9 + depth * 0.95;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Additive-blended 3D Volumetric Particle Cloud
    ctx.save();
    if (!isLight) ctx.globalCompositeOperation = "lighter";

    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      const rp = rotate3(p.x, p.y, p.z, rx, ry);
      if (rp.z > fov - 0.4) continue;
      const persp = fov / (fov - rp.z);
      let sx = cx + rp.x * scale * persp;
      let sy = cy + rp.y * scale * persp;

      if (!this.isMobile && !this.reducedMotion && this.mode !== "reading") {
        const mdx = sx - this.mouseX;
        const mdy = sy - this.mouseY;
        const md = Math.hypot(mdx, mdy);
        if (md < 140 && md > 1) {
          const push = ((140 - md) / 140) * 18;
          sx += (mdx / md) * push;
          sy += (mdy / md) * push;
        }
      }

      const depthAlpha = Math.max(0.14, Math.min(1, (rp.z + 1.6) / 2.6));
      const twinkle = this.reducedMotion ? 0.88 : 0.72 + 0.28 * Math.sin(this.simTime * 2.2 + p.seed * 18);
      const drawSize = p.size * persp * (this.isMobile ? 4.4 : 5.4);
      ctx.globalAlpha = depthAlpha * twinkle * (isLight ? 0.72 : 0.92);
      ctx.drawImage(
        bank[p.colorIdx],
        sx - drawSize * 0.5,
        sy - drawSize * 0.5,
        drawSize,
        drawSize
      );
    }

    // 4. Luminous cursor stardust wake (desktop, normal power & motion)
    if (this.trail.length > 0 && !this.lowPower && !this.reducedMotion) {
      this.trail = this.trail.filter((dot) => {
        const age = (now - dot.born) / 420;
        if (age >= 1) return false;
        const sz = (1 - age) * 18;
        ctx.globalAlpha = (1 - age) * (isLight ? 0.28 : 0.45);
        ctx.drawImage(bank[0], dot.x - sz * 0.5, dot.y - sz * 0.5, sz, sz);
        return true;
      });
    }

    // 5. Expanding chromatic shockwave rings on click / hold-release
    if (this.shockwaves.length > 0 && !this.reducedMotion) {
      this.shockwaves = this.shockwaves.filter((sw) => {
        const prog = (now - sw.born) / sw.duration;
        if (prog >= 1) return false;
        const ease = 1 - Math.pow(1 - prog, 3);
        const r = 18 + ease * Math.min(w, h) * 0.48 * Math.min(1.4, sw.strength);
        const alpha = (1 - prog) * 0.65;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = isLight ? "rgba(10,145,162,0.85)" : "rgba(56,246,255,0.95)";
        ctx.lineWidth = 2.2 * (1 - prog * 0.6);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.75;
        ctx.strokeStyle = isLight ? "rgba(204,42,118,0.75)" : "rgba(244,63,142,0.9)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, r * 0.76, 0, Math.PI * 2);
        ctx.stroke();
        return true;
      });
    }

    ctx.restore();
  }
}

declare global {
  interface Window {
    __animasomniField?: SingularityEngine;
  }
}

export function initSingularity(): void {
  const host = document.getElementById("singularity-field");
  const canvas = document.getElementById("singularity-canvas") as HTMLCanvasElement | null;
  if (!host || !canvas) return;
  const mode: SingularityMode =
    document.body.dataset.field === "reading" ? "reading" : "nova";
  if (window.__animasomniField) {
    if (window.__animasomniField.isAttachedTo(canvas, host)) {
      window.__animasomniField.syncPage(mode);
      return;
    }
    window.__animasomniField.destroy();
  }
  try {
    window.__animasomniField = new SingularityEngine(canvas, host);
  } catch {
    host.dataset.ready = "fallback";
  }
}
