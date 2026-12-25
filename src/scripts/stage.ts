/**
 * Animasomni 3D Spatial Stage & Parallax Camera Engine.
 * - Desktop (> 900px) on Home: 4 acts arranged along the Z-axis with smooth camera fly-through
 *   via mouse wheel, keyboard arrows/PageUp/PageDown/Home/End, or the right-side depth rail.
 * - Smooth rAF-interpolated mouse parallax (--px, --py, --cam-x, --cam-y) for floating room depth.
 * - Mobile (<= 900px): automatically yields to native vertical scrolling with zero scroll hijack.
 */

let cleanupStage: (() => void) | null = null;
let swapHookBound = false;

const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="slider"], [role="dialog"]:not([hidden])';

function isNarrowViewport(): boolean {
  return window.matchMedia("(max-width: 900px), (max-height: 800px)").matches;
}

function isCoarsePointer(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

function resetCameraVars(root: HTMLElement): void {
  root.style.setProperty("--px", "0");
  root.style.setProperty("--py", "0");
  root.style.setProperty("--cam-x", "0deg");
  root.style.setProperty("--cam-y", "0deg");
}

function hasBlockingOverlay(): boolean {
  if (document.documentElement.classList.contains("menu-open")) return true;
  if (
    document.querySelector(
      '[role="dialog"]:not([hidden]), [aria-modal="true"]:not([hidden]), dialog[open]'
    )
  ) {
    return true;
  }
  const music = document.getElementById("music-dock");
  if (music?.classList.contains("is-expanded")) return true;
  return false;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest(EDITABLE_SELECTOR)) return true;
  const active = document.activeElement;
  if (active instanceof Element && active.closest(EDITABLE_SELECTOR)) return true;
  return false;
}

export function initSpatialStage(): void {
  cleanupStage?.();
  cleanupStage = null;

  if (!swapHookBound) {
    swapHookBound = true;
    document.addEventListener("astro:before-swap", () => {
      cleanupStage?.();
      cleanupStage = null;
    });
  }

  const stageEl = document.getElementById("spatial-stage");
  const root = document.documentElement;

  if (!stageEl) {
    document.body.classList.remove("has-stage");
    resetCameraVars(root);
    return;
  }

  const acts = Array.from(stageEl.querySelectorAll<HTMLElement>(".act"));
  if (!acts.length) {
    document.body.classList.remove("has-stage");
    resetCameraVars(root);
    return;
  }

  document.body.classList.add("has-stage");

  const railDots = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".slide-rail [data-stage-go]")
  );
  const goButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-stage-go]"));
  const scrollBar = document.getElementById("page-scroll-bar");
  const stageHint = document.getElementById("stage-nav-hint");
  const ac = new AbortController();
  const { signal } = ac;
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;

  let current = 0;
  let dir = 1;
  let lockUntil = 0;
  let wheelAcc = 0;
  let lastWheelAt = 0;

  // Parallax camera state
  let px = 0;
  let py = 0;
  let cx = 0;
  let cy = 0;
  let camRaf = 0;
  let lastFrame = 0;

  function stopCamera(): void {
    if (camRaf) {
      cancelAnimationFrame(camRaf);
      camRaf = 0;
    }
    lastFrame = 0;
    px = 0;
    py = 0;
    cx = 0;
    cy = 0;
    resetCameraVars(root);
  }

  function applyActClasses(): void {
    const narrow = isNarrowViewport();
    stageEl!.dataset.reducedMotion = String(reducedMotion);
    stageEl!.style.setProperty("--dir", reducedMotion ? "0" : String(dir));

    acts.forEach((act, i) => {
      const isCur = i === current;
      const inactive = !narrow && !isCur;
      // Blur focus inside an outgoing act before marking it inert/aria-hidden
      if (inactive && document.activeElement instanceof HTMLElement && act.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      act.classList.toggle("is-current", isCur);
      act.classList.toggle("is-past", i < current);
      act.classList.toggle("is-future", i > current);
      if (inactive) {
        act.setAttribute("aria-hidden", "true");
      } else {
        act.removeAttribute("aria-hidden");
      }
      act.inert = inactive;
    });

    railDots.forEach((dot) => {
      const idx = Number.parseInt(dot.dataset.stageGo || "-1", 10);
      const isCur = idx === current;
      dot.classList.toggle("is-active", isCur);
      if (isCur) {
        dot.setAttribute("aria-current", "step");
      } else {
        dot.removeAttribute("aria-current");
      }
    });

    if (scrollBar && !narrow) {
      const pct = acts.length > 1 ? current / (acts.length - 1) : 1;
      scrollBar.style.transform = `scaleX(${Math.max(0.06, pct)})`;
    }

    if (stageHint) {
      stageHint.classList.toggle("is-dim", current > 0);
    }
  }

  function go(next: number, instant = false): void {
    const clamped = Math.max(0, Math.min(acts.length - 1, next));
    if (clamped === current) return;

    if (isNarrowViewport()) {
      current = clamped;
      applyActClasses();
      acts[clamped]?.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
      return;
    }

    const now = Date.now();
    if (!instant && now < lockUntil) return;
    lockUntil = now + (reducedMotion ? 180 : 620);

    dir = clamped > current ? 1 : -1;
    current = clamped;
    applyActClasses();

    // Sync the 3D Supernova Core with the camera's Z-axis fly-through (skipped under reduced motion)
    if (!reducedMotion) {
      window.__animasomniField?.warp(dir);
    }
  }

  function step(delta: number): void {
    go(current + delta);
  }

  // Smooth rAF mouse parallax (only active on fine pointers without reduced motion)
  const camSettled = () => Math.abs(px - cx) < 0.0005 && Math.abs(py - cy) < 0.0005;

  function tickCamera(now: number): void {
    if (reducedMotion || isNarrowViewport()) {
      stopCamera();
      return;
    }
    const dt = lastFrame ? Math.min((now - lastFrame) / 16.7, 3) : 1;
    lastFrame = now;
    const k = 1 - Math.pow(1 - 0.085, dt);
    cx += (px - cx) * k;
    cy += (py - cy) * k;

    root.style.setProperty("--px", cx.toFixed(4));
    root.style.setProperty("--py", cy.toFixed(4));
    root.style.setProperty("--cam-x", `${(cx * 3.2).toFixed(3)}deg`);
    root.style.setProperty("--cam-y", `${(-cy * 4.2).toFixed(3)}deg`);

    if (!camSettled()) {
      camRaf = requestAnimationFrame(tickCamera);
    } else {
      camRaf = 0;
      lastFrame = 0;
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (reducedMotion || isCoarsePointer() || isNarrowViewport()) return;
    px = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    py = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    if (!camRaf) camRaf = requestAnimationFrame(tickCamera);
  }

  function onWheel(e: WheelEvent): void {
    if (isNarrowViewport() || hasBlockingOverlay()) return;
    const target = e.target;
    if (target instanceof Element && target.closest('[role="dialog"], .mp-deck, .search-dialog')) return;

    const now = performance.now();
    if (Date.now() < lockUntil) {
      wheelAcc = 0;
      return;
    }
    const raw =
      e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (now - lastWheelAt > 220) wheelAcc = 0;
    lastWheelAt = now;
    wheelAcc += raw;
    if (Math.abs(wheelAcc) < 32) return;

    step(Math.sign(wheelAcc));
    wheelAcc = 0;
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (
      isNarrowViewport() ||
      hasBlockingOverlay() ||
      e.defaultPrevented ||
      e.isComposing ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      isEditableTarget(e.target)
    ) {
      return;
    }

    if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(acts.length - 1);
    }
  }

  function onVisibility(): void {
    if (document.hidden && camRaf) {
      cancelAnimationFrame(camRaf);
      camRaf = 0;
      lastFrame = 0;
    }
  }

  function onResize(): void {
    if (isNarrowViewport() || reducedMotion) {
      stopCamera();
    }
    applyActClasses();
  }

  function onMotionChange(e: MediaQueryListEvent): void {
    reducedMotion = e.matches;
    if (reducedMotion) stopCamera();
    applyActClasses();
  }

  // Bind depth rail dots and any internal [data-stage-go] buttons
  goButtons.forEach((btn) => {
    const idx = Number.parseInt(btn.dataset.stageGo || "0", 10);
    btn.addEventListener("click", () => go(idx, true), { signal });
  });

  // Mobile scroll-spy so state stays synced on narrow screens
  let mobileObs: IntersectionObserver | null = null;
  if ("IntersectionObserver" in window) {
    mobileObs = new IntersectionObserver(
      (entries) => {
        if (!isNarrowViewport()) return;
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const idx = acts.indexOf(entry.target as HTMLElement);
          if (idx >= 0) {
            current = idx;
            railDots.forEach((d) => {
              const isCur = Number.parseInt(d.dataset.stageGo || "-1", 10) === current;
              d.classList.toggle("is-active", isCur);
              if (isCur) d.setAttribute("aria-current", "step");
              else d.removeAttribute("aria-current");
            });
          }
        });
      },
      { rootMargin: "-30% 0px -45% 0px", threshold: 0 }
    );
    acts.forEach((a) => mobileObs?.observe(a));
  }

  window.addEventListener("pointermove", onPointerMove, { passive: true, signal });
  window.addEventListener("wheel", onWheel, { passive: true, signal });
  window.addEventListener("keydown", onKeyDown, { signal });
  window.addEventListener("resize", onResize, { passive: true, signal });
  document.addEventListener("visibilitychange", onVisibility, { signal });
  reducedMotionQuery.addEventListener("change", onMotionChange, { signal });

  // Support deep link hashes like /#notes -> jump straight to matching act
  const hashId = window.location.hash.slice(1);
  if (hashId) {
    const hashIdx = acts.findIndex((a) => a.id === hashId);
    if (hashIdx > 0) current = hashIdx;
  }

  if (reducedMotion) resetCameraVars(root);
  applyActClasses();

  cleanupStage = () => {
    ac.abort();
    mobileObs?.disconnect();
    stopCamera();
    acts.forEach((act) => {
      act.inert = false;
      act.removeAttribute("aria-hidden");
    });
    document.body.classList.remove("has-stage");
  };
}
