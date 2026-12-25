/**
 * Article reading enhancements:
 * - Accessible image & inline SVG architecture diagram lightbox
 * - Heading deep-link anchor copy buttons (h2/h3)
 */

let globalsBound = false;
let lastTrigger: HTMLElement | null = null;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function getOverlay(): HTMLElement | null {
  return document.getElementById("article-lightbox");
}

function closeLightbox(restoreFocus = true): void {
  const overlay = getOverlay();
  if (!overlay || overlay.hidden) {
    lastTrigger = null;
    return;
  }
  overlay.classList.remove("is-open");
  overlay.hidden = true;
  overlay.querySelector(".lightbox-stage")?.replaceChildren();
  if (restoreFocus && lastTrigger?.isConnected) {
    lastTrigger.focus({ preventScroll: true });
  }
  lastTrigger = null;
}

function createOverlay(): HTMLElement {
  const overlay = el("div", "lightbox-backdrop");
  overlay.id = "article-lightbox";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "放大预览");
  overlay.hidden = true;

  const panel = el("div", "lightbox-panel");
  const bar = el("div", "lightbox-bar");
  const hint = el("span", "mono muted", "放大预览 · ESC 关闭");
  const closeBtn = el("button", "lightbox-close", "✕ 关闭");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "关闭预览");
  closeBtn.addEventListener("click", () => closeLightbox());

  const stage = el("div", "lightbox-stage");
  const caption = el("p", "lightbox-caption");
  caption.hidden = true;

  bar.append(hint, closeBtn);
  panel.append(bar, stage, caption);
  overlay.append(panel);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeLightbox();
  });
  document.body.append(overlay);
  return overlay;
}

function openLightbox(trigger: HTMLElement, content: Node, captionText: string): void {
  const overlay = getOverlay() ?? createOverlay();
  const stage = overlay.querySelector<HTMLElement>(".lightbox-stage");
  const caption = overlay.querySelector<HTMLElement>(".lightbox-caption");
  const closeBtn = overlay.querySelector<HTMLButtonElement>(".lightbox-close");
  if (!stage || !caption || !closeBtn) return;

  lastTrigger = trigger;
  stage.replaceChildren(content);

  const text = captionText.trim();
  caption.textContent = text;
  caption.hidden = !text;

  overlay.hidden = false;
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  closeBtn.focus();
}

function cloneSvgSafe(svg: SVGSVGElement): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute("width");
  clone.removeAttribute("height");
  clone.classList.add("lightbox-svg");

  const ids: string[] = [];
  clone.querySelectorAll("[id]").forEach((node) => {
    ids.push(node.id);
    node.id = `lb-${node.id}`;
  });
  if (ids.length) {
    clone.querySelectorAll("*").forEach((node) => {
      for (const attr of Array.from(node.attributes)) {
        if (!attr.value.includes("url(#")) continue;
        let next = attr.value;
        for (const id of ids) next = next.split(`#${id})`).join(`#lb-${id})`);
        node.setAttribute(attr.name, next);
      }
    });
  }
  return clone;
}

function bindActivate(target: HTMLElement, onOpen: () => void): void {
  target.addEventListener("click", onOpen);
  target.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  });
}

export function initArticleEnhance(): void {
  if (!globalsBound) {
    globalsBound = true;
    document.addEventListener("keydown", (e) => {
      const overlay = getOverlay();
      if (!overlay || overlay.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === "Tab") {
        e.preventDefault();
        overlay.querySelector<HTMLButtonElement>(".lightbox-close")?.focus();
      }
    });
    document.addEventListener("astro:before-swap", () => closeLightbox(false));
  }

  const body = document.querySelector(".article-body");
  if (!body) return;

  body.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
    if (img.dataset.lbBound || img.closest(".arch-diagram")) return;
    img.dataset.lbBound = "1";
    if (!img.hasAttribute("tabindex")) img.tabIndex = 0;
    img.setAttribute("role", "button");
    if (!img.getAttribute("aria-label")) {
      img.setAttribute("aria-label", img.alt ? `放大查看图片：${img.alt}` : "放大查看图片");
    }
    bindActivate(img, () => {
      const pic = el("img", "lightbox-img");
      pic.src = img.currentSrc || img.src;
      pic.alt = img.alt || "";
      const cap = img.alt || img.closest("figure")?.querySelector("figcaption")?.textContent || "";
      openLightbox(img, pic, cap);
    });
  });

  body.querySelectorAll<HTMLElement>("figure.arch-diagram").forEach((fig) => {
    if (fig.dataset.lbBound) return;
    const svg = fig.querySelector<SVGSVGElement>("svg");
    if (!svg) return;
    fig.dataset.lbBound = "1";

    const capEl = fig.querySelector("figcaption");
    let zoomBtn = fig.querySelector<HTMLButtonElement>(".arch-zoom-btn");
    const capText = capEl
      ? Array.from(capEl.childNodes)
          .filter((n) => n !== zoomBtn)
          .map((n) => n.textContent || "")
          .join("")
          .trim()
      : "";
    if (!zoomBtn) {
      zoomBtn = el("button", "arch-zoom-btn", "⤢ 点击放大");
      zoomBtn.type = "button";
      zoomBtn.setAttribute("aria-label", "放大查看架构图");
      (capEl ?? fig).append(zoomBtn);
    }

    const trigger = zoomBtn;
    const openDiagram = () => openLightbox(trigger, cloneSvgSafe(svg), capText);
    trigger.addEventListener("click", openDiagram);
    svg.addEventListener("click", openDiagram);
  });

  body.querySelectorAll<HTMLElement>("h2[id], h3[id]").forEach((heading) => {
    if (!heading.id || heading.querySelector(".heading-anchor")) return;
    const id = heading.id;
    const label = heading.textContent?.trim() || id;
    const btn = el("button", "heading-anchor", "#");
    btn.type = "button";
    btn.title = "复制章节链接";
    btn.setAttribute("aria-label", `复制「${label}」章节链接`);

    let timer = 0;
    btn.addEventListener("click", async () => {
      const url = `${window.location.origin}${window.location.pathname}#${id}`;
      window.history.replaceState(window.history.state, "", `#${id}`);
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
      btn.textContent = copied ? "✓" : "!";
      btn.classList.toggle("is-copied", copied);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        btn.textContent = "#";
        btn.classList.remove("is-copied");
      }, 1500);
    });

    heading.append(btn);
  });
}
