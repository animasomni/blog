/**
 * MySQL Internals Lab — pure closure factory (no classes, zero deps).
 * Mode 1: Internal temp table memory → InnoDB disk (ibtmp1) spill simulator
 * Mode 2: InnoDB Order-4 B+Tree page split & traversal visualizer
 */

type Mode = "temp-table" | "btree";
type PresetId = "group-order" | "union" | "blob" | "covering";
type Tone = "cyan" | "violet" | "rose" | "gold";
type Pal = readonly [string, string, string, string, string, string, string, string, string, string, string];
// [tag, sql, extra, flag (0=mem/spill, 1=blobDisk, 2=bypass), tipSafe, tipDisk]
type Spec = readonly [string, string, string, 0 | 1 | 2, string, string];

interface BNode {
  i: number;
  l: boolean;
  k: number[];
  c: BNode[];
  n: BNode | null;
  p: BNode | null;
}

const MAX_K = 3;
const MAX_N = 36;
const MONO = '"IBM Plex Mono",ui-monospace,monospace';
const SANS = '"PingFang SC","Noto Sans SC",system-ui,sans-serif';

const PRESETS: Record<PresetId, Spec> = {
  "group-order": [
    "GROUP BY ≠ ORDER BY",
    "SELECT dept,COUNT(*) c FROM emp GROUP BY dept ORDER BY c DESC",
    "Using temporary; Using filesort",
    0,
    "在内存上限内；若结果集放大，补联合索引或对齐排序列可消除临时表。",
    "超 min(tmp,heap) 退化为 InnoDB 磁盘临时表 (ibtmp1)！建议补索引、缩列宽或同步调大两项阈值。",
  ],
  union: [
    "UNION 去重",
    "SELECT uid FROM orders_25 UNION SELECT uid FROM orders_26",
    "Using temporary (Union Result)",
    0,
    "UNION 默认建临时表去重；无重复时改 UNION ALL 可免临时表。",
    "去重临时表超限落盘 ibtmp1！优先改 UNION ALL 或先过滤再合并。",
  ],
  blob: [
    "TEXT / BLOB 落盘",
    "SELECT uid,bio_text FROM users GROUP BY uid,bio_text",
    "Using temporary (MEMORY 不支持 TEXT/BLOB → 直接落盘 InnoDB)",
    1,
    "",
    "MEMORY 不支持 TEXT/BLOB，无论阈值多大都直接创建 InnoDB 磁盘临时表！用延迟回表拆离大字段。",
  ],
  covering: [
    "覆盖索引 / UNION ALL",
    "SELECT dept,COUNT(*) FROM emp FORCE INDEX(idx_dept) GROUP BY dept",
    "Using index (0 临时表 · 0 filesort)",
    2,
    "命中覆盖索引有序扫描（或 UNION ALL 流式返回），0 临时表与排序，内存 O(1)。",
    "",
  ],
};

// [bg, card, well, border, grid, text, muted, cyan, violet, rose, gold]
const DARK: Pal = ["#080a13", "#0e1222", "#151a30", "rgba(167,139,250,.24)", "rgba(167,139,250,.06)", "#f3f6fc", "#939db8", "#38f6ff", "#a78bfa", "#f43f8e", "#fbbf24"];
const LIGHT: Pal = ["#f6f8fd", "#ffffff", "#eef2fc", "rgba(16,20,36,.15)", "rgba(109,40,217,.06)", "#101424", "#525d7a", "#0e7490", "#6d28d9", "#be185d", "#92400e"];

const isPreset = (v: string | undefined): v is PresetId => v === "group-order" || v === "union" || v === "blob" || v === "covering";

export function mountMysqlLab(panel: HTMLElement): () => void {
  const root = panel.querySelector<HTMLElement>("[data-mysql-lab]") ?? panel;
  const cvEl = root.querySelector<HTMLCanvasElement>("[data-canvas]");
  const ctx2d = cvEl?.getContext("2d");
  if (!cvEl || !ctx2d) return () => {};
  const cv: HTMLCanvasElement = cvEl;
  const g: CanvasRenderingContext2D = ctx2d;

  const ac = new AbortController();
  const { signal } = ac;
  const rmMql = window.matchMedia("(prefers-reduced-motion: reduce)");
  const kpiL = [0, 1, 2, 3].map((i) => root.querySelector<HTMLElement>(`[data-kpi-label="${i}"]`));
  const kpiV = [0, 1, 2, 3].map((i) => root.querySelector<HTMLElement>(`[data-kpi-val="${i}"]`));
  const stMain = root.querySelector<HTMLElement>("[data-status-main]");
  const stSub = root.querySelector<HTMLElement>("[data-status-sub]");
  const keyIn = root.querySelector<HTMLInputElement>("[data-key-input]");
  const readParam = (k: string, def: number): number => Number(root.querySelector<HTMLInputElement>(`[data-param="${k}"]`)?.value ?? def) || def;

  // Hydrate current UI selections so switching tabs away and back stays in sync
  const initMode = root.querySelector<HTMLButtonElement>('[data-mode][aria-pressed="true"]')?.dataset.mode;
  const initPreset = root.querySelector<HTMLButtonElement>('[data-preset][aria-pressed="true"]')?.dataset.preset;

  let dead = false, mode: Mode = initMode === "btree" ? "btree" : "temp-table", w = 760, h = 380, raf = 0, lastTs = 0, bTimer = 0, reduced = rmMql.matches;
  let preset: PresetId = isPreset(initPreset) ? initPreset : "group-order";
  let tmpMB = readParam("tmp", 16), heapMB = readParam("heap", 16), rowsK = readParam("rows", 40), rowW = readParam("width", 256), prog = 1, phase = 0;
  let nid = 1, btRoot: BNode | null = null, btCount = 0, btSplits = 0, btKey: number | null = null, btFlash = 0;
  let btPath = new Set<number>(), btSplitIds = new Set<number>(), logA = "", logB = "";

  const setKpi = (i: number, l: string, v: string, t: Tone): void => {
    const le = kpiL[i], ve = kpiV[i];
    if (le) le.textContent = l;
    if (ve) { ve.textContent = v; ve.dataset.tone = t; }
  };
  const setStatus = (a: string, b: string): void => {
    if (stMain) stMain.textContent = a;
    if (stSub) stSub.textContent = b;
  };
  const stopRaf = (): void => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  const stopBatch = (): void => { if (bTimer) { window.clearTimeout(bTimer); bTimer = 0; } };

  const box = (x: number, y: number, bw: number, bh: number, r: number, fill: string, stroke?: string, lw = 1.2, a = 1): void => {
    g.beginPath(); g.roundRect(x, y, bw, bh, r);
    if (a < 1) { g.save(); g.globalAlpha = a; g.fillStyle = fill; g.fill(); g.restore(); }
    else { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
  };
  const txt = (s: string, x: number, y: number, col: string, sz: number, mono = false, mw?: number, align: CanvasTextAlign = "center"): void => {
    g.fillStyle = col; g.font = `600 ${sz}px ${mono ? MONO : SANS}`; g.textAlign = align; g.fillText(s, x, y, mw);
  };

  // --- Mode 1: Internal Temp Table ---
  const calcTemp = () => {
    const spec = PRESETS[preset], flag = spec[3], ceil = Math.min(tmpMB, heapMB);
    const used = flag === 2 ? 0 : (rowsK * 1000 * rowW) / 1048576;
    const spill = flag !== 2 && (flag === 1 || used > ceil);
    const mult = flag === 2 ? 0.25 : !spill ? 1 : 8 + Math.min(1, flag === 1 ? used / 32 : (used - ceil) / Math.max(8, ceil)) * 10;
    return { spec, flag, ceil, used, spill, mult };
  };

  const syncTempUi = (): void => {
    const { spec, flag, ceil, used, spill, mult } = calcTemp();
    const lim = tmpMB !== heapMB ? (tmpMB < heapMB ? " (受 tmp 限制)" : " (受 heap 限制)") : "";
    setKpi(0, "有效内存上限", `${ceil} MB`, tmpMB !== heapMB ? "gold" : "cyan");
    setKpi(1, "预计占用空间", `${used.toFixed(1)} MB`, flag === 2 ? "violet" : spill ? "rose" : "cyan");
    setKpi(2, "存储介质", flag === 2 ? "无需临时表" : flag === 1 ? "InnoDB 直接落盘" : spill ? "InnoDB 磁盘退化" : "Memory 内存", flag === 2 ? "cyan" : spill ? "rose" : "violet");
    setKpi(3, "预估耗时倍率", flag === 2 ? "0.25x 覆盖索引" : spill ? `~${mult.toFixed(1)}x 磁盘 I/O` : "1.0x 内存直出", flag === 2 ? "cyan" : spill ? "rose" : "gold");
    setStatus(`SQL: ${spec[1]} · Extra: ${spec[2]}${lim}`, spill ? spec[5] : spec[4]);
  };

  // --- Mode 2: Order-4 B+Tree ---
  const mkNode = (l: boolean): BNode => ({ i: nid++, l, k: [], c: [], n: null, p: null });

  const tracePath = (key: number): { hops: string[]; leaf: BNode | null } => {
    btPath = new Set<number>();
    const hops: string[] = [];
    for (let cur = btRoot; cur; ) {
      btPath.add(cur.i);
      hops.push(`[${cur.k.join("|")}]`);
      if (cur.l) return { hops, leaf: cur };
      let i = 0;
      while (i < cur.k.length && key >= cur.k[i]) i++;
      cur = cur.c[i] ?? null;
    }
    return { hops, leaf: null };
  };

  const getLevels = (): BNode[][] => {
    const out: BNode[][] = [];
    for (let row = btRoot ? [btRoot] : []; row.length; ) {
      out.push(row);
      const next: BNode[] = [];
      for (const n of row) if (!n.l) next.push(...n.c);
      row = next;
    }
    return out;
  };

  const syncBtUi = (): void => {
    const lvls = getLevels();
    let pages = 0, slots = 0;
    for (const r of lvls) { pages += r.length; for (const n of r) slots += n.k.length; }
    const fill = pages ? Math.round((slots / (pages * MAX_K)) * 100) : 0;
    setKpi(0, "树高 (Levels)", String(lvls.length), "cyan");
    setKpi(1, "总页数 (Pages)", String(pages), "violet");
    setKpi(2, "累计页分裂", String(btSplits), btSplits ? "rose" : "cyan");
    setKpi(3, "平均页填充率", `${fill}%`, fill >= 75 ? "cyan" : fill >= 55 ? "gold" : "rose");
    setStatus(logA, logB);
  };

  const searchKey = (key: number): void => {
    btSplitIds = new Set<number>(); btKey = key; btFlash = 0;
    const { hops, leaf } = tracePath(key);
    if (!leaf) { logA = `查找 ${key} → B+Tree 为空`; logB = "请先插入键值或点击批量按钮。"; }
    else {
      const hit = leaf.k.includes(key);
      logA = `查找 ${key} → ${hops.join(" → ")} · ${hit ? "命中" : "未找到"}`;
      logB = hit ? `经 ${hops.length} 次页定位命中记录，O(log₄ N)。` : `叶页 [${leaf.k.join("|")}] 无键 ${key}。`;
    }
    syncBtUi(); draw();
  };

  const insertKey = (key: number, silent = false): boolean => {
    if (btCount >= MAX_N) {
      if (!silent) { logA = `已达演示上限 (${MAX_N} 键)`; logB = "点击「清空重置」可重新实验。"; syncBtUi(); }
      return false;
    }
    btSplitIds = new Set<number>(); btKey = key;
    if (!btRoot) {
      btRoot = mkNode(true); btRoot.k.push(key); btCount = 1; tracePath(key);
      logA = `插入 ${key} → 创建根叶页 [${key}]`; logB = "首条记录写入根叶页。";
      if (!silent) { syncBtUi(); draw(); }
      return true;
    }

    const stack: Array<[BNode, number]> = [];
    let cur: BNode = btRoot;
    while (!cur.l) {
      let i = 0;
      while (i < cur.k.length && key >= cur.k[i]) i++;
      stack.push([cur, i]);
      const ch = cur.c[i];
      if (!ch) break;
      cur = ch;
    }
    if (cur.k.includes(key)) {
      tracePath(key); logA = `键 ${key} 已存在于 [${cur.k.join("|")}]`; logB = "主键去重，未分裂。";
      if (!silent) { syncBtUi(); draw(); }
      return false;
    }

    const before = cur.k.join("|");
    let pos = 0;
    while (pos < cur.k.length && cur.k[pos] < key) pos++;
    cur.k.splice(pos, 0, key);
    btCount++;

    if (cur.k.length <= MAX_K) {
      logA = `插入 ${key} → 叶页 [${cur.k.join("|")}]（无分裂）`; logB = `页槽占用 ${cur.k.length}/${MAX_K}。`;
    } else {
      // InnoDB rightmost append keeps left leaf 100% full; mid-leaf splits 50/50
      const rightApp = cur.n === null && pos === cur.k.length - 1;
      const rl = mkNode(true);
      rl.k = cur.k.splice(rightApp ? MAX_K : 2);
      rl.n = cur.n; rl.p = cur;
      if (cur.n) cur.n.p = rl;
      cur.n = rl;
      btSplits++; btSplitIds.add(cur.i); btSplitIds.add(rl.i);

      let upKey = rl.k[0], rCh: BNode = rl, upCnt = 0, settled = false;
      logA = rightApp
        ? `插入 ${key} → 最右页 [${before}] 顺序追加 [${rl.k.join("|")}]，提升 ${upKey}`
        : `插入 ${key} → 叶页 [${before}] 满页分裂 [${cur.k.join("|")}] / [${rl.k.join("|")}]，提升中间键 ${upKey}`;

      while (stack.length) {
        const pair = stack.pop();
        if (!pair) break;
        const [par, idx] = pair;
        par.k.splice(idx, 0, upKey); par.c.splice(idx + 1, 0, rCh);
        if (par.k.length <= MAX_K) { settled = true; break; }
        const ri = mkNode(false), nextUp = par.k[2];
        ri.k = par.k.splice(3); par.k.pop(); ri.c = par.c.splice(3);
        btSplits++; upCnt++; btSplitIds.add(par.i); btSplitIds.add(ri.i);
        upKey = nextUp; rCh = ri;
      }
      if (!settled) {
        const nr = mkNode(false); nr.k = [upKey]; nr.c = [btRoot, rCh]; btRoot = nr; btSplitIds.add(nr.i);
      }
      logB = rightApp
        ? `顺序主键触发 InnoDB 最右追加，旧页 100% 满填充${upCnt ? `（级联 ${upCnt} 次上层分裂）` : ""}。`
        : `乱序写命中页中部触发 50/50 分裂并重连叶链表${upCnt ? `，级联 ${upCnt} 次内部页分裂` : ""}。`;
      btFlash = reduced ? 0.35 : 1;
    }

    tracePath(key);
    if (!silent) { syncBtUi(); if (!reduced && btFlash > 0) ensureLoop(); else draw(); }
    return true;
  };

  const resetTree = (seed: boolean): void => {
    stopBatch();
    nid = 1; btRoot = null; btCount = 0; btSplits = 0; btKey = null; btFlash = 0;
    btPath = new Set<number>(); btSplitIds = new Set<number>();
    if (seed) {
      for (const k of [18, 42, 66, 29, 80]) insertKey(k, true);
      btFlash = 0;
      logA = "示例 Order-4 B+Tree（5 键 · 2 层 · 3 页）";
      logB = "点击「批量自增 (+8)」与「批量随机 (+8)」对比顺序主键与 UUID 乱序填充率。";
    } else {
      logA = "已清空 B+Tree（0 页）"; logB = "输入键值或点击写入按钮观察页分裂。";
    }
    if (mode === "btree") { syncBtUi(); draw(); }
  };

  const pickRand = (cnt: number): number[] => {
    const used = new Set<number>();
    let c = btRoot;
    while (c && !c.l) c = c.c[0] ?? null;
    while (c) { for (const k of c.k) used.add(k); c = c.n; }
    const out: number[] = [];
    for (let t = 0; out.length < cnt && used.size + out.length < 999 && t < 400; t++) {
      const k = 1 + Math.floor(Math.random() * 999);
      if (!used.has(k) && !out.includes(k)) out.push(k);
    }
    return out;
  };

  const runBatch = (keys: number[]): void => {
    stopBatch();
    if (reduced) {
      for (const k of keys) if (!insertKey(k, true) && btCount >= MAX_N) break;
      btFlash = btSplitIds.size ? 0.35 : 0; syncBtUi(); draw(); return;
    }
    let idx = 0;
    const step = (): void => {
      if (dead || mode !== "btree" || idx >= keys.length) { bTimer = 0; return; }
      if (!insertKey(keys[idx++]) && btCount >= MAX_N) { bTimer = 0; return; }
      bTimer = idx < keys.length ? window.setTimeout(step, 165) : 0;
    };
    step();
  };

  // --- Canvas Rendering ---
  const drawPipe = (x1: number, y1: number, x2: number, y2: number, col: string, on: boolean, dash = false, cy = 0): void => {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + cy;
    g.save();
    g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(mx, my, x2, y2);
    g.strokeStyle = col; g.globalAlpha = on ? 0.72 : 0.22; g.lineWidth = on ? 2.4 : 1.4;
    if (dash) g.setLineDash([5, 5]);
    g.stroke();
    if (on) {
      g.setLineDash([]); g.globalAlpha = 1; g.fillStyle = col;
      const n = reduced ? 1 : 4;
      for (let i = 0; i < n; i++) {
        const u = reduced ? 0.5 : (phase + i / n) % 1, v = 1 - u;
        g.beginPath();
        g.arc(v * v * x1 + 2 * v * u * mx + u * u * x2, v * v * y1 + 2 * v * u * my + u * u * y2, 3.5, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
  };

  const drawTemp = (p: Pal): void => {
    const [, card, well, border, , text, muted, cyan, violet, rose, gold] = p;
    const { spec, flag, ceil, used, spill } = calcTemp();
    const sm = w < 500, pad = sm ? 10 : 20, iw = w - pad * 2, gap = sm ? 20 : Math.round(iw * 0.08);
    const [sx, sy, sw, sh] = sm ? [pad, 24, iw, 56] : [pad, 78, Math.round(iw * 0.25), h - 120];
    const [mx, my, mw, mh] = sm ? [pad, 100, Math.round((iw - gap) * 0.52), h - 110] : [sx + sw + gap, 48, Math.round(iw * 0.34), h - 80];
    const dx = mx + mw + gap, [dy, dw, dh] = sm ? [100, w - pad - dx, h - 110] : [78, w - pad - dx, h - 120];
    const curMB = used * prog, hitDisk = flag !== 2 && (flag === 1 ? prog > 0.08 : curMB > ceil);
    const scaleMax = Math.max(ceil * 1.4, used * 1.12, 24);

    txt(flag === 2 ? "INDEX STREAM → CLIENT" : hitDisk ? "SQL → SPILL → INNODB IBTMP1" : "SQL → MEMORY / TEMPTABLE", pad, sm ? 15 : 24, muted, sm ? 10 : 11, true, undefined, "left");
    txt(prog < 1 ? `SIM ${Math.round(prog * 100)}%` : hitDisk ? "DISK SPILL" : "IN-MEMORY", w - pad, sm ? 15 : 24, hitDisk ? rose : cyan, sm ? 10 : 11, true, undefined, "right");

    // Stage pipelines
    if (flag === 2) {
      if (sm) drawPipe(sx + 12, sy + sh + 10, sx + sw - 12, sy + sh + 10, cyan, true);
      else { drawPipe(sx + sw, sy + 20, dx + dw * 0.5, 34, cyan, true, false, -24); txt("覆盖索引直出 · 跳过临时表", mx + mw / 2, 32, cyan, 10); }
    } else if (flag === 1) {
      if (sm) drawPipe(sx + sw * 0.72, sy + sh, dx + dw / 2, dy, rose, true);
      else { drawPipe(sx + sw, sy + sh * 0.35, mx, my + mh * 0.4, muted, false, true); drawPipe(sx + sw, sy + sh * 0.82, dx, dy + dh * 0.75, rose, true, false, 40); }
    } else {
      if (sm) drawPipe(sx + sw * 0.28, sy + sh, mx + mw / 2, my, cyan, true);
      else drawPipe(sx + sw, sy + sh / 2, mx, my + mh * 0.52, cyan, true);
      drawPipe(mx + mw, my + mh * 0.5, dx, dy + dh * 0.5, hitDisk ? rose : muted, hitDisk, !hitDisk);
    }

    // 1. SQL Source
    box(sx, sy, sw, sh, 12, card, flag === 2 ? cyan : border, 1.4);
    const scx = sx + sw / 2, smw = sw - 12;
    txt("SQL 执行流", scx, sy + (sm ? 18 : 28), cyan, sm ? 11 : 12, false, smw);
    txt(spec[0], scx, sy + (sm ? 34 : 54), text, sm ? 10 : 11, false, smw);
    txt(`${rowsK}k × ${rowW}B`, scx, sy + (sm ? 49 : sh - 20), muted, sm ? 10 : 11, true, smw);
    if (!sm) txt(flag === 2 ? "0 temp alloc" : `${used.toFixed(1)} MB est.`, scx, sy + sh - 42, flag === 2 ? cyan : violet, 11, true, smw);

    // 2. Memory Tank
    box(mx, my, mw, mh, 12, card, flag ? border : hitDisk ? rose : cyan, hitDisk ? 1.8 : 1.4);
    const mcx = mx + mw / 2, tp = sm ? 8 : 14, tx = mx + tp, ty = my + 34, tw = mw - tp * 2, th = Math.max(46, mh - 60);
    txt(sm ? "Memory 缓冲槽" : "Memory / TempTable 内存槽", mcx, my + 22, flag ? muted : text, sm ? 11 : 12, false, mw - 12);
    box(tx, ty, tw, th, 8, well, border, 1);

    if (flag === 0) {
      const fh = Math.max(0, th * Math.min(1, curMB / scaleMax));
      if (fh > 1) {
        g.save(); g.beginPath(); g.roundRect(tx + 1, ty + 1, tw - 2, th - 2, 7); g.clip();
        const topY = ty + th - fh, grad = g.createLinearGradient(0, topY, 0, ty + th);
        grad.addColorStop(0, hitDisk ? rose : cyan);
        if (hitDisk) grad.addColorStop(0.48, gold);
        grad.addColorStop(1, hitDisk ? cyan : violet);
        g.fillStyle = grad; g.globalAlpha = 0.45; g.beginPath(); g.moveTo(tx, ty + th);
        for (let x = 0; x <= tw; x += 8) g.lineTo(tx + x, topY + Math.sin(x * 0.08 + phase * Math.PI * 4) * (reduced ? 0 : 2.3));
        g.lineTo(tx + tw, ty + th); g.closePath(); g.fill(); g.restore();
      }
    }

    const ceilY = ty + th - th * Math.min(0.92, Math.max(0.14, ceil / scaleMax));
    const ceilCol = hitDisk ? rose : gold;
    g.save(); g.strokeStyle = ceilCol; g.lineWidth = 1.6; g.setLineDash([5, 4]);
    g.beginPath(); g.moveTo(tx - 3, ceilY); g.lineTo(tx + tw + 3, ceilY); g.stroke(); g.restore();
    const ceilLbl = `上限 ${ceil}MB`;
    g.font = `600 10px ${MONO}`;
    const lblW = Math.min(tw - 14, Math.ceil(g.measureText(ceilLbl).width));
    const pillW = lblW + 10, pillH = 15;
    const pillX = tx + tw - 4 - pillW, pillY = Math.max(ty + 3, ceilY - pillH - 3);
    box(pillX, pillY, pillW, pillH, 4, card, border, 0.8);
    txt(ceilLbl, pillX + pillW - 5, pillY + 11, ceilCol, 10, true, lblW, "right");

    if (flag === 2) { txt("跳过临时表", mcx, ty + th / 2 - 4, cyan, 11, false, tw - 8); txt("0.0 MB", mcx, ty + th / 2 + 12, muted, 10, true, tw - 8); }
    else if (flag === 1) { txt("不支持 TEXT/BLOB", mcx, ty + th / 2 - 4, rose, 11, false, tw - 8); txt("直接绕过内存", mcx, ty + th / 2 + 12, muted, 10, false, tw - 8); }
    else txt(`${curMB.toFixed(1)} MB`, mcx, ty + th / 2 + 8, text, sm ? 12 : 14, true, tw - 8);
    txt(`min(${tmpMB},${heapMB}) MB`, mcx, my + mh - 9, muted, 10, true, mw - 10);

    // 3. InnoDB Disk Box (ibtmp1)
    box(dx, dy, dw, dh, 12, card, hitDisk ? rose : border, hitDisk ? 2 : 1.2);
    if (hitDisk) box(dx, dy, dw, dh, 12, rose, undefined, 0, 0.14);
    const dcx = dx + dw / 2, dcy = dy + dh * 0.56, dmw = dw - 10;

    if (hitDisk) {
      g.save(); g.beginPath(); g.roundRect(dx, dy, dw, dh, 12); g.clip();
      for (let i = 0; i < (reduced ? 1 : 2); i++) {
        const u = reduced ? 0.55 : (phase * 1.3 + i * 0.5) % 1;
        g.strokeStyle = i ? gold : rose; g.globalAlpha = (1 - u) * 0.65; g.lineWidth = 1.8;
        g.beginPath(); g.arc(dcx, dcy, 12 + u * Math.min(dw, dh) * 0.42, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }

    const cw = sm ? 32 : 44, cy = dcy - 10;
    g.strokeStyle = hitDisk ? rose : muted; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(dcx, cy, cw / 2, 5.5, 0, 0, Math.PI * 2);
    g.moveTo(dcx - cw / 2, cy); g.lineTo(dcx - cw / 2, cy + 20);
    g.ellipse(dcx, cy + 20, cw / 2, 5.5, 0, Math.PI, 0, true); g.lineTo(dcx + cw / 2, cy); g.stroke();

    txt(sm ? "InnoDB 磁盘" : "InnoDB 磁盘临时表", dcx, dy + 22, hitDisk ? rose : muted, sm ? 11 : 12, false, dmw);
    txt("ibtmp1", dcx, dy + 38, hitDisk ? gold : muted, 10, true, dmw);
    txt(hitDisk ? `${flag === 1 ? "直接落盘" : "转换落盘"} ${curMB.toFixed(1)}MB` : spill ? "等待溢出..." : "待机 · 0 磁盘 I/O", dcx, dy + dh - 11, hitDisk ? text : muted, 10, false, dmw);
  };

  const drawBtree = (p: Pal): void => {
    const [, card, , border, , text, muted, cyan, violet, rose, gold] = p;
    const lvls = getLevels();
    txt("INNODB ORDER-4 B+TREE (MAX 3 KEYS / PAGE)", 14, 19, muted, 10, true, w - 108, "left");
    txt(`${btCount}/${MAX_N} KEYS`, w - 14, 19, cyan, 10, true, undefined, "right");
    if (!lvls.length) { txt("B+Tree 为空 — 输入键值或点击「批量自增 / 随机」开始实验", w / 2, h / 2, muted, 12, false, w - 24); return; }

    const leaves = lvls[lvls.length - 1], lc = leaves.length, availW = Math.max(220, w - 28), gapX = lc > 7 ? 8 : 12;
    const nw = Math.max(54, Math.min(102, (availW - gapX * Math.max(0, lc - 1)) / lc)), nh = lvls.length >= 4 ? 34 : 38;
    const totalW = lc * nw + Math.max(0, lc - 1) * gapX, sc = totalW > availW ? availW / totalW : 1;
    const lvlY = (lvl: number): number => (lvls.length === 1 ? h / 2 : 50 + (lvl / (lvls.length - 1)) * (h - 90));

    const pos = new Map<number, [number, number]>();
    leaves.forEach((n, i) => pos.set(n.i, [-totalW / 2 + i * (nw + gapX) + nw / 2, lvlY(lvls.length - 1)]));
    for (let l = lvls.length - 2; l >= 0; l--) {
      for (const n of lvls[l]) {
        const a = pos.get(n.c[0]?.i ?? -1), b = pos.get(n.c[n.c.length - 1]?.i ?? -1);
        if (a && b) pos.set(n.i, [(a[0] + b[0]) / 2, lvlY(l)]);
      }
    }

    g.save(); g.translate(w / 2, h / 2); g.scale(sc, sc); g.translate(0, -h / 2);

    // 1. Parent → child edges
    for (let l = 0; l < lvls.length - 1; l++) {
      for (const par of lvls[l]) {
        const pp = pos.get(par.i);
        if (!pp) continue;
        const cc = par.c.length;
        par.c.forEach((ch, ci) => {
          const cp = pos.get(ch.i);
          if (!cp) return;
          const sx = pp[0] + (cc === 1 ? 0 : (ci / (cc - 1) - 0.5) * nw * 0.72), sy = pp[1] + nh / 2, ey = cp[1] - nh / 2;
          const on = btPath.has(par.i) && btPath.has(ch.i);
          g.beginPath(); g.moveTo(sx, sy); g.bezierCurveTo(sx, (sy + ey) / 2, cp[0], (sy + ey) / 2, cp[0], ey);
          g.strokeStyle = on ? cyan : border; g.lineWidth = on ? 2 : 1.2; g.stroke();
        });
      }
    }

    // 2. Leaf doubly-linked list arrows (↔)
    g.strokeStyle = cyan; g.lineWidth = 1.4; g.globalAlpha = 0.78;
    for (let i = 0; i < lc - 1; i++) {
      const a = pos.get(leaves[i].i), b = pos.get(leaves[i + 1].i);
      if (!a || !b) continue;
      const x1 = a[0] + nw / 2 + 1, x2 = b[0] - nw / 2 - 1, y = a[1];
      if (x2 > x1 + 2) {
        g.beginPath(); g.moveTo(x1, y); g.lineTo(x2, y);
        g.moveTo(x1 + 3.5, y - 2.5); g.lineTo(x1, y); g.lineTo(x1 + 3.5, y + 2.5);
        g.moveTo(x2 - 3.5, y - 2.5); g.lineTo(x2, y); g.lineTo(x2 - 3.5, y + 2.5);
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    // 3. InnoDB page cards
    const kSz = Math.max(10, Math.min(12, Math.floor(nw / 6.8))), sw = nw / MAX_K;
    for (const row of lvls) {
      for (const n of row) {
        const pt = pos.get(n.i);
        if (!pt) continue;
        const x = pt[0] - nw / 2, y = pt[1] - nh / 2;
        const spl = btSplitIds.has(n.i) && btFlash > 0.02, on = btPath.has(n.i);
        box(x, y, nw, nh, 7, card, spl ? rose : on ? cyan : n.l ? violet : border, spl || on ? 1.8 : 1.1);
        if (spl || on) box(x, y, nw, nh, 7, spl ? rose : cyan, undefined, 0, spl ? 0.17 : 0.13);
        const fill = n.k.length / MAX_K;
        box(x + 4, y + nh - 6, Math.max(4, (nw - 8) * fill), 3, 1.5, spl ? rose : fill === 1 ? cyan : fill >= 0.66 ? violet : gold);

        g.textBaseline = "middle";
        for (let s = 0; s < MAX_K; s++) {
          const sx = x + s * sw, val = n.k[s], cy = y + (nh - 7) / 2;
          if (s > 0) { g.strokeStyle = border; g.lineWidth = 0.8; g.beginPath(); g.moveTo(sx, y + 4); g.lineTo(sx, y + nh - 9); g.stroke(); }
          if (val !== undefined) {
            const hit = val === btKey && on;
            if (hit) box(sx + 2, y + 4, sw - 4, nh - 14, 4, gold, undefined, 0, 0.18);
            txt(String(val), sx + sw / 2, cy, hit ? gold : text, kSz, true, sw - 3);
          } else { g.globalAlpha = 0.35; txt("·", sx + sw / 2, cy, muted, kSz, true); g.globalAlpha = 1; }
        }
        g.textBaseline = "alphabetic";
      }
    }
    g.restore();

    txt(`叶子层双向链表（共 ${lc} 个数据页 · 支持高效范围扫描）`, w / 2, h - 10, muted, 10, false, w - 20);
  };

  function draw(): void {
    if (dead || w < 20 || h < 20) return;
    const p = document.documentElement.dataset.theme === "light" ? LIGHT : DARK;
    g.fillStyle = p[0]; g.fillRect(0, 0, w, h);
    g.strokeStyle = p[4]; g.lineWidth = 1; g.beginPath();
    for (let x = 28; x < w; x += 28) { g.moveTo(x, 0); g.lineTo(x, h); }
    for (let y = 28; y < h; y += 28) { g.moveTo(0, y); g.lineTo(w, y); }
    g.stroke();
    if (mode === "temp-table") drawTemp(p);
    else drawBtree(p);
  }

  function tick(ts: number): void {
    if (dead) return;
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    let more = false;
    if (mode === "temp-table" && !reduced && !document.hidden) {
      phase = (phase + dt * 0.45) % 1;
      if (prog < 1) prog = Math.min(1, prog + dt * 0.6);
      more = true;
    } else if (mode === "btree" && btFlash > 0.01 && !reduced) {
      btFlash = Math.max(0, btFlash - dt * 0.95);
      more = btFlash > 0.01;
    }
    draw();
    raf = more ? requestAnimationFrame(tick) : 0;
  }

  function ensureLoop(): void {
    if (dead || raf || document.hidden) return;
    if (reduced) { draw(); return; }
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }

  function resize(): void {
    const r = cv.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(200, Math.round(r.width));
    h = Math.max(200, Math.round(r.height));
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  // --- Delegated Events ---
  const readKey = (): number | null => {
    if (!keyIn) return null;
    const n = Number.parseInt(keyIn.value, 10);
    if (!Number.isFinite(n) || n < 1 || n > 999) {
      logA = "请输入 1–999 的整数键值"; logB = "示例：输入 47 后点击「插入」或「查找键值」。";
      syncBtUi(); keyIn.focus(); return null;
    }
    return n;
  };

  root.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const btn = e.target.closest("button");
    if (!btn) return;

    const m = btn.dataset.mode;
    if ((m === "temp-table" || m === "btree") && m !== mode) {
      mode = m; stopBatch(); stopRaf();
      root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
      root.querySelectorAll<HTMLElement>("[data-controls],[data-legend]").forEach((el) => { el.hidden = (el.dataset.controls ?? el.dataset.legend) !== mode; });
      if (mode === "temp-table") { syncTempUi(); if (reduced) { prog = 1; draw(); } else ensureLoop(); }
      else { syncBtUi(); draw(); }
      return;
    }
    const pid = btn.dataset.preset;
    if (isPreset(pid)) {
      preset = pid;
      root.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      prog = reduced ? 1 : 0; syncTempUi();
      if (reduced) draw(); else ensureLoop();
      return;
    }
    if (btn.dataset.action === "replay") {
      prog = reduced ? 1 : 0; syncTempUi();
      if (reduced) draw(); else ensureLoop();
      return;
    }
    const act = btn.dataset.bt;
    if (!act) return;
    if (act === "insert" || act === "search") {
      const k = readKey();
      if (k === null) return;
      stopBatch();
      if (act === "insert") { insertKey(k); if (keyIn) keyIn.value = ""; }
      else searchKey(k);
    } else if (act === "rand1") {
      stopBatch();
      if (btCount >= MAX_N) { insertKey(1); return; }
      const [k] = pickRand(1);
      if (k !== undefined) insertKey(k);
    } else if (act === "seq8") {
      if (btCount >= MAX_N) { insertKey(1); return; }
      let c = btRoot;
      while (c && !c.l) c = c.c[c.c.length - 1] ?? c;
      const base = c?.k[c.k.length - 1] ?? 0;
      if (base >= 999) { logA = "当前最大键已达 999，无法继续自增"; logB = "点击「清空重置」可从 10 开始演示。"; syncBtUi(); return; }
      const step = base + 80 <= 999 ? 10 : Math.max(1, Math.floor((999 - base) / 8));
      const keys: number[] = [];
      for (let i = 1; i <= 8; i++) if (base + i * step <= 999) keys.push(base + i * step);
      if (keys.length) runBatch(keys);
    } else if (act === "rand8") {
      if (btCount >= MAX_N) { insertKey(1); return; }
      const keys = pickRand(8);
      if (keys.length) runBatch(keys);
    } else if (act === "reset") {
      resetTree(false);
    }
  }, { signal });

  root.addEventListener("input", (e) => {
    if (!(e.target instanceof HTMLInputElement)) return;
    const p = e.target.dataset.param;
    if (!p) return;
    const v = Number(e.target.value), out = root.querySelector<HTMLElement>(`[data-out="${p}"]`);
    if (p === "tmp") { tmpMB = v; if (out) out.textContent = `${v} MB`; }
    else if (p === "heap") { heapMB = v; if (out) out.textContent = `${v} MB`; }
    else if (p === "rows") { rowsK = v; if (out) out.textContent = `${v}k 行`; }
    else if (p === "width") { rowW = v; if (out) out.textContent = `${v} B`; }
    prog = 1; syncTempUi(); draw();
  }, { signal });

  keyIn?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const k = readKey();
    if (k !== null) { stopBatch(); insertKey(k); if (keyIn) keyIn.value = ""; }
  }, { signal });

  window.addEventListener("animasomni:theme", () => draw(), { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopRaf();
    else if (mode === "temp-table" && !reduced) ensureLoop();
  }, { signal });
  rmMql.addEventListener("change", (e) => {
    reduced = e.matches;
    if (reduced) { stopRaf(); prog = 1; draw(); }
    else if (mode === "temp-table") ensureLoop();
  }, { signal });

  const ro = new ResizeObserver(() => resize());
  ro.observe(cv);
  resetTree(true);
  if (mode === "temp-table") { syncTempUi(); if (!reduced) ensureLoop(); }
  else syncBtUi();
  resize();

  return () => {
    if (dead) return;
    dead = true;
    stopRaf();
    stopBatch();
    ro.disconnect();
    ac.abort();
  };
}
