import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import http from "node:http";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const PORT = Number.parseInt(process.env.PORT || "8787", 10);
const HOST = process.env.HOST || "0.0.0.0";
const DB_PATH = process.env.DB_PATH || "./data/guestbook.db";
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || "").trim();
const IP_SALT = process.env.IP_SALT || "animasomni-gb-salt";
const CORS_ORIGINS = (process.env.CORS_ORIGINS || "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const RATE_LIMIT_MAX = Number.parseInt(process.env.RATE_LIMIT_MAX || "5", 10);
const RATE_LIMIT_WINDOW_MS = Number.parseInt(
  process.env.RATE_LIMIT_WINDOW_MS || String(10 * 60 * 1000),
  10
);
const MAX_BODY_BYTES = 4096;
const MAX_RETURN_NOTES = 200;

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
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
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

// Lightweight sliding-window per-IP rate limiter
const rateBuckets = new Map();
function isRateLimited(ip) {
  const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS;
  const stamps = (rateBuckets.get(ip) || []).filter((ts) => ts > cutoff);
  rateBuckets.set(ip, stamps);
  return stamps.length >= RATE_LIMIT_MAX;
}

function recordRateHit(ip) {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const stamps = (rateBuckets.get(ip) || []).filter((ts) => ts > cutoff);
  stamps.push(now);
  rateBuckets.set(ip, stamps);
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets) {
      if (v.every((ts) => ts <= cutoff)) rateBuckets.delete(k);
    }
  }
}

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket.remoteAddress || "unknown";
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  let allowOrigin = "*";
  if (!CORS_ORIGINS.includes("*")) {
    allowOrigin = origin && CORS_ORIGINS.includes(origin) ? origin : CORS_ORIGINS[0] || "";
  }
  return {
    ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin } : {}),
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function sendJson(req, res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...corsHeaders(req),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", () => reject(new Error("STREAM_ERROR")));
  });
}

const server = http.createServer(async (req, res) => {
  const method = req.method || "GET";
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  if (method === "GET" && path === "/health") {
    sendJson(req, res, 200, { ok: true, count: Number(stmtCountActive.get().cnt) });
    return;
  }

  if (method === "GET" && path === "/api/guestbook") {
    const rows = stmtList.all(MAX_RETURN_NOTES);
    sendJson(req, res, 200, rows.map(toPublicNote));
    return;
  }

  if (method === "POST" && path === "/api/guestbook") {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      sendJson(req, res, 429, { error: "留言太频繁，请稍后再试" });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const code = err instanceof Error && err.message === "BODY_TOO_LARGE" ? 413 : 400;
      sendJson(req, res, code, { error: "请求体无效或过大" });
      return;
    }

    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content || content.length > 120) {
      sendJson(req, res, 400, { error: "留言内容需在 1 到 120 字之间" });
      return;
    }

    const authorRaw = typeof body.author === "string" ? body.author.trim() : "";
    const author = (authorRaw || "星海旅人").slice(0, 20);
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 80) : "";
    const color = ALLOWED_COLORS.has(body.color) ? body.color : "cyan";
    const emojiRaw = typeof body.emoji === "string" ? body.emoji.trim() : "";
    const emoji = emojiRaw && emojiRaw.length <= 8 ? emojiRaw : "✦";
    const x = Number(clamp(body.x, 2, 72, 10 + Math.random() * 58).toFixed(2));
    const y = Number(clamp(body.y, 4, 68, 8 + Math.random() * 52).toFixed(2));
    const rotate = Number(clamp(body.rotate, -6, 6, (Math.random() - 0.5) * 4.2).toFixed(1));
    const id = `gb-${crypto.randomBytes(6).toString("hex")}`;
    const createdAt = Date.now();

    stmtInsert.run(id, content, author, email, color, emoji, x, y, rotate, 0, hashIp(ip), createdAt);
    recordRateHit(ip);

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

  if (method === "DELETE" && path.startsWith("/api/guestbook/")) {
    if (!ADMIN_TOKEN) {
      sendJson(req, res, 403, { error: "管理删除未开启（未设置 ADMIN_TOKEN）" });
      return;
    }
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token || !safeTokenEqual(token, ADMIN_TOKEN)) {
      sendJson(req, res, 401, { error: "管理口令无效" });
      return;
    }
    const noteId = decodeURIComponent(path.slice("/api/guestbook/".length));
    const result = stmtSoftDelete.run(Date.now(), noteId);
    if (result.changes === 0) {
      sendJson(req, res, 404, { error: "留言不存在或已删除" });
      return;
    }
    sendJson(req, res, 200, { ok: true, id: noteId });
    return;
  }

  sendJson(req, res, 404, { error: "Not Found" });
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
