import {
  guestbookConfig,
  NOTE_COLORS,
  NOTE_EMOJIS,
  type GuestbookNote,
  type NoteColor,
} from "@config/guestbook";

type BoardView = "wall" | "list";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isValidColor(val: unknown): val is NoteColor {
  return typeof val === "string" && NOTE_COLORS.some((c) => c.id === val);
}

class GuestbookController {
  private root: HTMLElement;
  private boardEl: HTMLElement;
  private listEl: HTMLElement;
  private pagerEl: HTMLElement | null;
  private pageInfoEl: HTMLElement | null;
  private countEl: HTMLElement | null;
  private toastEl: HTMLElement | null;
  private modalEl: HTMLElement | null;
  private formEl: HTMLFormElement | null;
  private contentInput: HTMLTextAreaElement | null;
  private authorInput: HTMLInputElement | null;
  private emailInput: HTMLInputElement | null;
  private charCountEl: HTMLElement | null;
  private submitBtn: HTMLButtonElement | null;
  private prevBtn: HTMLButtonElement | null;
  private nextBtn: HTMLButtonElement | null;
  private viewBtns: HTMLButtonElement[];
  private colorBtns: HTMLButtonElement[];
  private emojiBtns: HTMLButtonElement[];

  private notes: GuestbookNote[] = [];
  private view: BoardView = "wall";
  private page = 1;
  private zCounter = 20;
  private selectedColor: NoteColor = "cyan";
  private selectedEmoji: string = NOTE_EMOJIS[0];
  private toastTimer = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    const board = root.querySelector<HTMLElement>("[data-gb-board]");
    const list = root.querySelector<HTMLElement>("[data-gb-list]");
    if (!board || !list) throw new Error("Guestbook elements missing");

    this.boardEl = board;
    this.listEl = list;
    this.pagerEl = root.querySelector("[data-gb-pager]");
    this.pageInfoEl = root.querySelector("[data-gb-page-info]");
    this.countEl = root.querySelector("[data-gb-count]");
    this.toastEl = root.querySelector("[data-gb-toast]");
    this.modalEl = root.querySelector("[data-gb-modal]");
    this.formEl = root.querySelector("[data-gb-form]");
    this.contentInput = root.querySelector("[data-gb-content]");
    this.authorInput = root.querySelector("[data-gb-author]");
    this.emailInput = root.querySelector("[data-gb-email]");
    this.charCountEl = root.querySelector("[data-gb-chars]");
    this.submitBtn = root.querySelector("[data-gb-submit]");
    this.prevBtn = root.querySelector("[data-gb-prev]");
    this.nextBtn = root.querySelector("[data-gb-next]");
    this.viewBtns = Array.from(root.querySelectorAll("[data-gb-view]"));
    this.colorBtns = Array.from(root.querySelectorAll("[data-gb-color]"));
    this.emojiBtns = Array.from(root.querySelectorAll("[data-gb-emoji]"));

    this.notes = this.loadLocalNotes();
    this.bindEvents();
    this.render();

    if (guestbookConfig.apiUrl) {
      void this.syncFromRemote(false);
    }
  }

  private loadLocalNotes(): GuestbookNote[] {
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
  }

  private saveLocalNotes(): void {
    try {
      localStorage.setItem(guestbookConfig.storageKey, JSON.stringify(this.notes));
    } catch {
      // Ignore quota / private browsing storage restrictions
    }
  }

  private async syncFromRemote(showFeedback: boolean): Promise<void> {
    if (!guestbookConfig.apiUrl) {
      if (showFeedback) {
        this.notes = this.loadLocalNotes();
        this.render();
        this.notify("已刷新便签墙");
      }
      return;
    }

    try {
      const res = await fetch(guestbookConfig.apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        // Keep visitor's local dragged positions for existing note IDs
        const posMap = new Map(this.notes.map((n) => [n.id, { x: n.x, y: n.y, rotate: n.rotate }]));
        this.notes = data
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
        this.saveLocalNotes();
        this.render();
      }
      if (showFeedback) this.notify("已同步最新留言");
    } catch {
      if (showFeedback) this.notify("远端同步失败，已展示本地便签");
    }
  }

  private notify(msg: string): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    this.toastEl.classList.add("is-visible");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (!this.toastEl) return;
      this.toastEl.classList.remove("is-visible");
      window.setTimeout(() => {
        if (this.toastEl) this.toastEl.hidden = true;
      }, 220);
    }, 2200);
  }

  private bindEvents(): void {
    this.viewBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.gbView === "list" ? "list" : "wall";
        if (next === this.view) return;
        this.view = next;
        this.render();
      });
    });

    this.root.querySelector("[data-gb-tidy]")?.addEventListener("click", () => {
      this.tidyCurrentPage();
    });

    this.root.querySelector("[data-gb-refresh]")?.addEventListener("click", (e) => {
      const btn = e.currentTarget as HTMLElement;
      btn.classList.add("is-spinning");
      window.setTimeout(() => btn.classList.remove("is-spinning"), 500);
      void this.syncFromRemote(true);
    });

    this.root.querySelector("[data-gb-open]")?.addEventListener("click", () => {
      this.setModalOpen(true);
    });

    this.root.querySelectorAll("[data-gb-close]").forEach((btn) => {
      btn.addEventListener("click", () => this.setModalOpen(false));
    });

    this.modalEl?.addEventListener("click", (e) => {
      if (e.target === this.modalEl) this.setModalOpen(false);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.modalEl && !this.modalEl.hidden) {
        this.setModalOpen(false);
      }
    });

    this.prevBtn?.addEventListener("click", () => {
      if (this.page > 1) {
        this.page--;
        this.render();
      }
    });

    this.nextBtn?.addEventListener("click", () => {
      const totalPages = this.getTotalPages();
      if (this.page < totalPages) {
        this.page++;
        this.render();
      }
    });

    this.colorBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = btn.dataset.gbColor;
        if (!isValidColor(c)) return;
        this.selectedColor = c;
        this.syncComposeSelection();
      });
    });

    this.emojiBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const em = btn.dataset.gbEmoji;
        if (!em) return;
        this.selectedEmoji = em;
        this.syncComposeSelection();
      });
    });

    this.contentInput?.addEventListener("input", () => {
      if (!this.contentInput || !this.charCountEl) return;
      this.charCountEl.textContent = `${this.contentInput.value.length} / ${guestbookConfig.maxLength}`;
    });

    this.formEl?.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });

    this.syncComposeSelection();
  }

  private syncComposeSelection(): void {
    this.colorBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbColor === this.selectedColor));
    });
    this.emojiBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbEmoji === this.selectedEmoji));
    });
  }

  private setModalOpen(open: boolean): void {
    if (!this.modalEl) return;
    this.modalEl.hidden = !open;
    document.body.style.overflow = open ? "hidden" : "";
    if (open) {
      window.setTimeout(() => this.contentInput?.focus(), 40);
    }
  }

  private getTotalPages(): number {
    return Math.max(1, Math.ceil(this.notes.length / guestbookConfig.pageSize));
  }

  private getPageNotes(): GuestbookNote[] {
    const start = (this.page - 1) * guestbookConfig.pageSize;
    return this.notes.slice(start, start + guestbookConfig.pageSize);
  }

  private tidyCurrentPage(): void {
    const pageNotes = this.getPageNotes();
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
      note.rotate = Number((((i % 2 === 0 ? -1 : 1) * (0.9 + (i % 3) * 0.55))).toFixed(1));
    });

    this.saveLocalNotes();
    this.view = "wall";
    this.boardEl.classList.add("is-tidying");
    this.render();
    window.setTimeout(() => this.boardEl.classList.remove("is-tidying"), 460);
    this.notify("已整齐排列当前页便签");
  }

  private async handleSubmit(): Promise<void> {
    const content = (this.contentInput?.value || "").trim().slice(0, guestbookConfig.maxLength);
    if (!content) {
      this.contentInput?.focus();
      return;
    }

    const author = (this.authorInput?.value || "").trim().slice(0, 20) || guestbookConfig.defaultAuthor;
    const email = (this.emailInput?.value || "").trim().slice(0, 80);

    // Pick a fresh uncluttered slot near the upper-middle area
    const idx = this.notes.length;
    const newNote: GuestbookNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      content,
      author,
      color: this.selectedColor,
      emoji: this.selectedEmoji,
      x: clamp(8 + ((idx * 23) % 62), 4, 70),
      y: clamp(10 + ((idx * 17) % 48), 6, 62),
      rotate: Number(((Math.random() - 0.5) * 4.4).toFixed(1)),
      createdAt: todayISO(),
      local: true,
    };

    if (this.submitBtn) this.submitBtn.disabled = true;

    if (guestbookConfig.apiUrl) {
      try {
        const res = await fetch(guestbookConfig.apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...newNote, email: email || undefined }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          this.notify(
            errBody.error || (res.status === 429 ? "留言太频繁，请稍后再试" : "提交失败，请稍后重试")
          );
          if (this.submitBtn) this.submitBtn.disabled = false;
          return;
        }
        const saved = (await res.json()) as Partial<GuestbookNote>;
        if (saved.id) newNote.id = saved.id;
        if (saved.createdAt) newNote.createdAt = saved.createdAt;
        newNote.local = false;
      } catch {
        this.notify("无法连接留言服务，请检查网络后重试");
        if (this.submitBtn) this.submitBtn.disabled = false;
        return;
      }
    }

    // Keep pinned notes first, insert newest right after pinned notes
    const firstNonPinned = this.notes.findIndex((n) => !n.pinned);
    if (firstNonPinned < 0) this.notes.push(newNote);
    else this.notes.splice(firstNonPinned, 0, newNote);

    this.page = 1;
    this.saveLocalNotes();
    this.render(newNote.id);

    this.formEl?.reset();
    if (this.charCountEl) this.charCountEl.textContent = `0 / ${guestbookConfig.maxLength}`;
    if (this.submitBtn) this.submitBtn.disabled = false;
    this.setModalOpen(false);
    this.notify("便签已贴上留言墙 ✦");
  }

  private removeLocalNote(id: string): void {
    this.notes = this.notes.filter((n) => n.id !== id);
    const totalPages = this.getTotalPages();
    if (this.page > totalPages) this.page = totalPages;
    this.saveLocalNotes();
    this.render();
    this.notify("已撕下该便签");
  }

  private render(freshId?: string): void {
    const totalPages = this.getTotalPages();
    this.page = clamp(this.page, 1, totalPages);

    this.viewBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.gbView === this.view));
    });

    if (this.countEl) {
      this.countEl.textContent = `共 ${this.notes.length} 条留言`;
    }

    const isWall = this.view === "wall";
    this.boardEl.hidden = !isWall;
    this.listEl.hidden = isWall;
    if (this.pagerEl) this.pagerEl.hidden = !isWall;

    if (this.pageInfoEl) {
      this.pageInfoEl.textContent = `第 ${this.page} / ${totalPages} 页`;
    }
    if (this.prevBtn) this.prevBtn.disabled = this.page <= 1;
    if (this.nextBtn) this.nextBtn.disabled = this.page >= totalPages;

    if (isWall) {
      this.renderWall(freshId);
    } else {
      this.renderList();
    }
  }

  private renderWall(freshId?: string): void {
    this.boardEl.innerHTML = "";
    const pageNotes = this.getPageNotes();

    pageNotes.forEach((note, idx) => {
      const card = document.createElement("article");
      card.className = `gb-note${freshId === note.id ? " is-fresh" : ""}`;
      card.dataset.color = note.color;
      card.dataset.noteId = note.id;
      card.tabIndex = 0;
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", `${note.author} 的便签：${note.content}。可拖动或用方向键移动`);
      card.style.left = `${note.x}%`;
      card.style.top = `${note.y}%`;
      card.style.setProperty("--note-rot", `${note.rotate}deg`);
      card.style.zIndex = String(10 + idx);

      const head = document.createElement("div");
      head.className = "gb-note-head";

      const badge = document.createElement("span");
      badge.className = "gb-note-emoji";
      badge.textContent = note.emoji;
      head.appendChild(badge);

      if (note.pinned) {
        const pin = document.createElement("span");
        pin.className = "gb-note-pin";
        pin.textContent = "置顶";
        head.appendChild(pin);
      } else if (note.local) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "gb-note-del";
        del.title = "撕下这条便签";
        del.setAttribute("aria-label", "撕下这条便签");
        del.textContent = "×";
        del.addEventListener("pointerdown", (e) => e.stopPropagation());
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          this.removeLocalNote(note.id);
        });
        head.appendChild(del);
      }

      const body = document.createElement("p");
      body.className = "gb-note-body";
      body.textContent = note.content;

      const foot = document.createElement("div");
      foot.className = "gb-note-foot";
      const authorEl = document.createElement("strong");
      authorEl.textContent = note.author;
      const dateEl = document.createElement("time");
      dateEl.textContent = note.createdAt;
      foot.append(authorEl, dateEl);

      card.append(head, body, foot);
      this.bindNoteInteractions(card, note);
      this.boardEl.appendChild(card);
    });
  }

  private renderList(): void {
    this.listEl.innerHTML = "";
    this.notes.forEach((note) => {
      const item = document.createElement("article");
      item.className = "gb-list-card";
      item.dataset.color = note.color;

      const top = document.createElement("div");
      top.className = "gb-list-top";

      const who = document.createElement("div");
      who.className = "gb-list-who";
      const emoji = document.createElement("span");
      emoji.className = "gb-note-emoji";
      emoji.textContent = note.emoji;
      const name = document.createElement("strong");
      name.textContent = note.author;
      who.append(emoji, name);
      if (note.pinned) {
        const pin = document.createElement("span");
        pin.className = "gb-note-pin";
        pin.textContent = "置顶";
        who.appendChild(pin);
      }

      const right = document.createElement("div");
      right.className = "gb-list-right";
      const time = document.createElement("time");
      time.textContent = note.createdAt;
      right.appendChild(time);
      if (note.local) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "gb-note-del";
        del.title = "删除";
        del.setAttribute("aria-label", "删除留言");
        del.textContent = "×";
        del.addEventListener("click", () => this.removeLocalNote(note.id));
        right.appendChild(del);
      }

      top.append(who, right);

      const body = document.createElement("p");
      body.className = "gb-list-body";
      body.textContent = note.content;

      item.append(top, body);
      this.listEl.appendChild(item);
    });
  }

  private bindNoteInteractions(card: HTMLElement, note: GuestbookNote): void {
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
      card.style.zIndex = String(++this.zCounter);
      card.classList.add("is-dragging");
      card.focus({ preventScroll: true });

      const boardRect = this.boardEl.getBoundingClientRect();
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
      this.saveLocalNotes();
    };

    card.addEventListener("pointerup", finishDrag);
    card.addEventListener("pointercancel", finishDrag);

    // Keyboard arrow movement (Shift + Arrow for faster steps)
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
      card.style.zIndex = String(++this.zCounter);

      const boardRect = this.boardEl.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const maxX = Math.max(2, ((boardRect.width - cardRect.width - 8) / Math.max(1, boardRect.width)) * 100);
      const maxY = Math.max(2, ((boardRect.height - cardRect.height - 8) / Math.max(1, boardRect.height)) * 100);

      note.x = Number(clamp(note.x + dx, 1, maxX).toFixed(2));
      note.y = Number(clamp(note.y + dy, 1, maxY).toFixed(2));
      card.style.left = `${note.x}%`;
      card.style.top = `${note.y}%`;
      this.saveLocalNotes();
    });
  }
}

export function initGuestbook(): void {
  const root = document.getElementById("guestbook-app");
  if (!root || root.dataset.gbBound) return;
  root.dataset.gbBound = "1";
  try {
    new GuestbookController(root);
  } catch {
    // Graceful no-op if DOM markup is absent
  }
}
