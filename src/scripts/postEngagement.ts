interface PostStats {
  views?: number;
  likes?: number;
  liked?: boolean;
}

const LOCAL_KEY = "animasomni-post-likes-v1";
const viewed = new Set<string>();

function readLocal(): Record<string, 1> {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, 1>)
      : {};
  } catch {
    return {};
  }
}

function writeLocal(map: Record<string, 1>): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function initPostEngagement(): void {
  const root = document.querySelector<HTMLElement>("[data-post-engagement]");
  if (!root || root.dataset.peBound) return;
  root.dataset.peBound = "1";

  const slug = (root.dataset.slug || "").trim();
  if (!slug) return;

  const q = <T extends HTMLElement = HTMLElement>(s: string): T | null => root.querySelector<T>(s);
  const viewsWrap = q("[data-pe-views-wrap]");
  const viewsEl = q("[data-pe-views]");
  const likeBtn = q<HTMLButtonElement>("[data-pe-like]");
  const likeLabel = q("[data-pe-like-label]");
  const likesEl = q("[data-pe-likes]");
  const shareBtn = q<HTMLButtonElement>("[data-pe-share]");
  const shareLabel = q("[data-pe-share-label]");

  const apiUrl = (root.dataset.apiUrl || "").trim();
  const apiBase = apiUrl ? apiUrl.replace(/\/guestbook\/?$/, "") : "";
  const enc = encodeURIComponent(slug);

  let views: number | null = null;
  let likes = 0;
  let liked = false;
  let liking = false;
  let initialized = !apiBase;
  let timer = 0;

  const render = (pop = false): void => {
    if (viewsEl && views !== null) viewsEl.textContent = views.toLocaleString("zh-CN");
    if (likesEl) likesEl.textContent = likes.toLocaleString("zh-CN");
    if (likeLabel) likeLabel.textContent = liked ? "已赞" : "点赞";
    if (likeBtn) {
      likeBtn.setAttribute("aria-pressed", String(liked));
      if (pop && liked) {
        likeBtn.classList.remove("is-popping");
        void likeBtn.offsetWidth;
        likeBtn.classList.add("is-popping");
      }
    }
  };

  const apply = (d: PostStats): void => {
    if (typeof d.views === "number" && Number.isFinite(d.views)) views = Math.max(0, d.views);
    if (typeof d.likes === "number" && Number.isFinite(d.likes)) likes = Math.max(0, d.likes);
    if (typeof d.liked === "boolean") liked = d.liked;
    render();
  };

  if (apiBase) {
    if (viewsWrap) viewsWrap.hidden = false;
    if (likeBtn) likeBtn.disabled = true;
    const seen = viewed.has(slug);
    if (!seen) viewed.add(slug);

    void fetch(`${apiBase}/posts/${enc}/${seen ? "stats" : "view"}`, {
      method: seen ? "GET" : "POST",
      headers: { Accept: "application/json" },
    })
      .then((r) => (r.ok ? (r.json() as Promise<PostStats>) : Promise.reject()))
      .then((d) => {
        if (root.isConnected) apply(d);
      })
      .catch(() => {
        if (!seen) viewed.delete(slug);
        if (root.isConnected && viewsEl && views === null) viewsEl.textContent = "—";
      })
      .finally(() => {
        initialized = true;
        if (likeBtn && root.isConnected) likeBtn.disabled = false;
      });
  } else {
    if (viewsWrap) viewsWrap.hidden = true;
    liked = Boolean(readLocal()[slug]);
    likes = liked ? 1 : 0;
    render();
  }

  likeBtn?.addEventListener("click", () => {
    if (!apiBase) {
      const map = readLocal();
      liked = !liked;
      if (liked) map[slug] = 1;
      else delete map[slug];
      writeLocal(map);
      likes = liked ? 1 : 0;
      render(liked);
      return;
    }
    if (liking || !initialized) return;
    liking = true;

    const prevLiked = liked;
    const prevLikes = likes;
    liked = !prevLiked;
    likes = Math.max(0, prevLikes + (liked ? 1 : -1));
    render(liked);

    void fetch(`${apiBase}/posts/${enc}/like`, {
      method: "POST",
      headers: { Accept: "application/json" },
    })
      .then((r) => (r.ok ? (r.json() as Promise<PostStats>) : Promise.reject()))
      .then((d) => {
        if (root.isConnected) apply(d);
      })
      .catch(() => {
        liked = prevLiked;
        likes = prevLikes;
        if (root.isConnected) render();
      })
      .finally(() => {
        liking = false;
      });
  });

  shareBtn?.addEventListener("click", async () => {
    const url =
      document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href || window.location.href;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      ok = false;
    }
    if (!shareLabel || !shareBtn || !root.isConnected) return;
    shareLabel.textContent = ok ? "已复制链接" : "复制失败";
    shareBtn.classList.toggle("is-copied", ok);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!root.isConnected) return;
      shareLabel.textContent = "复制链接";
      shareBtn.classList.remove("is-copied");
    }, 2000);
  });
}
