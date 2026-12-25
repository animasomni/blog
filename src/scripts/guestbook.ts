import { guestbookConfig, type GuestbookNote, type NoteColor } from "@config/guestbook";

type BoardView = "wall" | "list";
type ApiError = Error & { status?: number };

interface AdminSummary {
  active?: number;
  deleted?: number;
  pinned?: number;
  totalViews?: number;
  totalLikes?: number;
}

interface AdminNote {
  id: string;
  content: string;
  author: string;
  email?: string | null;
  emoji?: string;
  createdAt?: string;
  pinned?: boolean;
  deletedAt?: string | null;
}

interface AdminPayload {
  summary?: AdminSummary;
  notes?: AdminNote[];
}

interface ActiveHandlers {
  onKeyDown: (e: KeyboardEvent) => void;
  clearToast: () => void;
}

const ADMIN_TOKEN_KEY = "animasomni-admin-token";
const AUTH_ERR = "口令无效或已过期，请重新输入";

let activeHandlers: ActiveHandlers | null = null;
let docBound = false;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function mk<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function mkErr(msg: string, status?: number): ApiError {
  const err: ApiError = new Error(msg);
  err.status = status;
  return err;
}

function errInfo(e: unknown, fallback: string): { msg: string; status?: number } {
  const msg = e instanceof Error && e.message ? e.message : fallback;
  const status =
    e instanceof Error && "status" in e && typeof e.status === "number" ? e.status : undefined;
  return { msg, status };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = mk("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function trapFocus(modal: HTMLElement, e: KeyboardEvent): void {
  const list = Array.from(
    modal.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
  if (!list.length) return;
  const first = list[0];
  const last = list[list.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || !modal.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !modal.contains(active)) {
    e.preventDefault();
    first.focus();
  }
}

function setupAdmin(
  root: HTMLElement,
  opts: {
    getNotes: () => GuestbookNote[];
    refreshWall: () => Promise<void>;
    notify: (msg: string) => void;
    closeCompose: () => void;
  }
): (restoreFocus?: boolean) => boolean {
  const modal = root.querySelector<HTMLElement>("[data-gb-admin-modal]");
  if (!modal) return () => false;

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null =>
    root.querySelector<T>(sel);
  const subEl = q("[data-gb-admin-sub]");
  const localEl = q("[data-gb-admin-local]");
  const loginForm = q<HTMLFormElement>("[data-gb-admin-login]");
  const tokenInput = q<HTMLInputElement>("[data-gb-admin-token]");
  const submitBtn = q<HTMLButtonElement>("[data-gb-admin-submit]");
  const loginErrEl = q("[data-gb-admin-err]");
  const panelEl = q("[data-gb-admin-panel]");
  const panelErrEl = q("[data-gb-admin-panel-err]");
  const statusEl = q("[data-gb-admin-status]");
  const listEl = q("[data-gb-admin-list]");
  const refreshBtn = q<HTMLButtonElement>("[data-gb-admin-refresh]");
  const exportBtn = q<HTMLButtonElement>("[data-gb-admin-export]");
  const adminCloseBtn = modal.querySelector<HTMLElement>("[data-gb-admin-close]");

  const apiBase = guestbookConfig.apiUrl.replace(/\/guestbook\/?$/, "");
  let token = "";
  let prevFocus: HTMLElement | null = null;

  const readToken = (): string => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  };

  const saveToken = (v: string): void => {
    token = v;
    try {
      if (v) sessionStorage.setItem(ADMIN_TOKEN_KEY, v);
      else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // Ignore restricted sessionStorage
    }
  };

  const setErr = (el: HTMLElement | null, msg: string): void => {
    if (!el) return;
    el.textContent = msg;
    el.hidden = !msg;
  };

  const showMode = (m: "local" | "login" | "panel"): void => {
    if (localEl) localEl.hidden = m !== "local";
    if (loginForm) loginForm.hidden = m !== "login";
    if (panelEl) panelEl.hidden = m !== "panel";
  };

  const apiReq = async (
    path: string,
    tk: string,
    req?: { method?: string; headers?: Record<string, string>; body?: string }
  ): Promise<Response> => {
    let res: Response;
    try {
      res = await fetch(`${apiBase}${path}`, {
        method: req?.method,
        body: req?.body,
        headers: { Authorization: `Bearer ${tk}`, ...req?.headers },
      });
    } catch {
      throw mkErr("无法连接远端服务，请检查网络后重试");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      const serverMsg = typeof body.error === "string" ? body.error.trim() : "";
      if (res.status === 401) throw mkErr(serverMsg || AUTH_ERR, 401);
      if (res.status === 403) throw mkErr(serverMsg || "管理功能未开启或无访问权限", 403);
      if (res.status === 429) throw mkErr(serverMsg || "请求过于频繁，请稍后再试", 429);
      throw mkErr(serverMsg || `操作失败（HTTP ${res.status}）`, res.status);
    }
    return res;
  };

  const logout = (toast?: string, err?: string): void => {
    saveToken("");
    listEl?.replaceChildren();
    loginForm?.reset();
    showMode("login");
    setErr(panelErrEl, "");
    setErr(loginErrEl, err || "");
    if (toast) opts.notify(toast);
    if (!modal.hidden) tokenInput?.focus();
  };

  const mutate = async (
    id: string,
    method: "PATCH" | "DELETE",
    body: Record<string, boolean> | undefined,
    wrap: HTMLElement,
    okMsg: string
  ): Promise<void> => {
    if (!token) return;
    const btns = Array.from(wrap.querySelectorAll<HTMLButtonElement>("button"));
    btns.forEach((b) => (b.disabled = true));
    setErr(panelErrEl, "");
    try {
      await apiReq(`/guestbook/${encodeURIComponent(id)}`, token, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!root.isConnected) return;
      opts.notify(okMsg);
      const [reloaded] = await Promise.all([load(false), opts.refreshWall()]);
      if (!reloaded && root.isConnected) {
        btns.forEach((b) => (b.disabled = false));
      }
    } catch (e) {
      if (!root.isConnected) return;
      const { msg, status } = errInfo(e, "操作失败，请重试");
      if (status === 401 || status === 403) {
        logout(undefined, msg);
      } else {
        setErr(panelErrEl, msg);
        btns.forEach((b) => (b.disabled = false));
      }
    }
  };

  const renderPanel = (data: AdminPayload): void => {
    const s = data.summary || {};
    const keys: Array<keyof AdminSummary> = [
      "active",
      "deleted",
      "pinned",
      "totalViews",
      "totalLikes",
    ];
    keys.forEach((k) => {
      const el = q(`[data-gb-kpi="${k}"]`);
      if (el) el.textContent = Number(s[k] ?? 0).toLocaleString("zh-CN");
    });

    const notes = Array.isArray(data.notes) ? data.notes : [];
    if (statusEl) statusEl.textContent = `共 ${notes.length} 条记录`;
    if (!listEl) return;
    listEl.replaceChildren();

    if (!notes.length) {
      listEl.appendChild(mk("p", "gb-admin-empty muted", "暂无留言记录"));
      return;
    }

    const mkAct = (cls: string, label: string, onClick: () => void): HTMLButtonElement => {
      const b = mk("button", `gb-act-btn ${cls}`, label);
      b.type = "button";
      b.addEventListener("click", onClick);
      return b;
    };

    notes.forEach((n) => {
      const deleted = Boolean(n.deletedAt);
      const pinned = Boolean(n.pinned);
      const row = mk("article", `gb-admin-row${deleted ? " is-deleted" : ""}`);
      const top = mk("div", "gb-admin-row-top");
      const meta = mk("div", "gb-admin-row-meta");
      meta.append(
        mk("span", "gb-admin-emoji", n.emoji || "✦"),
        mk("strong", "gb-admin-author", n.author || guestbookConfig.defaultAuthor),
        mk("time", "mono muted", n.createdAt || "")
      );
      if (n.email) meta.appendChild(mk("span", "gb-admin-email mono", n.email));

      const badges = mk("div", "gb-admin-badges");
      badges.appendChild(
        mk("span", `gb-badge ${deleted ? "gb-badge--deleted" : "gb-badge--active"}`, deleted ? "已删除" : "活跃")
      );
      if (pinned && !deleted) badges.appendChild(mk("span", "gb-badge gb-badge--pinned", "置顶"));
      top.append(meta, badges);

      const acts = mk("div", "gb-admin-row-actions");
      if (deleted) {
        acts.appendChild(
          mkAct("gb-act-btn--restore", "恢复", () => {
            void mutate(n.id, "PATCH", { restore: true }, acts, "已恢复留言");
          })
        );
      } else {
        acts.append(
          mkAct("gb-act-btn--pin", pinned ? "取消置顶" : "置顶", () => {
            void mutate(n.id, "PATCH", { pinned: !pinned }, acts, pinned ? "已取消置顶" : "已置顶留言");
          }),
          mkAct("gb-act-btn--danger", "删除", () => {
            void mutate(n.id, "DELETE", undefined, acts, "已删除留言");
          })
        );
      }

      row.append(top, mk("p", "gb-admin-content", n.content || ""), acts);
      listEl.appendChild(row);
    });
  };

  const load = async (feedback: boolean): Promise<boolean> => {
    if (!token) {
      showMode("login");
      return false;
    }
    setErr(panelErrEl, "");
    if (refreshBtn) refreshBtn.disabled = true;
    if (statusEl) statusEl.textContent = "同步数据中…";
    try {
      const res = await apiReq("/admin/guestbook", token, { headers: { Accept: "application/json" } });
      const data = (await res.json()) as AdminPayload;
      if (!root.isConnected) return false;
      renderPanel(data);
      if (feedback) opts.notify("管理数据已刷新");
      return true;
    } catch (e) {
      if (!root.isConnected) return false;
      const { msg, status } = errInfo(e, "加载管理数据失败");
      if (status === 401 || status === 403) {
        logout(undefined, msg);
      } else {
        setErr(panelErrEl, msg);
        if (statusEl) statusEl.textContent = "同步失败";
      }
      return false;
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  };

  const setOpen = (open: boolean, restoreFocus = true): void => {
    if (open) {
      if (document.activeElement instanceof HTMLElement && !modal.contains(document.activeElement)) {
        prevFocus = document.activeElement;
      }
      opts.closeCompose();
    }
    modal.hidden = !open;
    if (!open) {
      if (restoreFocus && prevFocus?.isConnected) prevFocus.focus();
      prevFocus = null;
      return;
    }
    setErr(loginErrEl, "");
    setErr(panelErrEl, "");
    if (!guestbookConfig.apiUrl) {
      showMode("local");
      if (subEl) subEl.textContent = "当前运行于本地离线便签模式。";
      adminCloseBtn?.focus();
      return;
    }
    if (subEl) subEl.textContent = "验证管理员口令后可置顶、删除、恢复留言或导出备份。";
    const saved = token || readToken();
    if (saved) {
      token = saved;
      showMode("panel");
      adminCloseBtn?.focus();
      void load(false);
    } else {
      showMode("login");
      tokenInput?.focus();
    }
  };

  q("[data-gb-admin-open]")?.addEventListener("click", () => setOpen(true));
  root.querySelectorAll("[data-gb-admin-close]").forEach((b) =>
    b.addEventListener("click", () => setOpen(false))
  );
  modal.addEventListener("click", (e) => {
    if (e.target === modal) setOpen(false);
  });

  q("[data-gb-local-export]")?.addEventListener("click", () => {
    const json = JSON.stringify(
      { exportedAt: new Date().toISOString(), mode: "local", notes: opts.getNotes() },
      null,
      2
    );
    downloadBlob(new Blob([json], { type: "application/json" }), `animasomni-guestbook-local-${todayISO()}.json`);
    opts.notify("已导出本地便签 JSON");
  });

  loginForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = (tokenInput?.value || "").trim();
    if (!val) {
      tokenInput?.focus();
      return;
    }
    setErr(loginErrEl, "");
    if (submitBtn) submitBtn.disabled = true;
    try {
      const res = await apiReq("/admin/guestbook", val, { headers: { Accept: "application/json" } });
      const data = (await res.json()) as AdminPayload;
      if (!root.isConnected) return;
      saveToken(val);
      loginForm?.reset();
      showMode("panel");
      renderPanel(data);
      adminCloseBtn?.focus();
      opts.notify("管理员验证成功");
    } catch (err) {
      if (!root.isConnected) return;
      const { msg, status } = errInfo(err, "验证失败");
      if (status === 403) saveToken("");
      setErr(loginErrEl, msg);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  refreshBtn?.addEventListener("click", () => void load(true));

  exportBtn?.addEventListener("click", async () => {
    if (!token || !exportBtn) return;
    exportBtn.disabled = true;
    setErr(panelErrEl, "");
    try {
      const res = await apiReq("/admin/export", token);
      const blob = await res.blob();
      if (!root.isConnected) return;
      downloadBlob(blob, `animasomni-backup-${todayISO()}.json`);
      opts.notify("已下载全站备份 JSON");
    } catch (err) {
      if (!root.isConnected) return;
      const { msg, status } = errInfo(err, "导出失败");
      if (status === 401 || status === 403) logout(undefined, msg);
      else setErr(panelErrEl, msg);
    } finally {
      exportBtn.disabled = false;
    }
  });

  q("[data-gb-admin-logout]")?.addEventListener("click", () => logout("已退出管理模式"));

  return (restoreFocus = true) => {
    if (modal.hidden) return false;
    setOpen(false, restoreFocus);
    return true;
  };
}

export function initGuestbook(): void {
  if (!docBound) {
    docBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented) return;
      activeHandlers?.onKeyDown(e);
    });
    document.addEventListener("astro:before-swap", () => {
      activeHandlers?.clearToast();
      activeHandlers = null;
    });
  }

  const root = document.getElementById("guestbook-app");
  if (!root || root.dataset.gbBound) return;

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null =>
    root.querySelector<T>(sel);
  const boardEl = q("[data-gb-board]");
  const listEl = q("[data-gb-list]");
  if (!boardEl || !listEl) return;
  root.dataset.gbBound = "1";

  const pagerEl = q("[data-gb-pager]");
  const pageInfoEl = q("[data-gb-page-info]");
  const countEl = q("[data-gb-count]");
  const toastEl = q("[data-gb-toast]");
  const modalEl = q("[data-gb-modal]");
  const adminModalEl = q("[data-gb-admin-modal]");
  const formEl = q<HTMLFormElement>("[data-gb-form]");
  const contentInput = q<HTMLTextAreaElement>("[data-gb-content]");
  const authorInput = q<HTMLInputElement>("[data-gb-author]");
  const emailInput = q<HTMLInputElement>("[data-gb-email]");
  const hpInput = q<HTMLInputElement>("[data-gb-hp]");
  const charCountEl = q("[data-gb-chars]");
  const submitBtn = q<HTMLButtonElement>("[data-gb-submit]");
  const prevBtn = q<HTMLButtonElement>("[data-gb-prev]");
  const nextBtn = q<HTMLButtonElement>("[data-gb-next]");
  const viewBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-gb-view]"));
  const colorBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-gb-color]"));
  const emojiBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-gb-emoji]"));

  const validColors = new Set(colorBtns.map((b) => b.dataset.gbColor || "").filter(Boolean));
  const isValidColor = (val: unknown): val is NoteColor =>
    typeof val === "string" && validColors.has(val);

  let notes: GuestbookNote[] = [];
  let view: BoardView = "wall";
  let page = 1;
  let zCounter = 20;
  let selectedColor: NoteColor = "cyan";
  let selectedEmoji = emojiBtns[0]?.dataset.gbEmoji || "✦";
  let toastTimer = 0;
  let toastHideTimer = 0;
  let composePrevFocus: HTMLElement | null = null;
  let closeAdmin: (restoreFocus?: boolean) => boolean = () => false;

  const clearToastTimers = (): void => {
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastHideTimer);
  };

  const notify = (msg: string): void => {
    if (!toastEl) return;
    clearToastTimers();
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.classList.add("is-visible");
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
      toastHideTimer = window.setTimeout(() => {
        toastEl.hidden = true;
      }, 220);
    }, 2200);
  };

  const loadLocalNotes = (): GuestbookNote[] => {
    try {
      const raw = localStorage.getItem(guestbookConfig.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter(
              (item): item is GuestbookNote =>
                item && typeof item.id === "string" && typeof item.content === "string"
            )
            .map((item) => ({
              ...item,
              color: isValidColor(item.color) ? item.color : "cyan",
              emoji: typeof item.emoji === "string" ? item.emoji : "✦",
              author: item.author || guestbookConfig.defaultAuthor,
              x: typeof item.x === "number" ? clamp(item.x, 2, 74) : 12,
              y: typeof item.y === "number" ? clamp(item.y, 4, 72) : 14,
              rotate: typeof item.rotate === "number" ? clamp(item.rotate, -5, 5) : 0,
              createdAt: item.createdAt || todayISO(),
            }));
        }
      }
    } catch {
      // Fall back to seed notes if storage is unavailable or corrupted
    }
    return guestbookConfig.seedNotes.map((n) => ({ ...n }));
  };

  const saveLocalNotes = (): void => {
    try {
      localStorage.setItem(guestbookConfig.storageKey, JSON.stringify(notes));
    } catch {
      // Ignore quota / private browsing storage restrictions
    }
  };

  const getTotalPages = (): number => Math.max(1, Math.ceil(notes.length / guestbookConfig.pageSize));

  const getPageNotes = (): GuestbookNote[] => {
    const start = (page - 1) * guestbookConfig.pageSize;
    return notes.slice(start, start + guestbookConfig.pageSize);
  };

  const syncComposeSelection = (): void => {
    colorBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbColor === selectedColor));
    });
    emojiBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbEmoji === selectedEmoji));
    });
  };

  const setModalOpen = (open: boolean, restoreFocus = true): void => {
    if (!modalEl) return;
    if (open) {
      if (document.activeElement instanceof HTMLElement && !modalEl.contains(document.activeElement)) {
        composePrevFocus = document.activeElement;
      }
      closeAdmin(false);
    }
    modalEl.hidden = !open;
    if (open) {
      contentInput?.focus();
    } else {
      if (restoreFocus && composePrevFocus?.isConnected) composePrevFocus.focus();
      composePrevFocus = null;
    }
  };

  const removeLocalNote = (id: string): void => {
    notes = notes.filter((n) => n.id !== id);
    const totalPages = getTotalPages();
    if (page > totalPages) page = totalPages;
    saveLocalNotes();
    render();
    notify("已撕下该便签");
  };

  const bindNoteInteractions = (card: HTMLElement, note: GuestbookNote): void => {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let originLeftPx = 0;
    let originTopPx = 0;
    let maxLeftPx = 0;
    let maxTopPx = 0;
    let boardW = 1;
    let boardH = 1;

    card.addEventListener("pointerdown", (e) => {
      if ((e.target as Element).closest("button")) return;
      dragging = true;
      card.style.zIndex = String(++zCounter);
      card.classList.add("is-dragging");
      card.focus({ preventScroll: true });

      const boardRect = boardEl.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      boardW = Math.max(1, boardRect.width);
      boardH = Math.max(1, boardRect.height);
      originLeftPx = cardRect.left - boardRect.left;
      originTopPx = cardRect.top - boardRect.top;
      maxLeftPx = Math.max(0, boardW - cardRect.width - 8);
      maxTopPx = Math.max(0, boardH - cardRect.height - 8);
      startX = e.clientX;
      startY = e.clientY;

      try {
        card.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic pointers
      }
    });

    card.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const nextLeft = clamp(originLeftPx + (e.clientX - startX), 8, maxLeftPx);
      const nextTop = clamp(originTopPx + (e.clientY - startY), 8, maxTopPx);
      note.x = Number(((nextLeft / boardW) * 100).toFixed(2));
      note.y = Number(((nextTop / boardH) * 100).toFixed(2));
      card.style.left = `${note.x}%`;
      card.style.top = `${note.y}%`;
    });

    const finishDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      card.classList.remove("is-dragging");
      try {
        card.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      saveLocalNotes();
    };

    card.addEventListener("pointerup", finishDrag);
    card.addEventListener("pointercancel", finishDrag);

    card.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 5 : 2;
      let dx = 0;
      let dy = 0;
      if (e.key === "ArrowLeft") dx = -step;
      else if (e.key === "ArrowRight") dx = step;
      else if (e.key === "ArrowUp") dy = -step;
      else if (e.key === "ArrowDown") dy = step;
      else return;

      e.preventDefault();
      card.style.zIndex = String(++zCounter);

      const boardRect = boardEl.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const maxX = Math.max(2, ((boardRect.width - cardRect.width - 8) / Math.max(1, boardRect.width)) * 100);
      const maxY = Math.max(2, ((boardRect.height - cardRect.height - 8) / Math.max(1, boardRect.height)) * 100);

      note.x = Number(clamp(note.x + dx, 1, maxX).toFixed(2));
      note.y = Number(clamp(note.y + dy, 1, maxY).toFixed(2));
      card.style.left = `${note.x}%`;
      card.style.top = `${note.y}%`;
      saveLocalNotes();
    });
  };

  const renderWall = (freshId?: string): void => {
    boardEl.replaceChildren();
    getPageNotes().forEach((note, idx) => {
      const card = mk("article", `gb-note${freshId === note.id ? " is-fresh" : ""}`);
      card.dataset.color = note.color;
      card.dataset.noteId = note.id;
      card.tabIndex = 0;
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", `${note.author} 的便签：${note.content}。可拖动或用方向键移动`);
      card.style.left = `${note.x}%`;
      card.style.top = `${note.y}%`;
      card.style.setProperty("--note-rot", `${note.rotate}deg`);
      card.style.zIndex = String(10 + idx);

      const head = mk("div", "gb-note-head");
      head.appendChild(mk("span", "gb-note-emoji", note.emoji));

      if (note.pinned) {
        head.appendChild(mk("span", "gb-note-pin", "置顶"));
      } else if (note.local) {
        const del = mk("button", "gb-note-del", "×");
        del.type = "button";
        del.title = "撕下这条便签";
        del.setAttribute("aria-label", "撕下这条便签");
        del.addEventListener("pointerdown", (e) => e.stopPropagation());
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          removeLocalNote(note.id);
        });
        head.appendChild(del);
      }

      const foot = mk("div", "gb-note-foot");
      foot.append(mk("strong", "", note.author), mk("time", "", note.createdAt));

      card.append(head, mk("p", "gb-note-body", note.content), foot);
      bindNoteInteractions(card, note);
      boardEl.appendChild(card);
    });
  };

  const renderList = (): void => {
    listEl.replaceChildren();
    notes.forEach((note) => {
      const item = mk("article", "gb-list-card");
      item.dataset.color = note.color;

      const top = mk("div", "gb-list-top");
      const who = mk("div", "gb-list-who");
      who.append(mk("span", "gb-note-emoji", note.emoji), mk("strong", "", note.author));
      if (note.pinned) who.appendChild(mk("span", "gb-note-pin", "置顶"));

      const right = mk("div", "gb-list-right");
      right.appendChild(mk("time", "", note.createdAt));
      if (note.local) {
        const del = mk("button", "gb-note-del", "×");
        del.type = "button";
        del.title = "删除";
        del.setAttribute("aria-label", "删除留言");
        del.addEventListener("click", () => removeLocalNote(note.id));
        right.appendChild(del);
      }

      top.append(who, right);
      item.append(top, mk("p", "gb-list-body", note.content));
      listEl.appendChild(item);
    });
  };

  const render = (freshId?: string): void => {
    const totalPages = getTotalPages();
    page = clamp(page, 1, totalPages);

    viewBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbView === view));
    });

    if (countEl) countEl.textContent = `共 ${notes.length} 条留言`;

    const isWall = view === "wall";
    boardEl.hidden = !isWall;
    listEl.hidden = isWall;
    if (pagerEl) pagerEl.hidden = !isWall;
    if (pageInfoEl) pageInfoEl.textContent = `第 ${page} / ${totalPages} 页`;
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;

    if (isWall) renderWall(freshId);
    else renderList();
  };

  const syncFromRemote = async (showFeedback: boolean): Promise<void> => {
    if (!guestbookConfig.apiUrl) {
      if (showFeedback) {
        notes = loadLocalNotes();
        render();
        notify("已刷新便签墙");
      }
      return;
    }

    try {
      const res = await fetch(guestbookConfig.apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!root.isConnected) return;
      if (Array.isArray(data)) {
        const posMap = new Map(notes.map((n) => [n.id, { x: n.x, y: n.y, rotate: n.rotate }]));
        notes = data
          .filter(
            (item): item is GuestbookNote =>
              item && typeof item.id === "string" && typeof item.content === "string"
          )
          .map((item) => {
            const localPos = posMap.get(item.id);
            return {
              ...item,
              color: isValidColor(item.color) ? item.color : "cyan",
              emoji: typeof item.emoji === "string" ? item.emoji : "✦",
              author: item.author || guestbookConfig.defaultAuthor,
              x: localPos ? localPos.x : clamp(Number(item.x) || 12, 2, 74),
              y: localPos ? localPos.y : clamp(Number(item.y) || 14, 4, 72),
              rotate: localPos ? localPos.rotate : clamp(Number(item.rotate) || 0, -6, 6),
              createdAt: item.createdAt || todayISO(),
              local: false,
            };
          });
        saveLocalNotes();
        render();
      }
      if (showFeedback) notify("已同步最新留言");
    } catch {
      if (showFeedback && root.isConnected) notify("远端同步失败，已展示本地便签");
    }
  };

  const tidyCurrentPage = (): void => {
    const pageNotes = getPageNotes();
    if (!pageNotes.length) return;

    const isMobile = window.innerWidth <= 680;
    const cols = isMobile ? 2 : Math.min(4, Math.max(2, Math.ceil(pageNotes.length / 2)));
    const rows = Math.max(1, Math.ceil(pageNotes.length / cols));
    const xStep = cols > 1 ? (isMobile ? 47 : 72 / (cols - 1)) : 0;
    const yStep = rows > 1 ? (isMobile ? 26 : 44 / (rows - 1)) : 0;

    pageNotes.forEach((note, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      note.x = clamp(Math.round((isMobile ? 3 : 4) + col * xStep), 2, 74);
      note.y = clamp(Math.round((isMobile ? 4 : 8) + row * yStep), 4, 72);
      note.rotate = Number(((i % 2 === 0 ? -1 : 1) * (0.9 + (i % 3) * 0.55)).toFixed(1));
    });

    saveLocalNotes();
    view = "wall";
    boardEl.classList.add("is-tidying");
    render();
    window.setTimeout(() => boardEl.classList.remove("is-tidying"), 460);
    notify("已整齐排列当前页便签");
  };

  const handleSubmit = async (): Promise<void> => {
    const content = (contentInput?.value || "").trim().slice(0, guestbookConfig.maxLength);
    if (!content) {
      contentInput?.focus();
      return;
    }

    const author = (authorInput?.value || "").trim().slice(0, 20) || guestbookConfig.defaultAuthor;
    const email = (emailInput?.value || "").trim().slice(0, 80);
    const website = (hpInput?.value || "").trim();

    const idx = notes.length;
    const newNote: GuestbookNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      content,
      author,
      color: selectedColor,
      emoji: selectedEmoji,
      x: clamp(8 + ((idx * 23) % 62), 4, 70),
      y: clamp(10 + ((idx * 17) % 48), 6, 62),
      rotate: Number(((Math.random() - 0.5) * 4.4).toFixed(1)),
      createdAt: todayISO(),
      local: true,
    };

    if (submitBtn) submitBtn.disabled = true;

    if (guestbookConfig.apiUrl) {
      try {
        const res = await fetch(guestbookConfig.apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...newNote,
            email: email || undefined,
            website: website || undefined,
          }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          if (!root.isConnected) return;
          notify(
            errBody.error ||
              (res.status === 429 ? "留言太频繁，请稍后再试" : "提交失败，请稍后重试")
          );
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        const saved = (await res.json()) as Partial<GuestbookNote>;
        if (!root.isConnected) return;
        if (saved.id) newNote.id = saved.id;
        if (typeof saved.content === "string" && saved.content) newNote.content = saved.content;
        if (typeof saved.author === "string" && saved.author) newNote.author = saved.author;
        if (typeof saved.x === "number" && Number.isFinite(saved.x)) newNote.x = saved.x;
        if (typeof saved.y === "number" && Number.isFinite(saved.y)) newNote.y = saved.y;
        if (typeof saved.rotate === "number" && Number.isFinite(saved.rotate)) {
          newNote.rotate = saved.rotate;
        }
        if (saved.createdAt) newNote.createdAt = saved.createdAt;
        newNote.local = false;
      } catch {
        if (!root.isConnected) return;
        notify("无法连接留言服务，请检查网络后重试");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }

    const firstNonPinned = notes.findIndex((n) => !n.pinned);
    if (firstNonPinned < 0) notes.push(newNote);
    else notes.splice(firstNonPinned, 0, newNote);

    page = 1;
    saveLocalNotes();
    render(newNote.id);

    formEl?.reset();
    if (charCountEl) charCountEl.textContent = `0 / ${guestbookConfig.maxLength}`;
    if (submitBtn) submitBtn.disabled = false;
    setModalOpen(false);
    notify("便签已贴上留言墙 ✦");
  };

  notes = loadLocalNotes();
  closeAdmin = setupAdmin(root, {
    getNotes: () => notes,
    refreshWall: () => syncFromRemote(false),
    notify,
    closeCompose: () => setModalOpen(false, false),
  });

  viewBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next: BoardView = btn.dataset.gbView === "list" ? "list" : "wall";
      if (next === view) return;
      view = next;
      render();
    });
  });

  q("[data-gb-tidy]")?.addEventListener("click", tidyCurrentPage);

  q("[data-gb-refresh]")?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLElement;
    btn.classList.add("is-spinning");
    window.setTimeout(() => btn.classList.remove("is-spinning"), 500);
    void syncFromRemote(true);
  });

  q("[data-gb-open]")?.addEventListener("click", () => setModalOpen(true));
  root.querySelectorAll("[data-gb-close]").forEach((btn) => {
    btn.addEventListener("click", () => setModalOpen(false));
  });
  modalEl?.addEventListener("click", (e) => {
    if (e.target === modalEl) setModalOpen(false);
  });

  prevBtn?.addEventListener("click", () => {
    if (page > 1) {
      page--;
      render();
    }
  });

  nextBtn?.addEventListener("click", () => {
    if (page < getTotalPages()) {
      page++;
      render();
    }
  });

  colorBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = btn.dataset.gbColor;
      if (!isValidColor(c)) return;
      selectedColor = c;
      syncComposeSelection();
    });
  });

  emojiBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const em = btn.dataset.gbEmoji;
      if (!em) return;
      selectedEmoji = em;
      syncComposeSelection();
    });
  });

  contentInput?.addEventListener("input", () => {
    if (!contentInput || !charCountEl) return;
    charCountEl.textContent = `${contentInput.value.length} / ${guestbookConfig.maxLength}`;
  });

  formEl?.addEventListener("submit", (e) => {
    e.preventDefault();
    void handleSubmit();
  });

  activeHandlers = {
    clearToast: clearToastTimers,
    onKeyDown: (e) => {
      if (!root.isConnected) return;
      if (document.querySelector("#article-lightbox:not([hidden])")) return;
      const openModal =
        adminModalEl && !adminModalEl.hidden
          ? adminModalEl
          : modalEl && !modalEl.hidden
            ? modalEl
            : null;
      if (!openModal) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (openModal === adminModalEl) closeAdmin();
        else setModalOpen(false);
      } else if (e.key === "Tab") {
        trapFocus(openModal, e);
      }
    },
  };

  syncComposeSelection();
  render();

  if (guestbookConfig.apiUrl) {
    void syncFromRemote(false);
  }
}
