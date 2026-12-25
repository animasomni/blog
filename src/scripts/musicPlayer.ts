import { musicConfig, type MusicTrack } from "@config/music";

type PlayMode = "list" | "one" | "random";

interface LyricLine {
  time: number;
  text: string;
}

interface RawMetingItem {
  title?: string;
  name?: string;
  author?: string;
  artist?: string;
  url?: string;
  pic?: string;
  cover?: string;
  lrc?: string;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const timeRe = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const row of raw.split(/\r?\n/)) {
    const matches = [...row.matchAll(timeRe)];
    if (!matches.length) continue;
    const text = row.replace(timeRe, "").trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number.parseInt(m[1], 10);
      const sec = Number.parseInt(m[2], 10);
      const msRaw = m[3] || "0";
      const ms = Number.parseInt(msRaw.padEnd(3, "0").slice(0, 3), 10);
      lines.push({ time: min * 60 + sec + ms / 1000, text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

function buildMetingUrl(template: string): string {
  const { server, type, id, auth } = musicConfig.meting;
  return template
    .replace(":server", encodeURIComponent(server))
    .replace(":type", encodeURIComponent(type))
    .replace(":id", encodeURIComponent(id))
    .replace(":auth", encodeURIComponent(auth))
    .replace(":r", String(Math.random()));
}

async function fetchWithTimeout(url: string, ms = 7000): Promise<Response> {
  const ctrl = new AbortController();
  const id = window.setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    window.clearTimeout(id);
  }
}

function parseMetingJson(rawText: string): RawMetingItem[] {
  const start = rawText.indexOf("[");
  if (start < 0) return [];
  const parsed = JSON.parse(rawText.slice(start));
  return Array.isArray(parsed) ? (parsed as RawMetingItem[]) : [];
}

class AnimasomniPlayer {
  private root: HTMLElement;
  private audio: HTMLAudioElement;
  private tracks: MusicTrack[] = [...musicConfig.local.playlist];
  private currentIndex = 0;
  private playMode: PlayMode = musicConfig.playMode;
  private showLyrics = musicConfig.showLyrics;
  private isOpen = false;

  private apis: string[] = [musicConfig.meting.api, ...musicConfig.meting.fallbackApis];
  private apiIndex = 0;
  private loadedRemote = false;
  private loadingRemote = false;
  private consecutiveErrors = 0;
  private usingLocal = true;
  private loadToken = 0;
  private erroredToken = -1;

  private lyrics: LyricLine[] = [];
  private activeLyricIdx = -1;
  private lrcCache = new Map<string, LyricLine[]>();

  private backdropEl: HTMLElement | null;
  private capsuleCover: HTMLImageElement | null;
  private capsuleTitle: HTMLElement | null;
  private capsuleSub: HTMLElement | null;
  private panelEl: HTMLElement | null;
  private panelCover: HTMLImageElement | null;
  private panelTitle: HTMLElement | null;
  private panelArtist: HTMLElement | null;
  private sourceBadge: HTMLElement | null;
  private curTimeEl: HTMLElement | null;
  private durTimeEl: HTMLElement | null;
  private progressBar: HTMLElement | null;
  private progressTrack: HTMLElement | null;
  private lrcBox: HTMLElement | null;
  private listBox: HTMLElement | null;
  private countBadge: HTMLElement | null;
  private modeBtn: HTMLButtonElement | null;
  private volInput: HTMLInputElement | null;
  private muteBtn: HTMLButtonElement | null;
  private playBtns: HTMLButtonElement[];

  constructor(root: HTMLElement) {
    this.root = root;
    this.audio = new Audio();
    this.audio.preload = "none";
    this.audio.volume = musicConfig.volume;

    this.backdropEl = root.querySelector("[data-mp-backdrop]");
    this.capsuleCover = root.querySelector("[data-mp-capsule-cover]");
    this.capsuleTitle = root.querySelector("[data-mp-capsule-title]");
    this.capsuleSub = root.querySelector("[data-mp-capsule-sub]");
    this.panelEl = root.querySelector("[data-mp-panel]");
    this.panelCover = root.querySelector("[data-mp-cover]");
    this.panelTitle = root.querySelector("[data-mp-title]");
    this.panelArtist = root.querySelector("[data-mp-artist]");
    this.sourceBadge = root.querySelector("[data-mp-source]");
    this.curTimeEl = root.querySelector("[data-mp-cur]");
    this.durTimeEl = root.querySelector("[data-mp-dur]");
    this.progressBar = root.querySelector("[data-mp-progress]");
    this.progressTrack = root.querySelector("[data-mp-seek]");
    this.lrcBox = root.querySelector("[data-mp-lrc]");
    this.listBox = root.querySelector("[data-mp-list]");
    this.countBadge = root.querySelector("[data-mp-count]");
    this.modeBtn = root.querySelector("[data-mp-mode]");
    this.volInput = root.querySelector("[data-mp-vol]");
    this.muteBtn = root.querySelector("[data-mp-mute]");
    this.playBtns = Array.from(root.querySelectorAll("[data-mp-play]"));

    if (this.volInput) this.volInput.value = String(Math.round(this.audio.volume * 100));

    this.bindControls();
    this.bindAudio();
    this.bindNavbarTrigger();
    this.renderTrackInfo();
    this.renderPlaylist();
    this.syncModeLabel();

    if (musicConfig.mode === "meting") {
      void this.loadRemotePlaylist(0);
    }
  }

  /** Re-bind the navbar trigger across Astro page transitions (Header is re-rendered per route). */
  public bindNavbarTrigger(): void {
    const navBtn = document.getElementById("nav-music-trigger");
    if (!navBtn) return;
    navBtn.classList.toggle("is-playing", !this.audio.paused);
    navBtn.classList.toggle("is-open", this.isOpen);
    const label = navBtn.querySelector("[data-nav-music-label]");
    if (label) {
      label.textContent = !this.audio.paused
        ? this.tracks[this.currentIndex]?.name.slice(0, 8) || "播放中"
        : this.loadedRemote
          ? `歌单 · ${this.tracks.length}`
          : "音乐";
    }
    if (navBtn.dataset.musicBound) return;
    navBtn.dataset.musicBound = "1";
    navBtn.addEventListener("click", () => {
      this.setPanelOpen(!this.isOpen);
    });
  }

  private async loadRemotePlaylist(startApiIdx: number): Promise<boolean> {
    if (this.loadingRemote || musicConfig.mode !== "meting") return false;
    this.loadingRemote = true;

    for (let idx = startApiIdx; idx < this.apis.length; idx++) {
      try {
        const res = await fetchWithTimeout(buildMetingUrl(this.apis[idx]), 6500);
        if (!res.ok) continue;
        const text = await res.text();
        const json = parseMetingJson(text);
        if (!json.length) continue;

        const parsed: MusicTrack[] = json
          .filter((item) => Boolean(item.url))
          .map((item) => ({
            name: item.title || item.name || "未知歌曲",
            artist: item.author || item.artist || "未知歌手",
            url: (item.url || "").replace(/^http:\/\//i, "https://"),
            cover: (item.pic || item.cover || musicConfig.local.playlist[0]?.cover || "/favicon.svg")
              .replace(/^http:\/\//i, "https://"),
            lrc: (item.lrc || "").replace(/^http:\/\//i, "https://"),
          }));

        if (parsed.length > 0) {
          const wasPlaying = !this.audio.paused;
          this.apiIndex = idx;
          this.tracks = parsed;
          this.loadedRemote = true;
          this.usingLocal = false;
          this.consecutiveErrors = 0;

          if (!wasPlaying) {
            this.currentIndex = Math.min(this.currentIndex, parsed.length - 1);
            this.renderTrackInfo();
          }
          if (this.sourceBadge) {
            this.sourceBadge.textContent = `网易云 · ${parsed.length} 首`;
          }
          this.renderPlaylist();
          this.bindNavbarTrigger();
          this.loadingRemote = false;
          return true;
        }
      } catch {
        // Try next Meting fallback endpoint
      }
    }

    this.loadingRemote = false;
    if (!this.loadedRemote && this.sourceBadge) {
      this.sourceBadge.textContent = "本地音源";
    }
    return false;
  }

  private bindControls(): void {
    this.playBtns.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.togglePlay();
      });
    });

    this.root.querySelectorAll("[data-mp-expand]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.setPanelOpen(!this.isOpen);
      });
    });

    this.root.querySelector("[data-mp-close]")?.addEventListener("click", () => {
      this.setPanelOpen(false);
    });

    this.backdropEl?.addEventListener("click", () => {
      this.setPanelOpen(false);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen) {
        this.setPanelOpen(false);
      }
    });

    this.root.querySelector("[data-mp-prev]")?.addEventListener("click", () => {
      this.step(-1, true);
    });

    this.root.querySelector("[data-mp-next]")?.addEventListener("click", () => {
      this.step(1, true);
    });

    this.modeBtn?.addEventListener("click", () => {
      const order: PlayMode[] = ["list", "one", "random"];
      this.playMode = order[(order.indexOf(this.playMode) + 1) % order.length];
      this.syncModeLabel();
    });

    this.root.querySelector("[data-mp-lrc-toggle]")?.addEventListener("click", (e) => {
      this.showLyrics = !this.showLyrics;
      (e.currentTarget as HTMLElement).setAttribute("aria-pressed", String(this.showLyrics));
      if (this.lrcBox) this.lrcBox.hidden = !this.showLyrics;
    });

    this.progressTrack?.addEventListener("click", (e) => {
      if (!this.audio.duration || !this.progressTrack) return;
      const rect = this.progressTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.audio.currentTime = ratio * this.audio.duration;
    });

    this.volInput?.addEventListener("input", () => {
      if (!this.volInput) return;
      const v = Number(this.volInput.value) / 100;
      this.audio.volume = Math.max(0, Math.min(1, v));
      this.audio.muted = v === 0;
      this.syncMuteUI();
    });

    this.muteBtn?.addEventListener("click", () => {
      this.audio.muted = !this.audio.muted;
      this.syncMuteUI();
    });
  }

  private bindAudio(): void {
    this.audio.addEventListener("playing", () => {
      this.consecutiveErrors = 0;
      this.root.classList.add("is-playing");
      this.syncPlayButtons(true);
      this.bindNavbarTrigger();
    });

    this.audio.addEventListener("pause", () => {
      this.root.classList.remove("is-playing");
      this.syncPlayButtons(false);
      this.bindNavbarTrigger();
    });

    this.audio.addEventListener("loadedmetadata", () => {
      if (this.durTimeEl) this.durTimeEl.textContent = formatTime(this.audio.duration);
    });

    this.audio.addEventListener("timeupdate", () => {
      const cur = this.audio.currentTime;
      const dur = this.audio.duration;
      if (this.curTimeEl) this.curTimeEl.textContent = formatTime(cur);
      if (this.progressBar && dur > 0) {
        this.progressBar.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
      }
      this.syncLyrics(cur);
    });

    this.audio.addEventListener("ended", () => {
      if (this.playMode === "one") {
        this.audio.currentTime = 0;
        void this.audio.play().catch(() => {});
      } else {
        this.step(1, true);
      }
    });

    this.audio.addEventListener("error", () => {
      void this.handlePlaybackError(this.loadToken);
    });
  }

  private async handlePlaybackError(token: number): Promise<void> {
    if (token !== this.loadToken || this.erroredToken === token) return;
    this.erroredToken = token;
    this.consecutiveErrors++;

    if (!this.usingLocal && this.consecutiveErrors <= 2 && this.tracks.length > 1) {
      if (this.capsuleSub) this.capsuleSub.textContent = "该曲目不可播，自动切换下一首…";
      this.step(1, true);
      return;
    }

    if (!this.usingLocal && this.apiIndex + 1 < this.apis.length) {
      if (this.sourceBadge) this.sourceBadge.textContent = "切换备用音源…";
      const ok = await this.loadRemotePlaylist(this.apiIndex + 1);
      if (ok) {
        this.loadAndPlay(0);
        return;
      }
    }

    if (!this.usingLocal && musicConfig.local.playlist.length > 0) {
      this.usingLocal = true;
      this.tracks = [...musicConfig.local.playlist];
      this.currentIndex = 0;
      this.consecutiveErrors = 0;
      if (this.sourceBadge) this.sourceBadge.textContent = "本地兜底";
      this.renderPlaylist();
      this.loadAndPlay(0);
    } else {
      this.root.classList.remove("is-playing");
      this.syncPlayButtons(false);
      this.bindNavbarTrigger();
      if (this.capsuleSub) this.capsuleSub.textContent = "音频加载失败，请重试";
    }
  }

  public setPanelOpen(open: boolean): void {
    this.isOpen = open;
    if (this.panelEl) this.panelEl.hidden = !open;
    if (this.backdropEl) this.backdropEl.hidden = !open;
    this.root.classList.toggle("is-expanded", open);
    this.bindNavbarTrigger();
    if (open && !this.loadedRemote) {
      void this.loadRemotePlaylist(0);
    }
  }

  private syncPlayButtons(playing: boolean): void {
    this.playBtns.forEach((btn) => {
      btn.setAttribute("aria-label", playing ? "暂停音乐" : "播放音乐");
      btn.dataset.playing = String(playing);
    });
  }

  private syncMuteUI(): void {
    if (this.muteBtn) {
      this.muteBtn.setAttribute("aria-pressed", String(this.audio.muted));
    }
  }

  private syncModeLabel(): void {
    if (!this.modeBtn) return;
    const labels: Record<PlayMode, string> = {
      list: "列表循环",
      one: "单曲循环",
      random: "随机播放",
    };
    this.modeBtn.textContent = labels[this.playMode];
  }

  private togglePlay(): void {
    if (!this.audio.src) {
      this.loadAndPlay(this.currentIndex);
      return;
    }
    if (this.audio.paused) {
      this.audio.play().catch(() => {
        this.loadAndPlay(this.currentIndex);
      });
    } else {
      this.audio.pause();
    }
  }

  private step(delta: number, autoplay: boolean): void {
    if (!this.tracks.length) return;
    if (this.playMode === "random" && this.tracks.length > 1) {
      let next = this.currentIndex;
      while (next === this.currentIndex) {
        next = Math.floor(Math.random() * this.tracks.length);
      }
      this.currentIndex = next;
    } else {
      this.currentIndex = (this.currentIndex + delta + this.tracks.length) % this.tracks.length;
    }
    if (autoplay) {
      this.loadAndPlay(this.currentIndex);
    } else {
      this.renderTrackInfo();
      this.highlightActiveItem();
    }
  }

  private loadAndPlay(index: number): void {
    const track = this.tracks[index];
    if (!track) return;
    const token = ++this.loadToken;
    this.currentIndex = index;
    this.renderTrackInfo();
    this.highlightActiveItem();

    if (this.progressBar) this.progressBar.style.width = "0%";
    if (this.curTimeEl) this.curTimeEl.textContent = "0:00";
    if (this.durTimeEl) this.durTimeEl.textContent = "0:00";
    if (this.capsuleSub) this.capsuleSub.textContent = "正在缓冲音源…";

    this.audio.src = track.url;
    this.audio.load();
    void this.loadLyrics(track);

    const playPromise = this.audio.play();
    if (playPromise) {
      playPromise.catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          if (this.capsuleSub) this.capsuleSub.textContent = "请再次点击播放";
          return;
        }
        void this.handlePlaybackError(token);
      });
    }
  }

  private renderTrackInfo(): void {
    const track = this.tracks[this.currentIndex];
    if (!track) return;
    if (this.capsuleTitle) this.capsuleTitle.textContent = track.name;
    if (this.capsuleSub) this.capsuleSub.textContent = track.artist;
    if (this.panelTitle) this.panelTitle.textContent = track.name;
    if (this.panelArtist) this.panelArtist.textContent = track.artist;

    const coverSrc = track.cover || "/favicon.svg";
    if (this.capsuleCover && this.capsuleCover.src !== coverSrc) {
      this.capsuleCover.src = coverSrc;
    }
    if (this.panelCover && this.panelCover.src !== coverSrc) {
      this.panelCover.src = coverSrc;
    }
  }

  private renderPlaylist(): void {
    if (this.countBadge) {
      this.countBadge.textContent = `${this.tracks.length} 首`;
    }
    if (!this.listBox) return;
    this.listBox.innerHTML = "";
    this.tracks.forEach((t, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `mp-track-item${idx === this.currentIndex ? " is-active" : ""}`;
      btn.dataset.trackIdx = String(idx);
      btn.innerHTML = `
        <span class="mp-track-no">${String(idx + 1).padStart(2, "0")}</span>
        <img class="mp-track-thumb" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer" />
        <span class="mp-track-meta">
          <strong></strong>
          <small></small>
        </span>
        <span class="mp-track-playing" aria-hidden="true"><i></i><i></i><i></i></span>
      `;
      const img = btn.querySelector("img");
      const strong = btn.querySelector("strong");
      const small = btn.querySelector("small");
      if (img) img.src = t.cover || "/favicon.svg";
      if (strong) strong.textContent = t.name;
      if (small) small.textContent = t.artist;
      btn.addEventListener("click", () => {
        this.consecutiveErrors = 0;
        this.loadAndPlay(idx);
      });
      this.listBox?.appendChild(btn);
    });
  }

  private highlightActiveItem(): void {
    if (!this.listBox) return;
    this.listBox.querySelectorAll<HTMLElement>(".mp-track-item").forEach((el) => {
      const active = Number(el.dataset.trackIdx) === this.currentIndex;
      el.classList.toggle("is-active", active);
      if (active && this.isOpen) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  }

  private async loadLyrics(track: MusicTrack): Promise<void> {
    this.lyrics = [];
    this.activeLyricIdx = -1;
    if (!this.lrcBox) return;
    this.lrcBox.innerHTML = `<div class="mp-lrc-empty">正在加载歌词…</div>`;

    if (!track.lrc) {
      this.lrcBox.innerHTML = `<div class="mp-lrc-empty">纯音乐 / 暂无歌词</div>`;
      return;
    }

    const cached = this.lrcCache.get(track.lrc);
    if (cached) {
      this.applyLyrics(cached);
      return;
    }

    try {
      let rawText = track.lrc;
      if (/^https?:\/\//i.test(track.lrc) || track.lrc.startsWith("/")) {
        const res = await fetchWithTimeout(track.lrc, 5000);
        if (!res.ok) throw new Error("lrc fetch failed");
        rawText = await res.text();
      }
      const parsed = parseLrc(rawText);
      this.lrcCache.set(track.lrc, parsed);
      if (this.tracks[this.currentIndex]?.url === track.url) {
        this.applyLyrics(parsed);
      }
    } catch {
      if (this.lrcBox) {
        this.lrcBox.innerHTML = `<div class="mp-lrc-empty">暂无歌词</div>`;
      }
    }
  }

  private applyLyrics(lines: LyricLine[]): void {
    this.lyrics = lines;
    this.activeLyricIdx = -1;
    if (!this.lrcBox) return;
    if (!lines.length) {
      this.lrcBox.innerHTML = `<div class="mp-lrc-empty">纯音乐 / 暂无歌词</div>`;
      return;
    }
    this.lrcBox.innerHTML = "";
    lines.forEach((line, idx) => {
      const p = document.createElement("p");
      p.className = "mp-lrc-line";
      p.dataset.lrcIdx = String(idx);
      p.textContent = line.text;
      this.lrcBox?.appendChild(p);
    });
  }

  private syncLyrics(currentTime: number): void {
    if (!this.lyrics.length) return;
    let idx = -1;
    for (let i = 0; i < this.lyrics.length; i++) {
      if (currentTime >= this.lyrics[i].time) idx = i;
      else break;
    }
    if (idx === this.activeLyricIdx || idx < 0) return;
    this.activeLyricIdx = idx;

    const currentLine = this.lyrics[idx];
    if (this.capsuleSub && !this.audio.paused) {
      this.capsuleSub.textContent = currentLine.text;
    }

    if (this.lrcBox && !this.lrcBox.hidden) {
      const nodes = this.lrcBox.querySelectorAll<HTMLElement>(".mp-lrc-line");
      nodes.forEach((n, i) => {
        const active = i === idx;
        n.classList.toggle("is-active", active);
        if (active) {
          n.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
  }
}

declare global {
  interface Window {
    __animasomniPlayer?: AnimasomniPlayer;
  }
}

export function initMusicPlayer(): void {
  const root = document.getElementById("music-dock");
  if (!root) return;
  if (window.__animasomniPlayer) {
    window.__animasomniPlayer.bindNavbarTrigger();
    return;
  }
  window.__animasomniPlayer = new AnimasomniPlayer(root);
}
