// shortcut: emit build-time SVG cards instead of headless-rendered PNGs so Docker builds avoid bundling a multi-MB CJK font binary.
import type { APIRoute } from "astro";
import { siteConfig } from "@config/site";
import {
  formatDateISO,
  getCategoryCounts,
  getPublishedPosts,
  type PostMeta,
} from "@utils/posts";

export const prerender = true;

type OgCardData =
  | {
      kind: "site";
      postCount: number;
      categoryCount: number;
    }
  | {
      kind: "lab";
    }
  | {
      kind: "post";
      post: PostMeta;
    };

type RouteProps = {
  card: OgCardData;
};

const CARD_W = 1200;
const CARD_H = 630;
const FONT_SANS =
  "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif";
const FONT_MONO =
  "'IBM Plex Mono', 'SFMono-Regular', ui-monospace, Menlo, Monaco, Consolas, monospace";
const SITE_HOST = new URL(siteConfig.siteUrl).host;

const CATEGORY_ACCENTS: Record<string, string> = {
  java: "#38f6ff",
  mysql: "#a78bfa",
  docker: "#f43f8e",
  ai: "#fbbf24",
};

const XML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const NO_LINE_START = new Set([
  "，",
  "。",
  "、",
  "：",
  "；",
  "！",
  "？",
  "）",
  "》",
  "】",
  "”",
  "’",
  ",",
  ".",
  ":",
  ";",
  "!",
  "?",
  ")",
]);

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP[ch] ?? ch);
}

function charWidthUnits(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp > 0xffff) return 1.05;
  if (/[\u2e80-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u3000-\u303f]/.test(ch)) {
    return 1.0;
  }
  if (ch === "W" || ch === "M") return 0.78;
  if (/[A-Z0-9]/.test(ch)) return 0.62;
  if (/[ilI1 .,;:'|!tfrj]/.test(ch)) return 0.36;
  return 0.54;
}

function measureUnits(text: string): number {
  let sum = 0;
  for (const ch of text) sum += charWidthUnits(ch);
  return sum;
}

function wrapText(text: string, maxUnits: number, maxLines: number): string[] {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (!normalized) return [];

  const tokens =
    normalized.match(/[A-Za-z0-9]+(?:[-_./+#][A-Za-z0-9]+)*|\s+|[\s\S]/gu) ?? [];
  const lines: string[] = [];
  let line = "";
  let lineUnits = 0;

  const pushToken = (tok: string) => {
    if (!line && tok.trim() === "") return;
    const tokUnits = measureUnits(tok);

    if (tokUnits > maxUnits && tok.length > 1) {
      for (const ch of tok) pushToken(ch);
      return;
    }

    if (
      line &&
      lineUnits + tokUnits > maxUnits &&
      !(NO_LINE_START.has(tok) && lineUnits + tokUnits <= maxUnits + 0.85)
    ) {
      lines.push(line.trimEnd());
      line = tok.trimStart();
      lineUnits = measureUnits(line);
      return;
    }

    line += tok;
    lineUnits += tokUnits;
  };

  for (const tok of tokens) pushToken(tok);
  if (line.trim()) lines.push(line.trimEnd());

  if (lines.length <= maxLines) return lines;

  const clipped = lines.slice(0, maxLines);
  let last = clipped[maxLines - 1] ?? "";
  while (last.length > 1 && measureUnits(last) + 1.0 > maxUnits) {
    last = Array.from(last).slice(0, -1).join("");
  }
  clipped[maxLines - 1] = `${last.trimEnd()}…`;
  return clipped;
}

/** Mathematically project a regular 3D icosahedron wireframe onto the right canvas. */
function renderIcosahedron(cx: number, cy: number, radius: number, seed: number): string {
  const phi = (1 + Math.sqrt(5)) / 2;
  const inv = 1 / Math.hypot(1, phi);
  const raw: ReadonlyArray<readonly [number, number, number]> = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];

  const ax = 0.42 + (seed % 7) * 0.04;
  const ay = 0.64 + (seed % 11) * 0.05;
  const [cxA, sxA, cyA, syA] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay)];
  const cam = 4.2;

  const pts = raw.map(([rx, ry, rz]) => {
    const [nx, ny, nz] = [rx * inv, ry * inv, rz * inv];
    const x1 = nx * cyA + nz * syA;
    const z1 = -nx * syA + nz * cyA;
    const y2 = ny * cxA - z1 * sxA;
    const z2 = ny * sxA + z1 * cxA;
    const scale = (radius * cam) / (cam - z2);
    return { x: cx + x1 * scale, y: cy + y2 * scale, z: z2 };
  });

  const edges: Array<{ a: (typeof pts)[number]; b: (typeof pts)[number]; z: number }> = [];
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      const d2 =
        (raw[i][0] - raw[j][0]) ** 2 +
        (raw[i][1] - raw[j][1]) ** 2 +
        (raw[i][2] - raw[j][2]) ** 2;
      if (d2 < 4.2) {
        edges.push({ a: pts[i], b: pts[j], z: (pts[i].z + pts[j].z) / 2 });
      }
    }
  }
  edges.sort((u, v) => u.z - v.z);

  const edgeSvg = edges
    .map(({ a, b, z }) => {
      const t = (z + 1) / 2;
      const stroke = t > 0.62 ? "#38f6ff" : t > 0.36 ? "#a78bfa" : "#6366f1";
      const opacity = (0.16 + t * 0.72).toFixed(2);
      const width = (0.95 + t * 0.95).toFixed(2);
      return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${width}" stroke-linecap="round"/>`;
    })
    .join("");

  const nodeSvg = [...pts]
    .sort((u, v) => u.z - v.z)
    .map((p) => {
      const t = (p.z + 1) / 2;
      const r = (1.8 + t * 1.9).toFixed(1);
      const fill = t > 0.62 ? "#f3f6fc" : t > 0.38 ? "#38f6ff" : "#a78bfa";
      const opacity = (0.28 + t * 0.68).toFixed(2);
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${fill}" fill-opacity="${opacity}"/>`;
    })
    .join("");

  return `<g aria-hidden="true">
    <ellipse cx="${cx}" cy="${cy}" rx="184" ry="54" transform="rotate(-22 ${cx} ${cy})" fill="none" stroke="url(#og-spectrum)" stroke-opacity="0.34" stroke-width="1.6"/>
    <circle cx="${cx}" cy="${cy}" r="144" fill="none" stroke="#a78bfa" stroke-opacity="0.12" stroke-width="1" stroke-dasharray="4 6"/>
    ${edgeSvg}
    ${nodeSvg}
  </g>`;
}

function hashSeed(input: string): number {
  let h = 17;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

function renderCardShell(bodySvg: string, emblemSeed: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}" fill="none">
  <defs>
    <pattern id="og-grid" width="56" height="56" patternUnits="userSpaceOnUse">
      <path d="M 56 0 L 0 0 0 56" fill="none" stroke="#a78bfa" stroke-opacity="0.065" stroke-width="1"/>
    </pattern>
    <radialGradient id="og-cyan" cx="78%" cy="44%" r="48%">
      <stop offset="0%" stop-color="#38f6ff" stop-opacity="0.22"/>
      <stop offset="65%" stop-color="#38f6ff" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#05060b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="og-violet" cx="18%" cy="22%" r="46%">
      <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.2"/>
      <stop offset="65%" stop-color="#a78bfa" stop-opacity="0.03"/>
      <stop offset="100%" stop-color="#05060b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="og-rose" cx="16%" cy="88%" r="42%">
      <stop offset="0%" stop-color="#f43f8e" stop-opacity="0.15"/>
      <stop offset="68%" stop-color="#f43f8e" stop-opacity="0.02"/>
      <stop offset="100%" stop-color="#05060b" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="og-spectrum" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38f6ff"/>
      <stop offset="52%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#f43f8e"/>
    </linearGradient>
    <linearGradient id="og-divider" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38f6ff" stop-opacity="0.45"/>
      <stop offset="45%" stop-color="#a78bfa" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#f43f8e" stop-opacity="0.08"/>
    </linearGradient>
  </defs>

  <rect width="${CARD_W}" height="${CARD_H}" fill="#05060b"/>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#og-grid)"/>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#og-cyan)"/>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#og-violet)"/>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#og-rose)"/>

  <rect x="28" y="28" width="1144" height="574" rx="20" fill="#080a14" fill-opacity="0.46" stroke="#a78bfa" stroke-opacity="0.22" stroke-width="1.2"/>
  <rect x="76" y="28" width="220" height="2.5" rx="1.25" fill="url(#og-spectrum)"/>

  <g fill="#f3f6fc" opacity="0.45">
    <circle cx="842" cy="96" r="1.5"/>
    <circle cx="1116" cy="134" r="1.8" fill="#38f6ff"/>
    <circle cx="818" cy="442" r="1.4" fill="#f43f8e"/>
    <circle cx="1098" cy="436" r="1.6" fill="#a78bfa"/>
    <circle cx="696" cy="92" r="1.3"/>
  </g>

  ${renderIcosahedron(976, 276, 122, emblemSeed)}
  ${bodySvg}
</svg>`;
}

function renderSiteCard(postCount: number, categoryCount: number): string {
  const bioLines = wrapText(siteConfig.author.bio, 31, 2);
  const bioTspans = bioLines
    .map(
      (line, idx) =>
        `<tspan x="76" dy="${idx === 0 ? 0 : 32}">${escapeXml(line)}</tspan>`
    )
    .join("");

  const pills = [
    { value: `${postCount}`, label: "篇文章", accent: "#38f6ff" },
    { value: `${categoryCount}`, label: "个专题", accent: "#a78bfa" },
    { value: "Java", label: "· 调度 · AI", accent: "#f43f8e" },
  ];

  let pillX = 76;
  const pillsSvg = pills
    .map((p) => {
      const text = `${p.value} ${p.label}`;
      const width = Math.ceil(measureUnits(text) * 16.5) + 42;
      const x = pillX;
      pillX += width + 14;
      return `<g>
        <rect x="${x}" y="418" width="${width}" height="40" rx="20" fill="#0d1020" fill-opacity="0.86" stroke="${p.accent}" stroke-opacity="0.38" stroke-width="1.2"/>
        <circle cx="${x + 18}" cy="438" r="3.5" fill="${p.accent}"/>
        <text x="${x + 30}" y="444" font-family="${FONT_SANS}" font-size="16" font-weight="600" fill="#f3f6fc">${escapeXml(p.value)} <tspan font-weight="400" fill="#939db8">${escapeXml(p.label)}</tspan></text>
      </g>`;
    })
    .join("");

  const body = `
    <g>
      <circle cx="84" cy="92" r="4" fill="#38f6ff"/>
      <text x="100" y="98" font-family="${FONT_MONO}" font-size="15" font-weight="500" letter-spacing="2" fill="#38f6ff">${escapeXml(SITE_HOST.toUpperCase())} · DIGITAL SPACE</text>
    </g>

    <text x="76" y="206" font-family="${FONT_SANS}" font-size="${measureUnits(siteConfig.brand) > 8.5 ? 58 : 76}" font-weight="700" letter-spacing="-1.2" fill="#f3f6fc">${escapeXml(siteConfig.brand)}</text>
    <text x="76" y="268" font-family="${FONT_SANS}" font-size="30" font-weight="600" fill="url(#og-spectrum)">${escapeXml(siteConfig.subtitle)}</text>
    <text x="76" y="324" font-family="${FONT_SANS}" font-size="21" fill="#939db8">${bioTspans}</text>

    ${pillsSvg}

    <line x1="76" y1="504" x2="1124" y2="504" stroke="url(#og-divider)" stroke-width="1.2"/>
    <text x="76" y="552" font-family="${FONT_SANS}" font-size="18" font-weight="500" fill="#cbd5e1">${escapeXml(siteConfig.author.name)} <tspan fill="#64748b">·</tspan> <tspan fill="#939db8">${escapeXml(siteConfig.author.role)}</tspan></text>
    <text x="1124" y="552" text-anchor="end" font-family="${FONT_MONO}" font-size="18" font-weight="500" fill="#38f6ff">${escapeXml(SITE_HOST)}</text>
  `;

  return renderCardShell(body, 0);
}

function renderLabCard(): string {
  const pills = [
    { value: "01", label: "回溯 & 排班", accent: "#38f6ff" },
    { value: "02", label: "MySQL 内核", accent: "#a78bfa" },
    { value: "03", label: "超新星核 3D", accent: "#f43f8e" },
  ];

  let pillX = 76;
  const pillsSvg = pills
    .map((p) => {
      const text = `${p.value} ${p.label}`;
      const width = Math.ceil(measureUnits(text) * 16.5) + 42;
      const x = pillX;
      pillX += width + 14;
      return `<g>
        <rect x="${x}" y="418" width="${width}" height="40" rx="20" fill="#0d1020" fill-opacity="0.86" stroke="${p.accent}" stroke-opacity="0.38" stroke-width="1.2"/>
        <circle cx="${x + 18}" cy="438" r="3.5" fill="${p.accent}"/>
        <text x="${x + 30}" y="444" font-family="${FONT_SANS}" font-size="16" font-weight="600" fill="#f3f6fc">${escapeXml(p.value)} <tspan font-weight="400" fill="#939db8">${escapeXml(p.label)}</tspan></text>
      </g>`;
    })
    .join("");

  const body = `
    <g>
      <circle cx="84" cy="92" r="4" fill="#38f6ff"/>
      <text x="100" y="98" font-family="${FONT_MONO}" font-size="15" font-weight="500" letter-spacing="2" fill="#38f6ff">${escapeXml(SITE_HOST.toUpperCase())} · INTERACTIVE LAB</text>
    </g>

    <text x="76" y="210" font-family="${FONT_SANS}" font-size="66" font-weight="700" letter-spacing="-0.5" fill="#f3f6fc">硬核交互实验室</text>
    <text x="76" y="274" font-family="${FONT_SANS}" font-size="25" font-weight="600" fill="url(#og-spectrum)">回溯剪枝 · 约束求解 · MySQL 内核 · 3D 粒子律动</text>
    <text x="76" y="330" font-family="${FONT_SANS}" font-size="20" fill="#939db8">在浏览器内直接调试算法搜索树、存储引擎页分裂与 3D 粒子场</text>

    ${pillsSvg}

    <line x1="76" y1="504" x2="1124" y2="504" stroke="url(#og-divider)" stroke-width="1.2"/>
    <g>
      <circle cx="92" cy="546" r="16" fill="#0d1020" stroke="url(#og-spectrum)" stroke-width="1.5"/>
      <text x="92" y="552" text-anchor="middle" font-family="${FONT_MONO}" font-size="15" font-weight="600" fill="#f3f6fc">${escapeXml(siteConfig.author.monogram)}</text>
      <text x="120" y="552" font-family="${FONT_SANS}" font-size="18" font-weight="600" fill="#f3f6fc">${escapeXml(siteConfig.author.name)} <tspan font-weight="400" fill="#64748b">·</tspan> <tspan font-weight="400" fill="#939db8">${escapeXml(siteConfig.subtitle)}</tspan></text>
    </g>
    <text x="1124" y="552" text-anchor="end" font-family="${FONT_MONO}" font-size="18" font-weight="500" fill="#38f6ff">${escapeXml(SITE_HOST)}/lab/</text>
  `;

  return renderCardShell(body, hashSeed("animasomni-lab"));
}

function renderPostCard(post: PostMeta): string {
  const { title, published, category, tags, author } = post.entry.data;
  const safeCategory = category || "notes";
  const catText = safeCategory.toUpperCase();
  const accent = CATEGORY_ACCENTS[safeCategory.toLowerCase()] ?? "#38f6ff";
  const authorName = author || siteConfig.author.name;

  const titleUnits = measureUnits(title);
  const titleFont = titleUnits <= 26 ? 48 : titleUnits <= 34 ? 42 : 36;
  const lineHeight = titleFont === 48 ? 64 : titleFont === 42 ? 58 : 50;
  const maxUnits = titleFont === 48 ? 13.5 : titleFont === 42 ? 15.5 : 18.0;
  const titleLines = wrapText(title, maxUnits, 3);
  const titleStartY =
    titleLines.length <= 1 ? 236 : titleLines.length === 2 ? 204 : 176;
  const titleBottomY =
    titleStartY + Math.max(0, titleLines.length - 1) * lineHeight;
  const barY = Math.min(346, titleBottomY + 42);
  const tagY = barY + 34;

  const titleTspans = titleLines
    .map(
      (line, idx) =>
        `<tspan x="76" dy="${idx === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join("");

  const catPillW = Math.ceil(measureUnits(catText) * 16.5) + 46;
  const metaText = `${formatDateISO(published)} · ${post.wordCount.toLocaleString("en-US")} 字 · 约 ${post.readingMinutes} 分钟阅读`;

  let tagX = 76;
  const tagPillsSvg = tags
    .slice(0, 4)
    .map((tag) => {
      const label = `#${tag}`;
      const width = Math.ceil(measureUnits(label) * 15.5) + 28;
      if (tagX + width > 770) return "";
      const x = tagX;
      tagX += width + 12;
      return `<g>
        <rect x="${x}" y="${tagY}" width="${width}" height="34" rx="17" fill="#0e1222" fill-opacity="0.88" stroke="#a78bfa" stroke-opacity="0.34" stroke-width="1"/>
        <text x="${x + width / 2}" y="${tagY + 22}" text-anchor="middle" font-family="${FONT_SANS}" font-size="15" font-weight="500" fill="#cbd5e1">${escapeXml(label)}</text>
      </g>`;
    })
    .join("");

  const body = `
    <g>
      <rect x="76" y="70" width="${catPillW}" height="34" rx="17" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2"/>
      <circle cx="94" cy="87" r="3.5" fill="${accent}"/>
      <text x="106" y="92" font-family="${FONT_MONO}" font-size="14" font-weight="600" letter-spacing="1.2" fill="${accent}">${escapeXml(catText)}</text>
      <text x="${76 + catPillW + 20}" y="92" font-family="${FONT_MONO}" font-size="15" fill="#939db8">${escapeXml(metaText)}</text>
    </g>

    <text x="76" y="${titleStartY}" font-family="${FONT_SANS}" font-size="${titleFont}" font-weight="700" fill="#f3f6fc">${titleTspans}</text>

    <rect x="76" y="${barY}" width="76" height="3" rx="1.5" fill="url(#og-spectrum)"/>

    ${tagPillsSvg}

    <line x1="76" y1="504" x2="1124" y2="504" stroke="url(#og-divider)" stroke-width="1.2"/>
    <g>
      <circle cx="92" cy="546" r="16" fill="#0d1020" stroke="url(#og-spectrum)" stroke-width="1.5"/>
      <text x="92" y="552" text-anchor="middle" font-family="${FONT_MONO}" font-size="15" font-weight="600" fill="#f3f6fc">${escapeXml(siteConfig.author.monogram)}</text>
      <text x="120" y="552" font-family="${FONT_SANS}" font-size="18" font-weight="600" fill="#f3f6fc">${escapeXml(authorName)} <tspan font-weight="400" fill="#64748b">·</tspan> <tspan font-weight="400" fill="#939db8">${escapeXml(siteConfig.subtitle)}</tspan></text>
    </g>
    <text x="1124" y="552" text-anchor="end" font-family="${FONT_MONO}" font-size="18" font-weight="500" fill="#38f6ff">${escapeXml(SITE_HOST)}</text>
  `;

  return renderCardShell(body, hashSeed(post.slug));
}

export async function getStaticPaths(): Promise<
  Array<{ params: { id: string }; props: RouteProps }>
> {
  const posts = await getPublishedPosts();
  const categoryCount = getCategoryCounts(posts).length;

  return [
    {
      params: { id: "site" },
      props: {
        card: {
          kind: "site",
          postCount: posts.length,
          categoryCount,
        },
      },
    },
    {
      params: { id: "lab" },
      props: {
        card: {
          kind: "lab",
        },
      },
    },
    ...posts.map((post) => ({
      params: { id: `posts/${post.slug}` },
      props: {
        card: {
          kind: "post" as const,
          post,
        },
      },
    })),
  ];
}

export const GET: APIRoute<RouteProps> = ({ props }) => {
  const svg =
    props.card.kind === "site"
      ? renderSiteCard(props.card.postCount, props.card.categoryCount)
      : props.card.kind === "lab"
        ? renderLabCard()
        : renderPostCard(props.card.post);

  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
