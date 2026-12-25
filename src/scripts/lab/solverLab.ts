/**
 * Solver & Pruning Interactive Lab — lean closure factory (zero ES classes).
 * Mode 1: N-Queens Backtracking vs Feasibility Pruning vs MRV+Forward Checking.
 * Mode 2: 5x7 Timefold-style Hard/Medium/Soft shift scheduling sandbox.
 */

type Mode = "pruning" | "schedule";
type Strat = "brute" | "feasible" | "mrv";
type Algo = "construction" | "localsearch";
type ScoreKind = "long" | "bigdecimal";
interface MrvFrame { r: number; cols: number[]; i: number }
interface Bench { ms: number; b: number; f: number; m: number }
interface Pt { h: number; m: number; s: number; gc?: boolean }

const EMPS = ["林汐", "周衍", "陈默", "苏澄", "顾言"] as const;
const DAY_C = "一二三四五六日";
const SHIFTS = "休早中夜";
// [bg, cellA, cellB, grid, text, muted, cyan, violet, rose, gold]
const PAL_L = ["#f7f8fd", "#fff", "#e9edf8", "#101424", "#101424", "#4f5a76", "#0b5e76", "#6d28d9", "#be185d", "#92400e"] as const;
const PAL_D = ["#080a14", "#17142a", "#0b0e1c", "#a78bfa", "#f3f6fc", "#939db8", "#38f6ff", "#a78bfa", "#f43f8e", "#fbbf24"] as const;
const F = Math.floor, M = Math.max, N = Math.min;
const rnd = (k: number): number => (Math.random() * k) | 0;
const pop = (x: number): number => { let k = 0; for (; x; x &= x - 1) k++; return k; };
const cmp3 = (a: number, b: number, c: number, d: number, e: number, f: number): number =>
  a !== d ? a - d : b !== e ? b - e : c - f;

export function mountSolverLab(panel: HTMLElement): () => void {
  const rCvs = panel.querySelector<HTMLCanvasElement>("[data-sl-canvas]");
  const rCtx = rCvs?.getContext("2d") ?? null;
  if (!rCvs || !rCtx) return () => {};
  const cvs = rCvs, g = rCtx;

  const ac = new AbortController(), { signal } = ac;
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = mq.matches, dead = false;
  const q = <T extends Element>(s: string) => panel.querySelector<T>(s);
  const qa = <T extends Element>(s: string) => Array.from(panel.querySelectorAll<T>(s));
  const on = (el: EventTarget, ev: string, fn: (e: Event) => void): void => el.addEventListener(ev, fn, { signal });
  const kLbl = qa<HTMLElement>("[data-sl-klabel]"), kVal = qa<HTMLElement>("[data-sl-kval]");
  const statusEl = q<HTMLElement>("[data-sl-status]");
  const playBtn = q<HTMLButtonElement>("[data-sl-play]"), sPlayBtn = q<HTMLButtonElement>("[data-sl-splay]");
  const rootEl = panel.matches("[data-solver-lab]") ? panel : q<HTMLElement>("[data-solver-lab]");

  // Hydrate persisted DOM state (tab round-trips) and one-shot #schedule deep-link
  const reqMode = panel.dataset.requestedMode;
  if (reqMode !== undefined) delete panel.dataset.requestedMode;
  const domMode = q<HTMLElement>('[data-sl-mode][aria-pressed="true"]')?.dataset.slMode;
  const domStrat = q<HTMLElement>('[data-sl-strat][aria-pressed="true"]')?.dataset.slStrat;
  const domAlgo = q<HTMLElement>('[data-sl-algo][aria-pressed="true"]')?.dataset.slAlgo;
  const domSk = q<HTMLElement>('[data-sl-scoretype][aria-pressed="true"]')?.dataset.slScoretype;
  const nIn = q<HTMLInputElement>("[data-sl-n]");
  const spdIn = q<HTMLInputElement>("[data-sl-speed]");

  let mode: Mode = (reqMode ?? domMode ?? rootEl?.dataset.initialMode) === "schedule" ? "schedule" : "pruning";
  let W = 0, H = 0, dpr = 1, run = false, raf = 0, tid = 0, lastT = 0;

  // Mode 1 state
  let n = N(10, M(6, Number(nIn?.value) || 8));
  let strat: Strat = domStrat === "brute" || domStrat === "mrv" || domStrat === "feasible" ? domStrat : "feasible";
  let spd = N(100, M(1, Number(spdIn?.value) || 55));
  let bd = new Int8Array(n).fill(-1), nxtC = new Int8Array(n);
  let row = 0, usedC = 0, stk: MrvFrame[] = [], placed = 0, needF = true;
  let exp = 0, prn = 0, btk = 0, solved = false, baseN = 0;
  let act: [number, number] | null = null, actK = 0;
  let conf: [[number, number], [number, number]] | null = null, prnCell: [number, number] | null = null;
  let deadR = -1, mrvR = -1, bench: Bench | null = null, pMsg = "";

  // Mode 2 state
  const grid = new Uint8Array(35), initG = new Uint8Array(35), bestG = new Uint8Array(35);
  const unav = new Uint8Array(35), prefs = new Uint8Array(5);
  const fat: Array<[number, number]> = [], hits: Array<[number, number]> = [], miss = [0, 0, 0, 0, 0, 0, 0];
  let algo: Algo = domAlgo === "construction" || domAlgo === "localsearch" ? domAlgo : "localsearch";
  let sk: ScoreKind = domSk === "bigdecimal" || domSk === "long" ? domSk : "long";
  let iter = 0, iterLimit = 480, temp = 120, stag = 0, cIdx = 0;
  let cH = 0, cM = 0, cS = 0, bH = 0, bM = 0, bS = 0;
  let pts: Pt[] = [], moved: Array<[number, number]> = [], hov: [number, number] | null = null;
  let gcEnd = 0, gcMs = 0, gcFl = 0, lastGc = -1, rate = 0, sMsg = "";
  let mb = { x: 0, y: 0, cw: 0, ch: 0 };

  // Canvas helpers
  const rect = (x: number, y: number, w: number, h: number, fl: string, st?: string, lw = 1, r = 0, a = 1): void => {
    const draw = (f: boolean): void => {
      if (r) { g.beginPath(); g.roundRect(x, y, w, h, r); if (f) g.fill(); else g.stroke(); }
      else if (f) g.fillRect(x, y, w, h); else g.strokeRect(x, y, w, h);
    };
    if (fl) { g.save(); if (a < 1) g.globalAlpha = a; g.fillStyle = fl; draw(true); g.restore(); }
    if (st) { g.strokeStyle = st; g.lineWidth = lw; draw(false); }
  };
  const txt = (s: string, x: number, y: number, col: string, sz = 11, al: CanvasTextAlign = "center", m = 0): void => {
    g.font = `${m ? 500 : 600} ${sz}px ${m ? "ui-monospace,monospace" : "system-ui,sans-serif"}`;
    g.fillStyle = col; g.textAlign = al; g.fillText(s, x, y);
  };
  const seg = (x1: number, y1: number, x2: number, y2: number, col: string, lw = 1, d?: number[]): void => {
    g.save(); g.strokeStyle = col; g.lineWidth = lw; if (d) g.setLineDash(d);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.restore();
  };
  const dot = (x: number, y: number, r: number, col: string): void => {
    g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };

  // Mode 1 helpers
  const legalMask = (r0: number): number => {
    let blk = 0;
    for (let r = 0; r < n; r++) {
      const c = bd[r]; if (c < 0) continue;
      const d = Math.abs(r0 - r);
      blk |= (1 << c) | (c + d < n ? 1 << (c + d) : 0) | (c >= d ? 1 << (c - d) : 0);
    }
    return ((1 << n) - 1) & ~blk;
  };
  const pickMrv = (): { dead: number; r: number; cols: number[] } => {
    let bestR = -1, bestC = n + 1, mask = 0;
    const mid = (n - 1) * 0.5;
    for (let r = 0; r < n; r++) {
      if (bd[r] >= 0) continue;
      const m = legalMask(r), cnt = pop(m);
      if (!cnt) return { dead: r, r: -1, cols: [] };
      if (cnt < bestC || (cnt === bestC && Math.abs(r - mid) < Math.abs(bestR - mid))) { bestC = cnt; bestR = r; mask = m; }
    }
    const cols: number[] = [];
    for (let c = 0; c < n; c++) if (mask & (1 << c)) cols.push(c);
    cols.sort((a, x) => Math.abs(a - mid) - Math.abs(x - mid));
    return { dead: -1, r: bestR, cols };
  };

  // Mode 2 evaluator (zero alloc when collect=false)
  const evalSched = (arr: Uint8Array, collect = false): [number, number, number] => {
    let h = 0, sf = 0, sq = 0;
    if (collect) { fat.length = 0; hits.length = 0; }
    for (let e = 0; e < 5; e++) {
      const b = e * 7, pf = prefs[e];
      let cnt = 0;
      for (let d = 0; d < 7; d++) {
        const s = arr[b + d], lk = unav[b + d];
        if (lk && s) { h -= 10; if (collect) hits.push([e, d]); }
        if (s) { cnt++; if (!lk && (pf & (1 << s))) sf += 3; }
        if (d < 6 && s === 3 && arr[b + d + 1] === 1) { h -= 10; if (collect) fat.push([e, d]); }
      }
      sq += (cnt - 4.2) ** 2;
    }
    for (let d = 0; d < 7; d++) {
      let seen = 0, ms = 0;
      for (let e = 0; e < 5; e++) { const i = e * 7 + d; if (arr[i] && !unav[i]) seen |= 1 << arr[i]; }
      for (let s = 1; s <= 3; s++) if (!(seen & (1 << s))) { h -= 10; ms |= 1 << s; }
      if (collect) miss[d] = ms;
    }
    return [h, -Math.round(sq * 3), sf];
  };

  const refresh = (): void => { [cH, cM, cS] = evalSched(grid, true); };
  const pushPt = (gc = false): void => {
    pts.push({ h: cH, m: cM, s: cS, gc });
    if (pts.length > 180) pts = pts.filter((_, i) => !i || i === pts.length - 1 || i % 2 === 1);
  };
  const syncBtns = (): void => {
    if (playBtn) playBtn.textContent = run && mode === "pruning" ? "暂停" : solved ? "重播" : "开始";
    if (sPlayBtn) sPlayBtn.textContent = run && mode === "schedule" ? "暂停" : "开始求解";
    statusEl?.setAttribute("aria-live", run ? "off" : "polite");
  };
  const stop = (): void => {
    run = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (tid) { window.clearTimeout(tid); tid = 0; }
    syncBtns();
  };
  const hud = (): void => {
    const p = performance.now() < gcEnd;
    const pct = strat === "brute" ? "0.0%"
      : solved ? `${M(0, (1 - exp / M(1, baseN)) * 100).toFixed(1)}%`
      : exp + prn ? `${((prn / (exp + prn)) * 100).toFixed(1)}%` : "0.0%";
    const items: Array<[string, string, string]> = mode === "pruning"
      ? [
          ["已探索节点", exp.toLocaleString(), "cyan"],
          ["剪枝跳过", prn.toLocaleString(), "violet"],
          ["回溯次数", btk.toLocaleString(), "rose"],
          ["剪枝压缩率", pct, "gold"],
        ]
      : [
          ["Hard 分数", String(cH), cH < 0 ? "rose" : "cyan"],
          ["Medium 分数", String(cM), "violet"],
          ["Soft 分数", cS > 0 ? `+${cS}` : String(cS), "gold"],
          ["求解速度", p ? "GC 停顿" : rate > 0 ? `${Math.round(rate).toLocaleString()} 步/s` : "—", sk === "bigdecimal" ? (p ? "rose" : "gold") : "cyan"],
        ];
    items.forEach(([l, v, t], i) => {
      if (kLbl[i]) kLbl[i].textContent = l;
      if (kVal[i]) { kVal[i].textContent = v; kVal[i].dataset.tone = t; }
    });
    if (statusEl) statusEl.textContent = mode === "pruning" ? pMsg : sMsg;
  };

  // ---------- Mode 1: Stepper & Sync Benchmark ----------
  const clearP = (): void => {
    bd = new Int8Array(n).fill(-1); nxtC = new Int8Array(n);
    row = 0; usedC = 0; stk = []; placed = 0; needF = true;
    exp = 0; prn = 0; btk = 0; solved = false;
    act = null; actK = 0; conf = null; prnCell = null; deadR = -1; mrvR = -1;
  };

  const stepP = (silent = false): boolean => {
    if (solved) return false;
    if (!silent) { bench = null; conf = null; prnCell = null; deadR = -1; }
    if (strat !== "mrv") {
      const br = strat === "brute";
      if (row === n) {
        if (br) {
          let a1 = 0, a2 = 0, bad = false;
          for (let i = 0; i < n; i++) {
            const p1 = 1 << (i - bd[i] + n), p2 = 1 << (i + bd[i]);
            if ((a1 & p1) || (a2 & p2)) { bad = true; break; }
            a1 |= p1; a2 |= p2;
          }
          if (bad) {
            if (!silent) {
              outer: for (let r1 = 0; r1 < n; r1++) for (let r2 = r1 + 1; r2 < n; r2++) {
                if (r1 - bd[r1] === r2 - bd[r2] || r1 + bd[r1] === r2 + bd[r2]) {
                  conf = [[r1, bd[r1]], [r2, bd[r2]]]; act = [r2, bd[r2]]; actK = 2;
                  pMsg = `叶冲突(${r1 + 1},${bd[r1] + 1})-(${r2 + 1},${bd[r2] + 1})→回溯`; break outer;
                }
              }
            }
            btk++; row = n - 1; usedC &= ~(1 << bd[row]); bd[row] = -1;
            return true;
          }
        }
        solved = true; act = null; conf = null; prnCell = null; deadR = -1;
        pMsg = `完成！暴力回溯 ${exp.toLocaleString()} 节点`;
        return false;
      }
      let c = -1;
      if (br) { for (let k = nxtC[row]; k < n; k++) if (!(usedC & (1 << k))) { c = k; nxtC[row] = k + 1; break; } }
      else if (nxtC[row] < n) c = nxtC[row]++;
      if (c >= 0) {
        if (!br) {
          for (let r = 0; r < row; r++) {
            const qc = bd[r];
            if (qc === c || row - c === r - qc || row + c === r + qc) {
              prn++;
              if (!silent) {
                const k = qc === c ? "同列" : row - c === r - qc ? "主对角" : "副对角";
                act = [row, c]; prnCell = [row, c]; conf = [[r, qc], [row, c]]; actK = 2;
                pMsg = `(${row + 1},${c + 1}) ${k}冲突→剪枝`;
              }
              return true;
            }
          }
        }
        bd[row] = c; if (br) usedC |= 1 << c; exp++; row++;
        if (!br && row === n) {
          solved = true; conf = null; prnCell = null; deadR = -1; act = [row - 1, c]; actK = 1;
          pMsg = `完成！剪枝 ${exp} 节点 (-${M(0, (1 - exp / M(1, baseN)) * 100).toFixed(1)}%)`;
          return false;
        }
        if (row < n) nxtC[row] = 0;
        if (!silent) { act = [row - 1, c]; actK = 1; pMsg = br ? `试探(${row},${c + 1})·未查对角` : `(${row},${c + 1}) 合法落子`; }
        return true;
      }
      btk++; row--; if (row < 0) return false;
      const pc = bd[row]; if (br) usedC &= ~(1 << pc); bd[row] = -1;
      if (!silent) { act = [row, pc]; actK = 3; pMsg = `第${row + 2}行无解→回溯(${row + 1},${pc + 1})`; }
      return true;
    }

    if (needF) {
      const pk = pickMrv();
      if (pk.dead >= 0) {
        prn++; btk++;
        const top = stk[stk.length - 1];
        if (top) { if (!silent) act = [top.r, bd[top.r]]; bd[top.r] = -1; placed--; }
        needF = false;
        if (!silent) { deadR = pk.dead; actK = 2; pMsg = `前向检验：第${pk.dead + 1}行域=0→剪枝`; }
        return true;
      }
      if (pk.r < 0) return false;
      prn += n - pk.cols.length; stk.push({ r: pk.r, cols: pk.cols, i: 0 }); needF = false;
    }
    const top = stk[stk.length - 1];
    if (!top) return false;
    if (top.i < top.cols.length) {
      const c = top.cols[top.i++];
      bd[top.r] = c; placed++; exp++; needF = true;
      if (placed === n) {
        solved = true; conf = null; prnCell = null; deadR = -1; mrvR = top.r; act = [top.r, c];
        pMsg = `完成！MRV 仅 ${exp} 节点 (-${M(0, (1 - exp / M(1, baseN)) * 100).toFixed(1)}%)`;
        return false;
      }
      if (!silent) { mrvR = top.r; act = [top.r, c]; actK = 4; pMsg = `MRV 第${top.r + 1}行(域${top.cols.length})→(${top.r + 1},${c + 1})`; }
      return true;
    }
    stk.pop(); btk++;
    const par = stk[stk.length - 1];
    if (!par) return false;
    const pc = bd[par.r]; bd[par.r] = -1; placed--;
    if (!silent) { act = [par.r, pc]; mrvR = par.r; actK = 3; pMsg = `第${top.r + 1}行耗尽→回溯(${par.r + 1},${pc + 1})`; }
    return true;
  };

  const solveFast = (s: Strat): number => {
    const prev = strat; strat = s; clearP();
    while (stepP(true)) { /* sync run */ }
    const r = exp; strat = prev; return r;
  };
  const resetP = (reBase = false): void => {
    stop(); if (reBase || !baseN) baseN = solveFast("brute");
    clearP(); bench = null; pMsg = `${n}×${n} 就绪（暴力基准 ${baseN.toLocaleString()} 节点）`;
    hud(); syncBtns(); render();
  };

  // ---------- Mode 2: Schedule ----------
  const resetS = (msg?: string): void => {
    stop(); grid.set(initG); refresh(); bestG.set(grid); bH = cH; bM = cM; bS = cS;
    iter = 0; iterLimit = 480; temp = 120; stag = 0; cIdx = 0; moved = [];
    gcEnd = 0; gcFl = 0; lastGc = -1; rate = 0; pts = [{ h: cH, m: cM, s: cS }];
    sMsg = msg ?? `已重置 · Hard=${cH} Med=${cM} Soft=+${cS}`;
    hud(); syncBtns(); render();
  };

  const genPuzzle = (): void => {
    stop(); grid.fill(0); unav.fill(0);
    const tpl = [2, 6, 8, 12, 10], rot = rnd(5), ds = [0, 1, 2, 3, 4, 5, 6];
    for (let e = 0; e < 5; e++) prefs[e] = tpl[(e + rot) % 5];
    for (let i = 6; i > 0; i--) { const j = rnd(i + 1); [ds[i], ds[j]] = [ds[j], ds[i]]; }
    for (let k = 0; k < 4; k++) unav[((k + rot) % 5) * 7 + ds[k]] = 1;
    for (let e = 0; e < 5; e++) {
      for (let d = 0; d < 7; d++) grid[e * 7 + d] = e < 3 ? (d % 2 ? 1 : 3) : e === 3 ? (d % 3 ? 0 : 2) : (d === 2 || d === 5 ? 2 : 0);
      if (grid[e * 7 + 1] === 3) grid[e * 7 + 1] = 1;
      if (grid[e * 7 + 4] === 2) grid[e * 7 + 4] = 0;
    }
    for (let i = 0; i < 35; i++) if (unav[i] && !grid[i]) grid[i] = 1 + (i % 3);
    initG.set(grid); resetS("难题就绪（夜→早/禁排/缺班）· 点「开始求解」或点格子编辑");
  };

  const stepConstruct = (): boolean => {
    if (cIdx >= 35) return false;
    const d = F(cIdx / 5), e = cIdx % 5, i = e * 7 + d;
    if (unav[i]) grid[i] = 0;
    else {
      let best = 0, bh = -1e9, bm = -1e9, bs = -1e9;
      for (let s = 0; s <= 3; s++) {
        grid[i] = s; const [h, m, sf] = evalSched(grid);
        if (cmp3(h, m, sf, bh, bm, bs) > 0) { bh = h; bm = m; bs = sf; best = s; }
      }
      grid[i] = best;
    }
    cIdx++; iter++; refresh();
    if (cmp3(cH, cM, cS, bH, bM, bS) > 0) { bestG.set(grid); bH = cH; bM = cM; bS = cS; }
    moved = [[e, d]]; pushPt();
    if (cIdx >= 35) { sMsg = `贪心完成 · Hard=${cH} Med=${cM} Soft=+${cS}（切局部搜索寻优）`; return false; }
    sMsg = `贪心(${cIdx}/35) ${EMPS[e]}周${DAY_C[d]}→${SHIFTS[grid[i]]} Hard=${cH}`;
    return true;
  };

  const stepLocal = (budget: number): { ev: number; done: boolean } => {
    let ev = 0, acc = false, mv: Array<[number, number]> = [];
    for (let t = 0; t < budget; t++) {
      let i1 = 0, i2 = -1, o1 = 0, o2 = 0, e1 = rnd(5), d1 = rnd(7), e2 = 0, d2 = 0;
      if (Math.random() < (cH ? 0.25 : 0.45)) {
        const sd = Math.random() < 0.65;
        d2 = sd ? d1 : (d1 + 1 + rnd(6)) % 7; e2 = sd ? (e1 + 1 + rnd(4)) % 5 : e1;
        i1 = e1 * 7 + d1; i2 = e2 * 7 + d2;
        if (unav[i1] || unav[i2] || grid[i1] === grid[i2]) continue;
        o1 = grid[i1]; o2 = grid[i2]; grid[i1] = o2; grid[i2] = o1;
      } else {
        let ns = rnd(4);
        if (cH < 0 && rnd(2)) {
          if (hits.length) { [e1, d1] = hits[rnd(hits.length)]; ns = 0; }
          else if (fat.length) { const [fe, fd] = fat[rnd(fat.length)]; e1 = fe; d1 = fd + rnd(2); ns = rnd(2) ? 2 : 0; }
          else {
            const md = [0, 1, 2, 3, 4, 5, 6].filter((dd) => miss[dd]);
            if (md.length) {
              d1 = md[rnd(md.length)]; ns = miss[d1] & 2 ? 1 : miss[d1] & 4 ? 2 : 3;
              const av = [0, 1, 2, 3, 4].filter((ee) => !unav[ee * 7 + d1]);
              if (av.length) e1 = av[rnd(av.length)];
            }
          }
        }
        i1 = e1 * 7 + d1; if (unav[i1]) ns = 0;
        o1 = grid[i1]; if (o1 === ns) continue;
        grid[i1] = ns;
      }
      ev++;
      const [nh, nm, ns] = evalSched(grid);
      const ok = cmp3(nh, nm, ns, cH, cM, cS) >= 0 ||
        (nh >= cH && Math.random() < Math.exp(((nh - cH) * 900 + (nm - cM) * 18 + (ns - cS) * 4) / M(0.8, temp)));
      if (ok) { mv = i2 >= 0 ? [[e1, d1], [e2, d2]] : [[e1, d1]]; acc = true; break; }
      grid[i1] = o1; if (i2 >= 0) grid[i2] = o2;
    }
    iter++; temp = M(0.6, temp * 0.99);
    if (acc) {
      refresh(); moved = mv;
      if (cmp3(cH, cM, cS, bH, bM, bS) > 0) { bestG.set(grid); bH = cH; bM = cM; bS = cS; stag = 0; } else stag++;
    } else stag++;
    pushPt();
    if ((!bH && stag >= 140) || iter >= iterLimit) {
      grid.set(bestG); refresh(); pushPt();
      sMsg = `收敛(${iter}轮) · Hard=${cH} Med=${cM} Soft=+${cS}`;
      return { ev, done: true };
    }
    sMsg = cH < 0 ? `搜索#${iter} · Hard=${cH} (夜→早:${fat.length} 禁排:${hits.length})` : `搜索#${iter} · Hard=0！Med=${cM} Soft=+${cS}`;
    return { ev, done: false };
  };

  // ---------- Unified Loop ----------
  const next = (): void => {
    if (!run || dead) return;
    if (reduced) tid = window.setTimeout(() => tick(performance.now()), mode === "pruning" ? 120 : 180);
    else raf = requestAnimationFrame(tick);
  };

  const tick = (now: number): void => {
    if (!run || dead) return;
    if (mode === "pruning") {
      const delay = spd < 72 ? Math.round(480 * Math.pow(0.032, spd / 72)) : 0;
      if (!reduced && delay && now - lastT < delay) { next(); return; }
      lastT = now;
      const batch = reduced ? (spd >= 85 ? 200000 : spd > 60 ? (strat === "brute" ? 80 : 10) : 1)
        : (spd >= 72 ? Math.round((spd - 71) * (strat === "brute" ? 6 : 0.45)) + 1 : 1);
      if (bench) bench = null;
      let cont = true;
      for (let i = 0; i < batch && cont; i++) cont = stepP(i < batch - 1);
      if (!cont) {
        if (!solved) pMsg = `搜索结束（已探索 ${exp.toLocaleString()} 节点）`;
        stop();
      }
      hud(); render(); if (cont) next();
      return;
    }
    if (sk === "bigdecimal") {
      if (now < gcEnd) { hud(); render(); next(); return; }
      if (iter > 4 && iter % 11 === 0 && iter !== lastGc) {
        lastGc = iter; gcMs = 165 + rnd(80); gcEnd = now + gcMs; gcFl = gcEnd + 220;
        rate = 280 + rnd(240); pushPt(true);
        sMsg = `⚠ BigDecimal GC停顿 +${gcMs}ms · 建议改用 long 整数放大`;
        hud(); render(); next(); return;
      }
    }
    const iv = algo === "construction" ? (sk === "bigdecimal" ? 160 : 48) : (sk === "bigdecimal" ? 95 : 20);
    if (!reduced && now - lastT < iv) { next(); return; }
    const dt = M(12, now - lastT); lastT = now;
    let done = false;
    if (algo === "construction") { done = !stepConstruct(); rate = sk === "long" ? 42000 + rnd(8500) : 1200 + rnd(480); }
    else {
      const its = sk === "long" ? (reduced ? 8 : 3) : 1; let ev = 0;
      for (let k = 0; k < its && !done; k++) { const r = stepLocal(sk === "long" ? 10 : 5); ev += r.ev; done = r.done; }
      const inst = ((M(1, ev) * (sk === "long" ? 280 : 14)) / dt) * 1000;
      rate = rate ? rate * 0.7 + inst * 0.3 : inst;
    }
    if (done) stop();
    hud(); render(); if (!done) next();
  };

  // ---------- Canvas Rendering ----------
  const renderP = (p: readonly string[], a: number, lt: boolean): void => {
    const [, cA, cB, gr, tx, mu, cy, vi, ro, go] = p;
    const mrvW = strat === "mrv" ? 28 : 0, avH = M(120, H - 26 - (bench ? 94 : 16));
    const cell = F(N(M(120, W - 56 - mrvW), avH) / n), bPx = cell * n;
    const ox = F((W - bPx - mrvW * 0.8) * 0.5), oy = F(26 + (avH - bPx) * 0.5);

    rect(ox - 4, oy - 4, bPx + 8, bPx + 8, "", solved ? cy : gr, solved ? 2 : 1, 10);
    for (let i = 0; i < n; i++) {
      const fs = cell < 32 ? 10 : 11;
      txt(String(i + 1), ox + (i + 0.5) * cell, oy - 13, mu, fs, "center", 1);
      txt(String(i + 1), ox - 14, oy + (i + 0.5) * cell, mu, fs, "center", 1);
      for (let c = 0; c < n; c++) rect(ox + c * cell, oy + i * cell, cell, cell, (i + c) % 2 ? cB : cA);
    }
    if (strat === "mrv") {
      for (let r = 0; r < n; r++) {
        if (bd[r] >= 0) continue;
        const cnt = pop(legalMask(r)), ry = oy + r * cell;
        if (r === deadR || !cnt) rect(ox + 1, ry + 1, bPx - 2, cell - 2, ro, ro, 1.5, 0, a);
        else if (r === mrvR) rect(ox, ry, bPx, cell, vi, undefined, 1, 0, a);
        txt(`D${cnt}`, ox + bPx + 6, ry + cell * 0.5, cnt ? vi : ro, cell < 32 ? 10 : 11, "left", 1);
      }
    }
    if (prnCell) {
      const [pr, pc] = prnCell, x = ox + pc * cell, y = oy + pr * cell, m = cell * 0.28;
      rect(x + 1.5, y + 1.5, cell - 3, cell - 3, vi, vi, 2, 0, a);
      seg(x + m, y + m, x + cell - m, y + cell - m, vi, 2); seg(x + cell - m, y + m, x + m, y + cell - m, vi, 2);
    } else if (act) {
      const col = actK === 3 ? go : actK === 2 ? ro : actK === 4 ? vi : cy;
      rect(ox + act[1] * cell + 1.5, oy + act[0] * cell + 1.5, cell - 3, cell - 3, col, col, 1.8, 0, a);
    }
    g.save(); g.globalAlpha = 0.22;
    for (let i = 1; i < n; i++) { seg(ox + i * cell, oy, ox + i * cell, oy + bPx, gr); seg(ox, oy + i * cell, ox + bPx, oy + i * cell, gr); }
    g.restore();

    if (conf) {
      const [[r1, c1], [r2, c2]] = conf, x2 = ox + (c2 + 0.5) * cell, y2 = oy + (r2 + 0.5) * cell;
      seg(ox + (c1 + 0.5) * cell, oy + (r1 + 0.5) * cell, x2, y2, ro, 2.3, [6, 4]);
      dot(x2, y2, M(4, cell * 0.14), ro);
    }
    for (let r = 0; r < n; r++) {
      const c = bd[r]; if (c < 0) continue;
      const cx = ox + (c + 0.5) * cell, cy0 = oy + (r + 0.5) * cell, qr = cell * 0.36;
      const col = conf && conf[0][0] === r && conf[0][1] === c ? ro : solved || (act && act[0] === r) ? cy : vi;
      g.save(); g.globalAlpha = a; dot(cx, cy0, qr, col); g.restore();
      g.strokeStyle = col; g.lineWidth = M(1.4, qr * 0.11); g.beginPath(); g.arc(cx, cy0, qr, 0, Math.PI * 2); g.stroke();
      txt("♛", cx, cy0 + 1, lt ? tx : col, M(12, Math.round(cell * 0.46)));
    }
    const bn = bench;
    if (bn) {
      const bx = 12, bw = W - 24, by = H - 88, sm = W < 420;
      rect(bx, by, bw, 78, p[0], gr, 1, 10, 0.94);
      const maxL = Math.log10(M(10, bn.b)), lw = sm ? 64 : 88, vw = sm ? 94 : 120, bm = M(36, bw - lw - vw - 22);
      ([["暴力回溯", bn.b, ro], ["可行性剪枝", bn.f, vi], ["MRV 启发式", bn.m, cy]] as const).forEach(([lbl, cnt, col], i) => {
        const ry = by + 16 + i * 22;
        txt(lbl, bx + 10, ry, tx, sm ? 10 : 11, "left", 1);
        rect(bx + lw, ry - 5, M(6, (Math.log10(M(1.5, cnt)) / maxL) * bm), 10, col, undefined, 1, 4);
        txt(`${cnt.toLocaleString()}(${i ? `-${M(0, (1 - cnt / M(1, bn.b)) * 100).toFixed(1)}%` : "基准"})`, bx + bw - 10, ry, col, sm ? 10 : 11, "right", 1);
      });
    }
  };

  const renderS = (p: readonly string[], a: number, lt: boolean): void => {
    const [, , , gr, tx, mu, cy, vi, ro, go] = p;
    const sm = W < 430, compact = H < 330;
    const padX = sm ? 8 : 14, leftW = sm ? 58 : 86;
    const topH = compact ? 32 : 38, sepGap = compact ? 8 : 14, hdrH = compact ? 14 : 18, botPad = compact ? 8 : 14;
    const maxGridH = M(110, H - topH - sepGap - hdrH - botPad - 36);
    const ch = M(22, F(N(F(H * 0.62) - topH - 4, maxGridH) / 5)), cw = F((W - padX * 2 - leftW) / 7);
    const gx = padX + leftW, gy = topH, gh = ch * 5;
    mb = { x: gx, y: gy, cw, ch };
    const sCol = [mu, cy, vi, go] as const;

    for (let d = 0; d < 7; d++) {
      const cx = gx + (d + 0.5) * cw, ms = miss[d];
      txt(sm ? DAY_C[d] : `周${DAY_C[d]}`, cx, compact ? 10 : 13, ms ? ro : tx, sm ? 11 : 12);
      txt(ms ? `缺${ms & 2 ? "早" : ""}${ms & 4 ? "中" : ""}${ms & 8 ? "夜" : ""}` : "✓齐", cx, compact ? 23 : 28, ms ? ro : cy, sm ? 9 : 10, "center", 1);
    }
    const rowDy = ch < 28 ? 5 : 6;
    for (let e = 0; e < 5; e++) {
      const cy0 = gy + (e + 0.5) * ch;
      let wc = 0, pf = "";
      for (let d = 0; d < 7; d++) if (grid[e * 7 + d]) wc++;
      for (let s = 1; s <= 3; s++) if (prefs[e] & (1 << s)) pf += SHIFTS[s];
      txt(EMPS[e], padX, cy0 - rowDy, tx, sm ? 11 : 12, "left");
      txt(`★${pf}`, padX, cy0 + rowDy + 1, go, sm ? 9 : 10, "left", 1);
      txt(`${wc}班`, padX + (sm ? 30 : 45), cy0 - rowDy, mu, sm ? 9 : 10, "left", 1);
    }

    const pad = sm ? 2 : 3;
    for (let e = 0; e < 5; e++) {
      for (let d = 0; d < 7; d++) {
        const idx = e * 7 + d, s = grid[idx], lk = unav[idx] === 1, hit = lk && s !== 0;
        const x = gx + d * cw + pad, y = gy + e * ch + pad, w = cw - pad * 2, h = ch - pad * 2;
        const isMv = moved.some(([me, md]) => me === e && md === d);
        const isHv = hov !== null && hov[0] === e && hov[1] === d;
        rect(x, y, w, h, hit || lk ? ro : s ? sCol[s] : tx, hit ? ro : isHv ? cy : isMv ? go : s ? sCol[s] : gr, hit || isHv || isMv ? 1.8 : 1, 7, hit ? a : lk ? 0.08 : s ? a : 0.04);
        if (lk) {
          g.save(); g.beginPath(); g.roundRect(x, y, w, h, 7); g.clip(); g.globalAlpha = 0.45;
          for (let k = -h; k < w + h; k += 9) seg(x + k, y + h, x + k + h, y, hit ? ro : mu);
          g.restore();
        }
        const lblCol = lk ? (hit ? ro : mu) : s && lt ? tx : sCol[s];
        txt(lk ? (hit ? `禁!${SHIFTS[s]}` : "禁排") : SHIFTS[s], x + w * 0.5, y + h * 0.5, lblCol, sm || ch < 28 ? 11 : 12);
        if (!lk && s && (prefs[e] & (1 << s))) txt("★", x + w - 4, y + 7, go, sm ? 8 : 9, "right");
      }
    }
    for (const [e, d] of fat) {
      const x1 = gx + (d + 0.72) * cw, x2 = gx + (d + 1.28) * cw, ym = gy + (e + 0.5) * ch;
      seg(x1, ym, x2, ym, ro, 2.2); dot((x1 + x2) * 0.5, ym, 3.4, ro);
    }

    const cTop = gy + gh + sepGap, cL = padX + 32, cR = W - padX - 6, cW = M(80, cR - cL);
    const pTop = cTop + hdrH, cH0 = M(36, H - botPad - pTop);
    g.save(); g.globalAlpha = 0.25; seg(padX, cTop - 4, W - padX, cTop - 4, gr); g.restore();
    txt(`收敛曲线 · #${iter}`, padX, cTop + 5, tx, sm ? 10 : 11, "left", 1);
    const gcOn = sk === "bigdecimal" && performance.now() < gcFl;
    txt(gcOn ? `⚠ GC STW +${gcMs}ms` : `H:${cH} M:${cM} S:+${cS}`, cR, cTop + 5, gcOn ? ro : mu, sm ? 10 : 11, "right", 1);

    let minY = -40, maxY = 30;
    for (const pt of pts) { minY = N(minY, pt.h, pt.m); maxY = M(maxY, pt.s); }
    minY = F(minY / 10) * 10 - 10; maxY = Math.ceil(maxY / 10) * 10 + 10;
    const yOf = (v: number): number => pTop + ((maxY - v) / (maxY - minY)) * cH0;

    rect(cL, pTop, cW, cH0, tx, gr, 1, 6, 0.04);
    const y0 = yOf(0);
    seg(cL, y0, cL + cW, y0, cH === 0 ? cy : mu, 1, [4, 4]);
    txt(`+${maxY}`, cL - 4, pTop + 6, mu, 9, "right", 1);
    txt("0", cL - 4, y0, mu, 9, "right", 1);
    txt(String(minY), cL - 4, pTop + cH0 - 4, mu, 9, "right", 1);

    if (pts.length) {
      const den = M(1, pts.length - 1);
      for (let i = 0; i < pts.length; i++) if (pts[i].gc) rect(cL + (i / den) * cW - 2, pTop + 1, 4, cH0 - 2, ro, undefined, 1, 0, 0.25);
      for (const [k, col] of [["m", vi], ["s", go], ["h", cH === 0 ? cy : ro]] as const) {
        g.strokeStyle = col; g.lineWidth = 1.9; g.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = cL + (i / den) * cW, y = yOf(pts[i][k]);
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke(); dot(cL + cW, yOf(pts[pts.length - 1][k]), 2.8, col);
      }
    }
  };

  const render = (): void => {
    if (dead || W <= 1 || H <= 1) return;
    const lt = document.documentElement.dataset.theme === "light", p = lt ? PAL_L : PAL_D;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textBaseline = "middle";
    rect(0, 0, W, H, p[0]);
    if (mode === "pruning") renderP(p, lt ? 0.14 : 0.19, lt); else renderS(p, lt ? 0.14 : 0.19, lt);
  };

  const resize = (): void => {
    const r = cvs.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return;
    W = F(r.width);
    H = F(r.height);
    dpr = N(window.devicePixelRatio || 1, 2);
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (cvs.width !== bw || cvs.height !== bh) { cvs.width = bw; cvs.height = bh; }
    render();
  };

  // ---------- Pointer, Keyboard & Delegated Events ----------
  const hit = (ev: MouseEvent): [number, number] | null => {
    if (mode !== "schedule" || mb.cw <= 0 || mb.ch <= 0) return null;
    const rc = cvs.getBoundingClientRect();
    if (rc.width <= 0 || rc.height <= 0) return null;
    const d = F((((ev.clientX - rc.left) / rc.width) * W - mb.x) / mb.cw);
    const e = F((((ev.clientY - rc.top) / rc.height) * H - mb.y) / mb.ch);
    return e >= 0 && e < 5 && d >= 0 && d < 7 ? [e, d] : null;
  };

  const editCell = (e: number, d: number, lockOnly: boolean): void => {
    const i = e * 7 + d, tag = `${EMPS[e]}周${DAY_C[d]}`;
    if (lockOnly) { unav[i] ^= 1; sMsg = `${tag} ${unav[i] ? "锁不可用" : "解锁"}`; }
    else if (unav[i]) { unav[i] = 0; grid[i] = 0; sMsg = `${tag} 解锁→休`; }
    else if (grid[i] < 3) { grid[i]++; sMsg = `${tag}→${SHIFTS[grid[i]]}（续点禁排）`; }
    else { unav[i] = 1; sMsg = `${tag} 锁不可用 (-10 Hard)`; }
    refresh(); bestG.set(grid); bH = cH; bM = cM; bS = cS;
    if (run) { temp = M(temp, 60); stag = 0; }
    moved = [[e, d]]; pushPt(); hud(); render();
  };

  const cellDesc = (e: number, d: number): string => {
    const i = e * 7 + d, s = grid[i], lk = unav[i] === 1;
    const st = lk ? (s ? `禁排违约(${SHIFTS[s]})` : "禁排") : SHIFTS[s];
    return `${EMPS[e]}周${DAY_C[d]} · ${st}`;
  };

  cvs.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    const c = hit(ev); if (c) editCell(c[0], c[1], false);
  }, { signal });
  cvs.addEventListener("contextmenu", (ev) => {
    const c = hit(ev); if (c) { ev.preventDefault(); editCell(c[0], c[1], true); }
  }, { signal });
  cvs.addEventListener("pointermove", (ev) => {
    const c = hit(ev);
    if ((c === null) !== (hov === null) || (c && hov && (c[0] !== hov[0] || c[1] !== hov[1]))) {
      hov = c; cvs.style.cursor = c ? "pointer" : "default"; render();
    }
  }, { signal });
  cvs.addEventListener("pointerleave", () => {
    if (hov && document.activeElement !== cvs) { hov = null; cvs.style.cursor = "default"; render(); }
  }, { signal });
  cvs.addEventListener("focus", () => {
    if (mode !== "schedule") return;
    if (!hov) hov = [0, 0];
    render();
  }, { signal });
  cvs.addEventListener("blur", () => {
    if (hov) { hov = null; render(); }
  }, { signal });
  cvs.addEventListener("keydown", (ev) => {
    if (mode !== "schedule") return;
    const k = ev.key;
    if (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight") {
      ev.preventDefault();
      let [e, d] = hov ?? [0, 0];
      if (hov) {
        if (k === "ArrowUp") e = (e + 4) % 5;
        else if (k === "ArrowDown") e = (e + 1) % 5;
        else if (k === "ArrowLeft") d = (d + 6) % 7;
        else d = (d + 1) % 7;
      }
      hov = [e, d];
      sMsg = `选中 ${cellDesc(e, d)}（回车/空格切班，L 切禁排）`;
      hud(); render();
    } else if (k === "Enter" || k === " ") {
      ev.preventDefault();
      const [e, d] = hov ?? [0, 0];
      hov = [e, d];
      editCell(e, d, false);
    } else if (k === "l" || k === "L" || k === "Backspace") {
      ev.preventDefault();
      const [e, d] = hov ?? [0, 0];
      hov = [e, d];
      editCell(e, d, true);
    }
  }, { signal });

  const press = (attr: string, v: string): void => {
    for (const b of qa<HTMLElement>(`[${attr}]`)) b.setAttribute("aria-pressed", String(b.getAttribute(attr) === v));
  };
  const setMode = (nextMode: Mode): void => {
    stop(); mode = nextMode; press("data-sl-mode", mode);
    for (const el of qa<HTMLElement>("[data-sl-panel],[data-sl-leg]")) {
      el.hidden = (el.dataset.slPanel ?? el.dataset.slLeg) !== mode;
    }
    if (mode === "schedule") {
      cvs.tabIndex = 0;
      cvs.setAttribute("role", "application");
      cvs.setAttribute("aria-roledescription", "可编辑排班表画布");
      cvs.setAttribute("aria-label", "5×7 排班表画布：方向键移动单元格，空格或回车切换班次，L 或退格键切换禁排");
    } else {
      cvs.tabIndex = -1;
      cvs.setAttribute("role", "img");
      cvs.removeAttribute("aria-roledescription");
      cvs.setAttribute("aria-label", "N 皇后回溯剪枝可视化画布");
    }
    cvs.style.cursor = "default"; hov = null; hud(); syncBtns(); resize();
  };

  on(panel, "lab:solver-mode", (ev) => {
    const detail: unknown = ev instanceof CustomEvent ? ev.detail : undefined;
    const nextMode = typeof detail === "string"
      ? detail
      : typeof detail === "object" && detail !== null && "mode" in detail
        ? detail.mode
        : panel.dataset.requestedMode;
    if (panel.dataset.requestedMode !== undefined) delete panel.dataset.requestedMode;
    if ((nextMode === "pruning" || nextMode === "schedule") && nextMode !== mode) setMode(nextMode);
  });

  on(panel, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>("button") : null;
    if (!btn || !panel.contains(btn)) return;
    const d = btn.dataset;
    if (d.slMode === "pruning" || d.slMode === "schedule") setMode(d.slMode);
    else if (d.slStrat === "brute" || d.slStrat === "feasible" || d.slStrat === "mrv") {
      strat = d.slStrat; press("data-sl-strat", strat); resetP();
    } else if (d.slAlgo === "construction" || d.slAlgo === "localsearch") {
      stop(); algo = d.slAlgo;
      if (algo === "construction") cIdx = 0; else { temp = 110; stag = 0; }
      press("data-sl-algo", algo); sMsg = algo === "construction" ? "贪心构造 (35步)" : "模拟退火 / 局部搜索"; hud();
    } else if (d.slScoretype === "long" || d.slScoretype === "bigdecimal") {
      sk = d.slScoretype; gcEnd = 0; gcFl = 0; press("data-sl-scoretype", sk);
      sMsg = sk === "long" ? "HardSoftLongScore：long 整数放大" : "BigDecimalScore：模拟 GC 停顿"; hud(); render();
    } else if ("slPlay" in d) {
      if (run) { stop(); pMsg = `已暂停 · ${pMsg}`; hud(); }
      else { if (solved) resetP(); pMsg = "开始回溯求解…"; hud(); run = true; lastT = 0; syncBtns(); next(); }
    } else if ("slStep" in d) {
      stop(); if (solved) resetP(); stepP(); hud(); syncBtns(); render();
    } else if ("slReset" in d) resetP();
    else if ("slBench" in d) {
      stop(); const t0 = performance.now();
      const b = solveFast("brute"), f = solveFast("feasible"), m = solveFast("mrv"), ms = M(0.1, performance.now() - t0);
      clearP(); baseN = b; bench = { ms, b, f, m };
      pMsg = `N=${n}(${ms.toFixed(1)}ms) 暴力:${b.toLocaleString()} | 剪枝:${f}(-${M(0, (1 - f / M(1, b)) * 100).toFixed(1)}%) | MRV:${m}(-${M(0, (1 - m / M(1, b)) * 100).toFixed(1)}%)`;
      hud(); render();
    } else if ("slSplay" in d) {
      if (run) { stop(); sMsg = `已暂停 · ${sMsg}`; hud(); }
      else {
        if (algo === "construction" && cIdx >= 35) cIdx = 0;
        if (algo === "localsearch") {
          if (iter >= iterLimit) iterLimit = iter + 480;
          temp = M(temp, 75); stag = 0;
        }
        sMsg = "开始排班求解…"; hud();
        run = true; lastT = performance.now(); syncBtns(); next();
      }
    } else if ("slPuzzle" in d) genPuzzle();
    else if ("slSreset" in d) resetS();
  });

  on(panel, "input", (ev) => {
    const inp = ev.target;
    if (!(inp instanceof HTMLInputElement)) return;
    if ("slN" in inp.dataset) {
      n = N(10, M(6, Number(inp.value) || 8));
      const el = q<HTMLElement>("[data-sl-n-val]"); if (el) el.textContent = `${n} × ${n}`;
      resetP(true);
    } else if ("slSpeed" in inp.dataset) {
      spd = N(100, M(1, Number(inp.value) || 55));
      const el = q<HTMLElement>("[data-sl-speed-val]");
      if (el) el.textContent = spd < 30 ? "慢速" : spd < 72 ? "中速" : "极速";
    }
  });

  on(window, "animasomni:theme", () => render());
  on(mq, "change", () => { reduced = mq.matches; render(); });
  const ro = new ResizeObserver(() => resize());
  ro.observe(cvs);

  const nValEl = q<HTMLElement>("[data-sl-n-val]");
  if (nValEl) nValEl.textContent = `${n} × ${n}`;
  const spdValEl = q<HTMLElement>("[data-sl-speed-val]");
  if (spdValEl) spdValEl.textContent = spd < 30 ? "慢速" : spd < 72 ? "中速" : "极速";
  resetP(true);
  genPuzzle();
  setMode(mode);

  return () => { dead = true; stop(); ro.disconnect(); ac.abort(); };
}
