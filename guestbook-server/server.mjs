import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import http from "node:http";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

function positiveIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw.trim());
  return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : fallback;
}

const PORT = positiveIntEnv("PORT", 8787);
const HOST = process.env.HOST || "0.0.0.0";
const DB_PATH = process.env.DB_PATH || "./data/guestbook.db";
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || "").trim();
const IP_SALT_ENV = (process.env.IP_SALT || "").trim();
const IP_SALT = IP_SALT_ENV || "animasomni-gb-salt";
const CORS_ORIGINS = (process.env.CORS_ORIGINS || "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const TRUST_PROXY_RAW = (process.env.TRUST_PROXY || "auto").trim().toLowerCase();
const TRUST_PROXY =
  TRUST_PROXY_RAW === "true" || TRUST_PROXY_RAW === "1"
    ? "always"
    : TRUST_PROXY_RAW === "false" || TRUST_PROXY_RAW === "0"
      ? "never"
      : "auto";
const ALLOWED_SLUGS_LIST = (process.env.ALLOWED_SLUGS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const ALLOWED_SLUGS = ALLOWED_SLUGS_LIST.length > 0 ? new Set(ALLOWED_SLUGS_LIST) : null;
const RATE_LIMIT_MAX = positiveIntEnv("RATE_LIMIT_MAX", 5);
const RATE_LIMIT_WINDOW_MS = positiveIntEnv("RATE_LIMIT_WINDOW_MS", 10 * 60 * 1000);
const METRIC_RATE_MAX = positiveIntEnv("METRIC_RATE_MAX", 120);
const METRIC_RATE_WINDOW_MS = 60 * 1000;
const ADMIN_FAIL_MAX = 10;
const ADMIN_GLOBAL_FAIL_MAX = 30;
const ADMIN_FAIL_WINDOW_MS = 10 * 60 * 1000;
const VIEW_DEDUP_TTL_MS = 30 * 60 * 1000;
const VIEW_DEDUP_MAX_ENTRIES = 10000;
const MAX_BODY_BYTES = 4096;
const MAX_RETURN_NOTES = 200;
const MAX_ADMIN_NOTES = 500;
const MAX_POST_STATS = positiveIntEnv("MAX_POST_STATS", 200);
const MAX_EXPORT_NOTES = 2000;
const MAX_EXPORT_POST_STATS = 500;

if (!IP_SALT_ENV && DB_PATH !== ":memory:" && process.env.NODE_ENV !== "test") {
  console.warn("[guestbook] IP_SALT is unset; using default salt (set IP_SALT in production)");
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const ALLOWED_COLORS = new Set([
  "cyan",
  "violet",
  "rose",
  "blue",
  "green",
  "amber",
  "cream",
]);

function clamp(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function formatDateCN(epochMs) {
  const d = new Date(epochMs + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function hashIp(ip) {
  return crypto.createHash("sha256").update(`${IP_SALT}:${ip}`).digest("hex").slice(0, 16);
}

function safeTokenEqual(a, b) {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function safeDecodeURIComponent(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return null;
  }
}

function cleanText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n|[\r\n]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
}

// Initialize SQLite with WAL mode for crash safety & concurrent reads
if (DB_PATH !== ":memory:") {
  mkdirSync(dirname(DB_PATH), { recursive: true });
}
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS guestbook_notes (
    id          TEXT PRIMARY KEY,
    content     TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 120),
    author      TEXT NOT NULL CHECK (length(author) BETWEEN 1 AND 20),
    email       TEXT NOT NULL DEFAULT '',
    color       TEXT NOT NULL CHECK (color IN ('cyan','violet','rose','blue','green','amber','cream')),
    emoji       TEXT NOT NULL DEFAULT '✦',
    x           REAL NOT NULL CHECK (x >= 0 AND x <= 100),
    y           REAL NOT NULL CHECK (y >= 0 AND y <= 100),
    rotate      REAL NOT NULL CHECK (rotate >= -8 AND rotate <= 8),
    pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    ip_hash     TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    deleted_at  INTEGER DEFAULT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_gb_active_order
    ON guestbook_notes (deleted_at, pinned DESC, created_at DESC);

  CREATE TABLE IF NOT EXISTS post_stats (
    slug        TEXT PRIMARY KEY,
    views       INTEGER NOT NULL DEFAULT 0,
    likes       INTEGER NOT NULL DEFAULT 0,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    slug        TEXT NOT NULL,
    ip_hash     TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (slug, ip_hash)
  );
`);

const stmtCountActive = db.prepare(
  "SELECT COUNT(*) AS cnt FROM guestbook_notes WHERE deleted_at IS NULL"
);
const stmtCountAll = db.prepare("SELECT COUNT(*) AS cnt FROM guestbook_notes");
const stmtList = db.prepare(`
  SELECT id, content, author, color, emoji, x, y, rotate, pinned, created_at
  FROM guestbook_notes
  WHERE deleted_at IS NULL
  ORDER BY pinned DESC, created_at DESC
  LIMIT ?
`);
const stmtInsert = db.prepare(`
  INSERT INTO guestbook_notes
    (id, content, author, email, color, emoji, x, y, rotate, pinned, ip_hash, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtSoftDelete = db.prepare(
  "UPDATE guestbook_notes SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL"
);
const stmtGetNoteById = db.prepare(`
  SELECT id, content, author, email, color, emoji, x, y, rotate, pinned, created_at, deleted_at
  FROM guestbook_notes
  WHERE id = ?
`);
const stmtUpdateNote = db.prepare(
  "UPDATE guestbook_notes SET pinned = ?, deleted_at = ? WHERE id = ?"
);
const stmtAdminList = db.prepare(`
  SELECT id, content, author, email, color, emoji, x, y, rotate, pinned, created_at, deleted_at
  FROM guestbook_notes
  ORDER BY (deleted_at IS NOT NULL) ASC, pinned DESC, created_at DESC
  LIMIT ?
`);
const stmtAdminExportNotes = db.prepare(`
  SELECT id, content, author, email, color, emoji, x, y, rotate, pinned, created_at, deleted_at
  FROM guestbook_notes
  ORDER BY created_at DESC
  LIMIT ?
`);
const stmtAdminNoteSummary = db.prepare(`
  SELECT
    COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0) AS active,
    COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS deleted,
    COALESCE(SUM(CASE WHEN deleted_at IS NULL AND pinned = 1 THEN 1 ELSE 0 END), 0) AS pinned
  FROM guestbook_notes
`);

const stmtCountPosts = db.prepare("SELECT COUNT(*) AS cnt FROM post_stats");
const stmtListPostStats = db.prepare(
  "SELECT slug, views, likes FROM post_stats ORDER BY updated_at DESC LIMIT ?"
);
const stmtExportPostStats = db.prepare(
  "SELECT slug, views, likes, updated_at FROM post_stats ORDER BY slug ASC LIMIT ?"
);
const stmtAdminPostSummary = db.prepare(`
  SELECT
    COALESCE(SUM(views), 0) AS totalViews,
    COALESCE(SUM(likes), 0) AS totalLikes
  FROM post_stats
`);
const stmtGetPostStats = db.prepare("SELECT views, likes FROM post_stats WHERE slug = ?");
const stmtHasLike = db.prepare("SELECT 1 AS ok FROM post_likes WHERE slug = ? AND ip_hash = ?");
const stmtIncView = db.prepare(`
  INSERT INTO post_stats (slug, views, likes, updated_at)
  VALUES (?, 1, 0, ?)
  ON CONFLICT(slug) DO UPDATE SET
    views = views + 1,
    updated_at = excluded.updated_at
`);
const stmtInsertLike = db.prepare(
  "INSERT INTO post_likes (slug, ip_hash, created_at) VALUES (?, ?, ?)"
);
const stmtDeleteLike = db.prepare(
  "DELETE FROM post_likes WHERE slug = ? AND ip_hash = ?"
);
const stmtIncLike = db.prepare(`
  INSERT INTO post_stats (slug, views, likes, updated_at)
  VALUES (?, 0, 1, ?)
  ON CONFLICT(slug) DO UPDATE SET
    likes = likes + 1,
    updated_at = excluded.updated_at
`);
const stmtDecLike = db.prepare(
  "UPDATE post_stats SET likes = MAX(0, likes - 1), updated_at = ? WHERE slug = ?"
);

// Seed a single pinned welcome note on first boot of an empty database
if (process.env.SEED_WELCOME !== "false" && Number(stmtCountAll.get().cnt) === 0) {
  stmtInsert.run(
    "welcome-animasomni",
    "欢迎来到 animasomni 的星海便签墙！随便拖一张便签挪个位置，或者贴一张属于你的想法在这里。",
    "animasomni",
    "",
    "cyan",
    "✦",
    6,
    10,
    -1.6,
    1,
    "",
    Date.now()
  );
}

function toPublicNote(row) {
  return {
    id: row.id,
    content: row.content,
    author: row.author,
    color: row.color,
    emoji: row.emoji,
    x: row.x,
    y: row.y,
    rotate: row.rotate,
    createdAt: formatDateCN(row.created_at),
    pinned: row.pinned === 1,
  };
}

function toAdminNote(row) {
  return {
    ...toPublicNote(row),
    email: row.email,
    deletedAt: row.deleted_at ? formatDateCN(row.deleted_at) : null,
  };
}

function getPostStats(slug, ipHash) {
  const row = stmtGetPostStats.get(slug);
  return {
    slug,
    views: row ? Number(row.views) : 0,
    likes: row ? Number(row.likes) : 0,
    liked: Boolean(stmtHasLike.get(slug, ipHash)),
  };
}

function togglePostLike(slug, ipHash) {
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = stmtHasLike.get(slug, ipHash);
    let liked;
    if (existing) {
      stmtDeleteLike.run(slug, ipHash);
      stmtDecLike.run(now, slug);
      liked = false;
    } else {
      stmtInsertLike.run(slug, ipHash, now);
      stmtIncLike.run(slug, now);
      liked = true;
    }
    const row = stmtGetPostStats.get(slug);
    db.exec("COMMIT");
    return {
      slug,
      views: row ? Number(row.views) : 0,
      likes: row ? Number(row.likes) : 0,
      liked,
    };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction is already closed
    }
    throw err;
  }
}

// Separate sliding-window rate limit buckets (LRU-ordered per map)
const guestbookBuckets = new Map();
const metricBuckets = new Map();
const adminFailBuckets = new Map();
const adminGlobalFailBuckets = new Map();
const lastSweepAt = new WeakMap();
const SWEEP_MIN_INTERVAL_MS = 60 * 1000;

function isRateLimited(buckets, key, max, windowMs) {
  const cutoff = Date.now() - windowMs;
  const stamps = buckets.get(key);
  if (!stamps) return false;
  const active = stamps.filter((ts) => ts > cutoff);
  if (active.length === 0) {
    buckets.delete(key);
    return false;
  }
  buckets.set(key, active);
  return active.length >= max;
}

function recordRateHit(buckets, key, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const active = (buckets.get(key) || []).filter((ts) => ts > cutoff);
  active.push(now);
  buckets.delete(key);
  buckets.set(key, active);
  const prevSweep = lastSweepAt.get(buckets) || 0;
  if (buckets.size > 4000 || (buckets.size > 2000 && now - prevSweep > SWEEP_MIN_INTERVAL_MS)) {
    lastSweepAt.set(buckets, now);
    for (const [k, v] of buckets) {
      if (v.every((ts) => ts <= cutoff)) buckets.delete(k);
    }
    if (buckets.size > 4000) {
      for (const k of buckets.keys()) {
        buckets.delete(k);
        if (buckets.size <= 2000) break;
      }
    }
  }
}

// Bounded 30-min sliding dedup map for post views (kept in ascending timestamp order via delete+set)
const viewDedup = new Map();
function markViewIfNew(slug, ipHash, now) {
  const key = `${slug}:${ipHash}`;
  const lastSeen = viewDedup.get(key);
  if (lastSeen !== undefined && now - lastSeen < VIEW_DEDUP_TTL_MS) {
    viewDedup.delete(key);
    viewDedup.set(key, now);
    return false;
  }
  viewDedup.delete(key);
  viewDedup.set(key, now);
  if (viewDedup.size > VIEW_DEDUP_MAX_ENTRIES) {
    const cutoff = now - VIEW_DEDUP_TTL_MS;
    for (const [k, ts] of viewDedup) {
      if (ts <= cutoff || viewDedup.size > VIEW_DEDUP_MAX_ENTRIES) {
        viewDedup.delete(k);
      } else {
        break;
      }
    }
  }
  return true;
}

function isTrustedProxyAddress(addr) {
  if (!addr) return false;
  const raw = addr.toLowerCase();
  if (raw === "::1" || /^f[cd][0-9a-f]{2}:/.test(raw)) return true;
  const ip = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  return (
    ip.startsWith("127.") ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
  );
}

// Trust x-real-ip / rightmost x-forwarded-for only when proxy trust allows it
function getClientIp(req) {
  const remote = req.socket.remoteAddress || "unknown";
  const trust =
    TRUST_PROXY === "always" || (TRUST_PROXY === "auto" && isTrustedProxyAddress(remote));
  if (trust) {
    const realIp = req.headers["x-real-ip"];
    if (typeof realIp === "string" && realIp.trim()) {
      return realIp.trim();
    }
    const xff = req.headers["x-forwarded-for"];
    if (typeof xff === "string" && xff.trim()) {
      const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
  }
  return remote;
}

function isJsonContentType(req) {
  const ct = req.headers["content-type"];
  return typeof ct === "string" && ct.toLowerCase().includes("application/json");
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  let allowOrigin = "";
  if (CORS_ORIGINS.includes("*")) {
    allowOrigin = "*";
  } else if (origin && CORS_ORIGINS.includes(origin)) {
    allowOrigin = origin;
  }
  return {
    ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin } : {}),
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function sendJson(req, res, status, payload, extraHeaders = {}, closeAfter = false) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(body)),
    "Cache-Control": "no-store",
    ...corsHeaders(req),
    ...(closeAfter ? { Connection: "close" } : {}),
    ...extraHeaders,
  });
  if (closeAfter) {
    res.end(body, () => req.socket?.destroy());
  } else {
    res.end(body);
  }
}

function requireAdmin(req, res) {
  if (!ADMIN_TOKEN) {
    sendJson(req, res, 403, { error: "管理功能未开启（未设置 ADMIN_TOKEN）" });
    return false;
  }
  const ip = getClientIp(req);
  if (
    isRateLimited(adminFailBuckets, ip, ADMIN_FAIL_MAX, ADMIN_FAIL_WINDOW_MS) ||
    isRateLimited(adminGlobalFailBuckets, "global", ADMIN_GLOBAL_FAIL_MAX, ADMIN_FAIL_WINDOW_MS)
  ) {
    sendJson(req, res, 429, { error: "管理验证失败次数过多，请稍后再试" });
    return false;
  }
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !safeTokenEqual(token, ADMIN_TOKEN)) {
    recordRateHit(adminFailBuckets, ip, ADMIN_FAIL_WINDOW_MS);
    recordRateHit(adminGlobalFailBuckets, "global", ADMIN_FAIL_WINDOW_MS);
    sendJson(req, res, 401, { error: "管理口令无效" });
    return false;
  }
  return true;
}

function checkPostStatLimit(req, res, slug) {
  if (ALLOWED_SLUGS && !ALLOWED_SLUGS.has(slug)) {
    sendJson(req, res, 404, { error: "文章不存在" });
    return false;
  }
  if (!stmtGetPostStats.get(slug) && Number(stmtCountPosts.get().cnt) >= MAX_POST_STATS) {
    sendJson(req, res, 400, { error: "文章统计数量已达上限" });
    return false;
  }
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers["content-length"]);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      reject(new Error("BODY_TOO_LARGE"));
      return;
    }

    let settled = false;
    let size = 0;
    const chunks = [];

    const fail = (code) => {
      if (settled) return;
      settled = true;
      reject(new Error(code));
    };

    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.pause();
        fail("BODY_TOO_LARGE");
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        const parsed = raw ? JSON.parse(raw) : {};
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new Error("INVALID_JSON"));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", () => fail("STREAM_ERROR"));
    req.on("close", () => {
      if (!req.complete) fail("STREAM_ERROR");
    });
  });
}

async function handleRequest(req, res) {
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  if (
    !CORS_ORIGINS.includes("*") &&
    (method === "POST" || method === "PATCH" || method === "DELETE")
  ) {
    const origin = req.headers.origin;
    if (origin && !CORS_ORIGINS.includes(origin)) {
      sendJson(req, res, 403, { error: "来源域名不允许访问" });
      return;
    }
  }

  let url;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    sendJson(req, res, 400, { error: "无效的请求路径" });
    return;
  }

  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (safeDecodeURIComponent(path) === null) {
    sendJson(req, res, 400, { error: "无效的请求路径" });
    return;
  }

  if (method === "GET" && path === "/health") {
    sendJson(req, res, 200, {
      ok: true,
      count: Number(stmtCountActive.get().cnt),
      posts: Number(stmtCountPosts.get().cnt),
    });
    return;
  }

  // --- Guestbook public routes ---
  if (method === "GET" && path === "/api/guestbook") {
    const rows = stmtList.all(MAX_RETURN_NOTES);
    sendJson(req, res, 200, rows.map(toPublicNote));
    return;
  }

  if (method === "POST" && path === "/api/guestbook") {
    const ip = getClientIp(req);
    if (isRateLimited(guestbookBuckets, ip, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
      sendJson(req, res, 429, { error: "留言太频繁，请稍后再试" });
      return;
    }

    if (!isJsonContentType(req)) {
      sendJson(req, res, 415, { error: "Content-Type 必须为 application/json" });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const isTooLarge = err instanceof Error && err.message === "BODY_TOO_LARGE";
      sendJson(req, res, isTooLarge ? 413 : 400, { error: "请求体无效或过大" }, {}, isTooLarge);
      return;
    }

    // Anti-bot honeypot field
    if (typeof body.website === "string" && body.website.length > 0) {
      sendJson(req, res, 400, { error: "请求无效" });
      return;
    }

    const content = cleanText(body.content);
    if (!content || content.length > 120) {
      sendJson(req, res, 400, { error: "留言内容需在 1 到 120 字之间" });
      return;
    }

    const author = (cleanText(body.author) || "星海旅人").slice(0, 20);
    const email = cleanText(body.email).slice(0, 80);
    const color = ALLOWED_COLORS.has(body.color) ? body.color : "cyan";
    const emojiRaw = cleanText(body.emoji);
    const emoji = emojiRaw && emojiRaw.length <= 8 ? emojiRaw : "✦";
    const x = Number(clamp(body.x, 2, 72, 10 + Math.random() * 58).toFixed(2));
    const y = Number(clamp(body.y, 4, 68, 8 + Math.random() * 52).toFixed(2));
    const rotate = Number(clamp(body.rotate, -6, 6, (Math.random() - 0.5) * 4.2).toFixed(1));
    const id = `gb-${crypto.randomBytes(6).toString("hex")}`;
    const createdAt = Date.now();

    // Re-check synchronously right before insert to prevent concurrent TOCTOU bypass
    if (isRateLimited(guestbookBuckets, ip, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
      sendJson(req, res, 429, { error: "留言太频繁，请稍后再试" });
      return;
    }

    stmtInsert.run(id, content, author, email, color, emoji, x, y, rotate, 0, hashIp(ip), createdAt);
    recordRateHit(guestbookBuckets, ip, RATE_LIMIT_WINDOW_MS);

    sendJson(req, res, 201, {
      id,
      content,
      author,
      color,
      emoji,
      x,
      y,
      rotate,
      createdAt: formatDateCN(createdAt),
      pinned: false,
    });
    return;
  }

  // --- Guestbook item admin routes (PATCH / DELETE) ---
  const gbMatch = path.match(/^\/api\/guestbook\/([^/]+)$/);
  if (gbMatch && (method === "PATCH" || method === "DELETE")) {
    if (!requireAdmin(req, res)) return;
    const noteId = safeDecodeURIComponent(gbMatch[1]);
    if (!noteId) {
      sendJson(req, res, 400, { error: "无效的留言 ID" });
      return;
    }

    if (method === "DELETE") {
      const result = stmtSoftDelete.run(Date.now(), noteId);
      if (result.changes === 0) {
        sendJson(req, res, 404, { error: "留言不存在或已删除" });
        return;
      }
      sendJson(req, res, 200, { ok: true, id: noteId });
      return;
    }

    if (!isJsonContentType(req)) {
      sendJson(req, res, 415, { error: "Content-Type 必须为 application/json" });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const isTooLarge = err instanceof Error && err.message === "BODY_TOO_LARGE";
      sendJson(req, res, isTooLarge ? 413 : 400, { error: "请求体无效或过大" }, {}, isTooLarge);
      return;
    }

    if (
      (body.pinned !== undefined && typeof body.pinned !== "boolean") ||
      (body.restore !== undefined && typeof body.restore !== "boolean")
    ) {
      sendJson(req, res, 400, { error: "参数类型无效" });
      return;
    }
    const hasPinned = typeof body.pinned === "boolean";
    const hasRestore = body.restore === true;
    if (!hasPinned && !hasRestore) {
      sendJson(req, res, 400, { error: "请提供有效的 pinned 或 restore 字段" });
      return;
    }

    const existing = stmtGetNoteById.get(noteId);
    if (!existing) {
      sendJson(req, res, 404, { error: "留言不存在" });
      return;
    }

    const nextPinned = hasPinned ? (body.pinned ? 1 : 0) : existing.pinned;
    const nextDeletedAt = hasRestore ? null : existing.deleted_at;
    stmtUpdateNote.run(nextPinned, nextDeletedAt, noteId);

    sendJson(req, res, 200, {
      ok: true,
      note: toAdminNote({ ...existing, pinned: nextPinned, deleted_at: nextDeletedAt }),
    });
    return;
  }

  // --- Post metrics routes ---
  if (method === "GET" && path === "/api/posts/stats") {
    const rows = stmtListPostStats.all(MAX_POST_STATS);
    const stats = {};
    for (const row of rows) {
      stats[row.slug] = { views: Number(row.views), likes: Number(row.likes) };
    }
    sendJson(req, res, 200, stats);
    return;
  }

  const postMatch = path.match(/^\/api\/posts\/([^/]+)\/(stats|view|like)$/);
  if (postMatch) {
    const slug = safeDecodeURIComponent(postMatch[1]);
    const action = postMatch[2];
    if (!slug || !SLUG_RE.test(slug)) {
      sendJson(req, res, 400, { error: "无效的文章标识" });
      return;
    }

    const ip = getClientIp(req);
    const ipHash = hashIp(ip);

    if (method === "GET" && action === "stats") {
      sendJson(req, res, 200, getPostStats(slug, ipHash));
      return;
    }

    if (method === "POST" && (action === "view" || action === "like")) {
      req.resume();
      if (isRateLimited(metricBuckets, ip, METRIC_RATE_MAX, METRIC_RATE_WINDOW_MS)) {
        sendJson(req, res, 429, { error: "操作太频繁，请稍后再试" });
        return;
      }
      recordRateHit(metricBuckets, ip, METRIC_RATE_WINDOW_MS);

      if (!checkPostStatLimit(req, res, slug)) return;

      if (action === "view") {
        const now = Date.now();
        if (markViewIfNew(slug, ipHash, now)) {
          stmtIncView.run(slug, now);
        }
        sendJson(req, res, 200, getPostStats(slug, ipHash));
        return;
      }

      sendJson(req, res, 200, togglePostLike(slug, ipHash));
      return;
    }
  }

  // --- Admin dashboard & backup routes ---
  if (method === "GET" && path === "/api/admin/guestbook") {
    if (!requireAdmin(req, res)) return;
    const noteSummary = stmtAdminNoteSummary.get();
    const postSummary = stmtAdminPostSummary.get();
    const notes = stmtAdminList.all(MAX_ADMIN_NOTES).map(toAdminNote);
    sendJson(req, res, 200, {
      summary: {
        active: Number(noteSummary.active || 0),
        deleted: Number(noteSummary.deleted || 0),
        pinned: Number(noteSummary.pinned || 0),
        totalViews: Number(postSummary.totalViews || 0),
        totalLikes: Number(postSummary.totalLikes || 0),
      },
      notes,
    });
    return;
  }

  if (method === "GET" && path === "/api/admin/export") {
    if (!requireAdmin(req, res)) return;
    const now = Date.now();
    const dateStr = formatDateCN(now);
    const notes = stmtAdminExportNotes.all(MAX_EXPORT_NOTES).map(toAdminNote);
    const postStats = stmtExportPostStats.all(MAX_EXPORT_POST_STATS).map((row) => ({
      slug: row.slug,
      views: Number(row.views),
      likes: Number(row.likes),
      updatedAt: new Date(row.updated_at).toISOString(),
    }));
    sendJson(
      req,
      res,
      200,
      {
        exportedAt: new Date(now).toISOString(),
        version: 1,
        notes,
        postStats,
      },
      {
        "Content-Disposition": `attachment; filename="animasomni-backup-${dateStr}.json"`,
        "Access-Control-Expose-Headers": "Content-Disposition",
      }
    );
    return;
  }

  sendJson(req, res, 404, { error: "Not Found" });
}

const server = http.createServer(async (req, res) => {
  try {
    await handleRequest(req, res);
  } catch (err) {
    console.error("[guestbook] unexpected error:", err);
    if (!res.headersSent) {
      sendJson(req, res, 500, { error: "服务器内部错误" });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[guestbook] listening on http://${HOST}:${PORT} (db: ${DB_PATH})`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
