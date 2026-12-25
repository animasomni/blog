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

interface MusicPlayerHandle {
  bindNavbarTrigger: () => void;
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

function isSafeMediaUrl(url: string): boolean {
  return /^(https?:\/\/|\/(?!\/))/i.test(url);
}

function createMusicPlayer(root: HTMLElement): MusicPlayerHandle {
  const audio = new Audio();
  audio.preload = "none";
  audio.volume = musicConfig.volume;

  let tracks: MusicTrack[] = [...musicConfig.local.playlist];
  let currentIndex = 0;
  let playMode: PlayMode = musicConfig.playMode;
  let showLyrics = musicConfig.showLyrics;
  let isOpen = false;
  let openerEl: HTMLElement | null = null;
  let activeUrl = "";

  const apis: string[] = [musicConfig.meting.api, ...musicConfig.meting.fallbackApis];
  let apiIndex = 0;
  let loadedRemote = false;
  let loadingRemote = false;
  let consecutiveErrors = 0;
  let usingLocal = true;
  let loadToken = 0;
  let erroredToken = -1;

  let lyrics: LyricLine[] = [];
  let activeLyricIdx = -1;
  const lrcCache = new Map<string, LyricLine[]>();

  const q = <T extends HTMLElement = HTMLElement>(s: string): T | null => root.querySelector<T>(s);
  const backdropEl = q("[data-mp-backdrop]");
  const capsuleCover = q<HTMLImageElement>("[data-mp-capsule-cover]");
  const capsuleTitle = q("[data-mp-capsule-title]");
  const capsuleSub = q("[data-mp-capsule-sub]");
  const panelEl = q("[data-mp-panel]");
  const panelCover = q<HTMLImageElement>("[data-mp-cover]");
  const panelTitle = q("[data-mp-title]");
  const panelArtist = q("[data-mp-artist]");
  const sourceBadge = q("[data-mp-source]");
  const curTimeEl = q("[data-mp-cur]");
  const durTimeEl = q("[data-mp-dur]");
  const progressBar = q("[data-mp-progress]");
  const progressTrack = q("[data-mp-seek]");
  const lrcBox = q("[data-mp-lrc]");
  const listBox = q("[data-mp-list]");
  const countBadge = q("[data-mp-count]");
  const modeBtn = q<HTMLButtonElement>("[data-mp-mode]");
  const volInput = q<HTMLInputElement>("[data-mp-vol]");
  const muteBtn = q<HTMLButtonElement>("[data-mp-mute]");
  const playBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-mp-play]"));

  if (volInput) volInput.value = String(Math.round(audio.volume * 100));

  const syncSeekAria = (): void => {
    if (!progressTrack) return;
    const cur = audio.currentTime || 0;
    const dur = audio.duration || 0;
    const pct = dur > 0 ? Math.round((cur / dur) * 100) : 0;
    progressTrack.setAttribute("aria-valuenow", String(pct));
    progressTrack.setAttribute("aria-valuetext", `${formatTime(cur)} / ${formatTime(dur)}`);
  };

  const syncPlayButtons = (playing: boolean): void => {
    playBtns.forEach((btn) => {
      btn.setAttribute("aria-label", playing ? "暂停音乐" : "播放音乐");
      btn.dataset.playing = String(playing);
    });
  };

  const syncMuteUI = (): void => {
    muteBtn?.setAttribute("aria-pressed", String(audio.muted));
  };

  const syncModeLabel = (): void => {
    if (!modeBtn) return;
    const labels: Record<PlayMode, string> = {
      list: "列表循环",
      one: "单曲循环",
      random: "随机播放",
    };
    modeBtn.textContent = labels[playMode];
  };

  /** Re-bind the navbar trigger across Astro page transitions (Header is re-rendered per route). */
  const bindNavbarTrigger = (): void => {
    const navBtn = document.getElementById("nav-music-trigger");
    if (!navBtn) return;
    navBtn.classList.toggle("is-playing", !audio.paused);
    navBtn.classList.toggle("is-open", isOpen);
    navBtn.setAttribute("aria-expanded", String(isOpen));
    const label = navBtn.querySelector("[data-nav-music-label]");
    if (label) {
      const playingName = panelTitle?.textContent || tracks[currentIndex]?.name || "播放中";
      label.textContent = !audio.paused
        ? playingName.slice(0, 8)
        : loadedRemote
          ? `歌单 · ${tracks.length}`
          : "音乐";
    }
    if (navBtn.dataset.musicBound) return;
    navBtn.dataset.musicBound = "1";
    navBtn.addEventListener("click", () => setPanelOpen(!isOpen));
  };

  const renderTrackInfo = (): void => {
    const track = tracks[currentIndex];
    if (!track) return;
    if (capsuleTitle) capsuleTitle.textContent = track.name;
    if (capsuleSub) capsuleSub.textContent = track.artist;
    if (panelTitle) panelTitle.textContent = track.name;
    if (panelArtist) panelArtist.textContent = track.artist;

    const coverSrc = track.cover || "/favicon.svg";
    if (capsuleCover && capsuleCover.src !== coverSrc) capsuleCover.src = coverSrc;
    if (panelCover && panelCover.src !== coverSrc) panelCover.src = coverSrc;
  };

  const highlightActiveItem = (): void => {
    if (!listBox) return;
    listBox.querySelectorAll<HTMLElement>(".mp-track-item").forEach((el) => {
      const active = Number(el.dataset.trackIdx) === currentIndex;
      el.classList.toggle("is-active", active);
      if (active) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
      if (active && isOpen) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const targetTop = Math.max(0, el.offsetTop - listBox.clientHeight / 2 + el.clientHeight / 2);
        listBox.scrollTo({ top: targetTop, behavior: reduced ? "auto" : "smooth" });
      }
    });
  };

  const renderPlaylist = (): void => {
    if (countBadge) countBadge.textContent = `${tracks.length} 首`;
    if (!listBox) return;
    listBox.innerHTML = "";
    tracks.forEach((t, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isCur = idx === currentIndex;
      btn.className = `mp-track-item${isCur ? " is-active" : ""}`;
      if (isCur) btn.setAttribute("aria-current", "true");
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
        consecutiveErrors = 0;
        loadAndPlay(idx);
      });
      listBox.appendChild(btn);
    });
  };

  const applyLyrics = (lines: LyricLine[]): void => {
    lyrics = lines;
    activeLyricIdx = -1;
    if (!lrcBox) return;
    if (!lines.length) {
      lrcBox.innerHTML = `<div class="mp-lrc-empty">纯音乐 / 暂无歌词</div>`;
      return;
    }
    lrcBox.innerHTML = "";
    lines.forEach((line, idx) => {
      const p = document.createElement("p");
      p.className = "mp-lrc-line";
      p.dataset.lrcIdx = String(idx);
      p.textContent = line.text;
      lrcBox.appendChild(p);
    });
  };

  const loadLyrics = async (track: MusicTrack): Promise<void> => {
    lyrics = [];
    activeLyricIdx = -1;
    if (!lrcBox) return;
    lrcBox.innerHTML = `<div class="mp-lrc-empty">正在加载歌词…</div>`;

    if (!track.lrc) {
      lrcBox.innerHTML = `<div class="mp-lrc-empty">纯音乐 / 暂无歌词</div>`;
      return;
    }

    const cached = lrcCache.get(track.lrc);
    if (cached) {
      applyLyrics(cached);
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
      lrcCache.set(track.lrc, parsed);
      if (tracks[currentIndex]?.url === track.url) applyLyrics(parsed);
    } catch {
      lrcBox.innerHTML = `<div class="mp-lrc-empty">暂无歌词</div>`;
    }
  };

  const syncLyrics = (currentTime: number): void => {
    if (!lyrics.length) return;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTime >= lyrics[i].time) idx = i;
      else break;
    }
    if (idx === activeLyricIdx || idx < 0) return;
    activeLyricIdx = idx;

    const currentLine = lyrics[idx];
    if (capsuleSub && !audio.paused) capsuleSub.textContent = currentLine.text;

    if (lrcBox && !lrcBox.hidden) {
      const nodes = lrcBox.querySelectorAll<HTMLElement>(".mp-lrc-line");
      nodes.forEach((n, i) => {
        const active = i === idx;
        n.classList.toggle("is-active", active);
        if (active && isOpen) {
          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const targetTop = Math.max(0, n.offsetTop - lrcBox.clientHeight / 2 + n.clientHeight / 2);
          lrcBox.scrollTo({ top: targetTop, behavior: reduced ? "auto" : "smooth" });
        }
      });
    }
  };

  const loadRemotePlaylist = async (startApiIdx: number): Promise<boolean> => {
    if (loadingRemote || musicConfig.mode !== "meting") return false;
    loadingRemote = true;

    for (let idx = startApiIdx; idx < apis.length; idx++) {
      try {
        const res = await fetchWithTimeout(buildMetingUrl(apis[idx]), 6500);
        if (!res.ok) continue;
        const text = await res.text();
        const json = parseMetingJson(text);
        if (!json.length) continue;

        const parsed: MusicTrack[] = json
          .map((item) => {
            const url = (item.url || "").trim().replace(/^http:\/\//i, "https://");
            const rawCover = (item.pic || item.cover || "").trim().replace(/^http:\/\//i, "https://");
            const rawLrc = (item.lrc || "").trim().replace(/^http:\/\//i, "https://");
            return {
              name: item.title || item.name || "未知歌曲",
              artist: item.author || item.artist || "未知歌手",
              url,
              cover: isSafeMediaUrl(rawCover)
                ? rawCover
                : musicConfig.local.playlist[0]?.cover || "/favicon.svg",
              lrc: isSafeMediaUrl(rawLrc) ? rawLrc : "",
            };
          })
          .filter((t) => isSafeMediaUrl(t.url));

        if (parsed.length > 0) {
          const wasPlaying = !audio.paused;
          apiIndex = idx;
          tracks = parsed;
          loadedRemote = true;
          usingLocal = false;
          consecutiveErrors = 0;

          if (!wasPlaying) {
            currentIndex = Math.min(currentIndex, parsed.length - 1);
            activeUrl = parsed[currentIndex]?.url || "";
            renderTrackInfo();
          } else {
            currentIndex = parsed.findIndex((t) => t.url === activeUrl);
          }
          if (sourceBadge) sourceBadge.textContent = `网易云 · ${parsed.length} 首`;
          renderPlaylist();
          bindNavbarTrigger();
          loadingRemote = false;
          return true;
        }
      } catch {
        // Try next Meting fallback endpoint
      }
    }

    loadingRemote = false;
    if (!loadedRemote && sourceBadge) sourceBadge.textContent = "本地音源";
    return false;
  };

  const handlePlaybackError = async (token: number): Promise<void> => {
    if (token !== loadToken || erroredToken === token) return;
    erroredToken = token;
    consecutiveErrors++;

    if (!usingLocal && consecutiveErrors <= 2 && tracks.length > 1) {
      if (capsuleSub) capsuleSub.textContent = "该曲目不可播，自动切换下一首…";
      step(1, true);
      return;
    }

    if (!usingLocal && apiIndex + 1 < apis.length) {
      if (sourceBadge) sourceBadge.textContent = "切换备用音源…";
      const ok = await loadRemotePlaylist(apiIndex + 1);
      if (ok) {
        loadAndPlay(0);
        return;
      }
    }

    if (!usingLocal && musicConfig.local.playlist.length > 0) {
      usingLocal = true;
      tracks = [...musicConfig.local.playlist];
      currentIndex = 0;
      consecutiveErrors = 0;
      if (sourceBadge) sourceBadge.textContent = "本地兜底";
      renderPlaylist();
      loadAndPlay(0);
    } else {
      root.classList.remove("is-playing");
      syncPlayButtons(false);
      bindNavbarTrigger();
      if (capsuleSub) capsuleSub.textContent = "音频加载失败，请重试";
    }
  };

  const loadAndPlay = (index: number): void => {
    const track = tracks[index];
    if (!track) return;
    const token = ++loadToken;
    currentIndex = index;
    activeUrl = track.url;
    renderTrackInfo();
    highlightActiveItem();

    if (progressBar) progressBar.style.width = "0%";
    if (curTimeEl) curTimeEl.textContent = "0:00";
    if (durTimeEl) durTimeEl.textContent = "0:00";
    if (capsuleSub) capsuleSub.textContent = "正在缓冲音源…";

    audio.src = track.url;
    audio.load();
    void loadLyrics(track);

    const playPromise = audio.play();
    if (playPromise) {
      playPromise.catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          if (capsuleSub) capsuleSub.textContent = "请再次点击播放";
          return;
        }
        void handlePlaybackError(token);
      });
    }
  };

  const step = (delta: number, autoplay: boolean): void => {
    if (!tracks.length) return;
    const base = currentIndex < 0 ? 0 : currentIndex;
    if (playMode === "random" && tracks.length > 1) {
      let next = base;
      while (next === base) next = Math.floor(Math.random() * tracks.length);
      currentIndex = next;
    } else {
      currentIndex = (base + delta + tracks.length) % tracks.length;
    }
    if (autoplay) {
      loadAndPlay(currentIndex);
    } else {
      renderTrackInfo();
      highlightActiveItem();
    }
  };

  const togglePlay = (): void => {
    if (!audio.src) {
      loadAndPlay(Math.max(0, currentIndex));
      return;
    }
    if (audio.paused) {
      audio.play().catch(() => loadAndPlay(Math.max(0, currentIndex)));
    } else {
      audio.pause();
    }
  };

  const setPanelOpen = (open: boolean): void => {
    const focusInPanel = Boolean(
      panelEl && document.activeElement && panelEl.contains(document.activeElement)
    );
    if (open) {
      if (document.activeElement instanceof HTMLElement && !panelEl?.contains(document.activeElement)) {
        openerEl = document.activeElement;
      }
      document.documentElement.classList.remove("menu-open");
      const menuBtn = document.getElementById("menu-toggle");
      if (menuBtn) {
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.setAttribute("aria-label", "打开导航菜单");
      }
    }
    isOpen = open;
    if (panelEl) panelEl.hidden = !open;
    if (backdropEl) backdropEl.hidden = !open;
    root.classList.toggle("is-expanded", open);
    root.querySelectorAll<HTMLElement>("[data-mp-expand]").forEach((btn) => {
      btn.setAttribute("aria-expanded", String(open));
    });
    bindNavbarTrigger();
    if (open) {
      if (!loadedRemote) void loadRemotePlaylist(0);
      panelEl?.querySelector<HTMLElement>("[data-mp-close]")?.focus();
    } else {
      const prev = openerEl;
      openerEl = null;
      if (prev?.isConnected) {
        prev.focus();
      } else if (focusInPanel) {
        document.getElementById("nav-music-trigger")?.focus();
      }
    }
  };

  playBtns.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePlay();
    });
  });

  root.querySelectorAll("[data-mp-expand]").forEach((btn) => {
    btn.addEventListener("click", () => setPanelOpen(!isOpen));
  });

  q("[data-mp-close]")?.addEventListener("click", () => setPanelOpen(false));
  backdropEl?.addEventListener("click", () => setPanelOpen(false));

  document.addEventListener("keydown", (e) => {
    if (!isOpen || e.defaultPrevented) return;
    const topDialog = document.querySelector('[role="dialog"]:not([hidden]):not([data-mp-panel])');
    if (topDialog) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setPanelOpen(false);
      return;
    }
    if (e.key === "Tab" && panelEl) {
      const focusables = Array.from(
        panelEl.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      if (focusables.length) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panelEl.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panelEl.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    }
  });

  q("[data-mp-prev]")?.addEventListener("click", () => step(-1, true));
  q("[data-mp-next]")?.addEventListener("click", () => step(1, true));

  modeBtn?.addEventListener("click", () => {
    const order: PlayMode[] = ["list", "one", "random"];
    playMode = order[(order.indexOf(playMode) + 1) % order.length];
    syncModeLabel();
  });

  q("[data-mp-lrc-toggle]")?.addEventListener("click", (e) => {
    showLyrics = !showLyrics;
    (e.currentTarget as HTMLElement).setAttribute("aria-pressed", String(showLyrics));
    if (lrcBox) lrcBox.hidden = !showLyrics;
  });

  progressTrack?.addEventListener("click", (e) => {
    if (!audio.duration || !progressTrack) return;
    const rect = progressTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
  });

  progressTrack?.addEventListener("keydown", (e) => {
    const dur = audio.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    let next = audio.currentTime;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = Math.min(dur, next + 5);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = Math.max(0, next - 5);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = dur;
    else return;
    e.preventDefault();
    audio.currentTime = next;
  });

  volInput?.addEventListener("input", () => {
    if (!volInput) return;
    const v = Number(volInput.value) / 100;
    audio.volume = Math.max(0, Math.min(1, v));
    audio.muted = v === 0;
    syncMuteUI();
  });

  muteBtn?.addEventListener("click", () => {
    audio.muted = !audio.muted;
    syncMuteUI();
  });

  audio.addEventListener("playing", () => {
    consecutiveErrors = 0;
    root.classList.add("is-playing");
    syncPlayButtons(true);
    bindNavbarTrigger();
  });

  audio.addEventListener("pause", () => {
    root.classList.remove("is-playing");
    syncPlayButtons(false);
    bindNavbarTrigger();
  });

  audio.addEventListener("loadedmetadata", () => {
    if (durTimeEl) durTimeEl.textContent = formatTime(audio.duration);
    syncSeekAria();
  });

  audio.addEventListener("timeupdate", () => {
    const cur = audio.currentTime;
    const dur = audio.duration;
    if (curTimeEl) curTimeEl.textContent = formatTime(cur);
    if (progressBar && dur > 0) progressBar.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
    syncSeekAria();
    syncLyrics(cur);
  });

  audio.addEventListener("ended", () => {
    if (playMode === "one") {
      audio.currentTime = 0;
      void audio.play().catch(() => {});
    } else {
      step(1, true);
    }
  });

  audio.addEventListener("error", () => {
    void handlePlaybackError(loadToken);
  });

  bindNavbarTrigger();
  renderTrackInfo();
  renderPlaylist();
  syncModeLabel();
  syncMuteUI();

  if (musicConfig.mode === "meting") {
    void loadRemotePlaylist(0);
  }

  return { bindNavbarTrigger };
}

declare global {
  interface Window {
    __animasomniPlayer?: MusicPlayerHandle;
  }
}

export function initMusicPlayer(): void {
  const root = document.getElementById("music-dock");
  if (!root) return;
  if (window.__animasomniPlayer) {
    window.__animasomniPlayer.bindNavbarTrigger();
    return;
  }
  window.__animasomniPlayer = createMusicPlayer(root);
}
