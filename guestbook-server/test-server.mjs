#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), "animasomni-gb-test-"));
const dbPath = join(workDir, "guestbook.db");
const port = 18787;
const baseUrl = `http://127.0.0.1:${port}`;
const adminToken = "test-secret-token-123";

function startServer(envOverrides = {}) {
  return spawn(process.execPath, [join(here, "server.mjs")], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      HOST: "127.0.0.1",
      DB_PATH: dbPath,
      ADMIN_TOKEN: adminToken,
      RATE_LIMIT_MAX: "2",
      RATE_LIMIT_WINDOW_MS: "60000",
      MAX_POST_STATS: "10",
      ...envOverrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitReady(targetUrl = baseUrl) {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${targetUrl}/health`);
      if (res.ok) return;
    } catch {
      // Wait for server bind
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`guestbook server failed to start in time (${targetUrl})`);
}

let proc = startServer();
let procRestricted = null;
try {
  await waitReady();

  // 1. Health & initial seeded welcome note
  const health = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.count, 1);
  assert.equal(health.posts, 0);

  const initial = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(initial.length, 1);
  assert.equal(initial[0].pinned, true);

  // 2. Reject empty / oversized content, honeypot, non-JSON Content-Type, invalid JSON & 413 body
  const badRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "   " }),
  });
  assert.equal(badRes.status, 400);

  const tooLongRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "a".repeat(121) }),
  });
  assert.equal(tooLongRes.status, 400);

  const honeypotRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "正常内容", website: "https://spam.example" }),
  });
  assert.equal(honeypotRes.status, 400);

  const wrongCtRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ content: "非 JSON Content-Type" }),
  });
  assert.equal(wrongCtRes.status, 415);

  for (const rawJson of ["{", "[]", "null"]) {
    const invalidJsonRes = await fetch(`${baseUrl}/api/guestbook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: rawJson,
    });
    assert.equal(invalidJsonRes.status, 400, `expected 400 for POST body ${rawJson}`);
  }

  // > 4096 bytes body must flush a real 413 JSON response (both Content-Length & chunked stream)
  const bigBodyRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "a".repeat(5000) }),
  });
  assert.equal(bigBodyRes.status, 413);
  const bigBodyJson = await bigBodyRes.json();
  assert.equal(typeof bigBodyJson.error, "string");

  const chunked413 = await new Promise((resolve, reject) => {
    const req = http.request(
      `${baseUrl}/api/guestbook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Transfer-Encoding": "chunked",
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("error", reject);
    req.end(JSON.stringify({ content: "a".repeat(5000) }));
  });
  assert.equal(chunked413.status, 413);
  assert.equal(typeof chunked413.body.error, "string");

  // 3. Create a note with private email; verify email & ip_hash never leak
  const createRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      content: "测试持久化便签内容",
      author: "测试访客",
      email: "private@example.com",
      color: "violet",
      emoji: "🚀",
      x: 24.5,
      y: 35.2,
      rotate: 1.5,
    }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.author, "测试访客");
  assert.equal(created.color, "violet");
  assert.equal("email" in created, false, "Private email must not leak in POST response");
  assert.equal("ip_hash" in created, false, "ip_hash must not leak in POST response");

  // 4. Rate limiting on 3rd POST (limit = 2)
  const secondRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "第二条留言" }),
  });
  assert.equal(secondRes.status, 201);

  const limitedRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "第三条应触发限流" }),
  });
  assert.equal(limitedRes.status, 429);

  // Post metrics use a separate rate-limit bucket (not blocked by guestbook 429)
  const separateBucketRes = await fetch(`${baseUrl}/api/posts/bucket-check/view`, {
    method: "POST",
  });
  assert.equal(separateBucketRes.status, 200);
  const separateBucketData = await separateBucketRes.json();
  assert.deepEqual(separateBucketData, {
    slug: "bucket-check",
    views: 1,
    likes: 0,
    liked: false,
  });

  // 5. Restart process and verify SQLite durability across restart
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = startServer();
  await waitReady();

  const persisted = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(persisted.length, 3);
  assert.ok(persisted.some((n) => n.id === created.id && n.content === "测试持久化便签内容"));
  for (const n of persisted) {
    assert.equal("email" in n, false, "Private email must not leak in GET response");
    assert.equal("ip_hash" in n, false, "ip_hash must not leak in GET response");
  }

  // 6. Soft-delete requires valid admin token
  const unauthDel = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "DELETE",
  });
  assert.equal(unauthDel.status, 401);

  const authDel = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(authDel.status, 200);

  const dupDel = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(dupDel.status, 404);

  const missingDel = await fetch(`${baseUrl}/api/guestbook/does-not-exist`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(missingDel.status, 404);

  const afterDel = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(afterDel.length, 2);
  assert.ok(!afterDel.some((n) => n.id === created.id));

  // 7. Post metrics API: slug validation, view increment + dedup, like toggle + restart durability
  for (const badSlug of ["UpperCase", "-leading-dash", "has_underscore", "a".repeat(81)]) {
    const rStats = await fetch(`${baseUrl}/api/posts/${badSlug}/stats`);
    assert.equal(rStats.status, 400, `expected 400 for invalid slug ${badSlug}`);
    const rView = await fetch(`${baseUrl}/api/posts/${badSlug}/view`, { method: "POST" });
    assert.equal(rView.status, 400);
    const rLike = await fetch(`${baseUrl}/api/posts/${badSlug}/like`, { method: "POST" });
    assert.equal(rLike.status, 400);
  }

  const slug = "timefold-solver-notes";
  const initialStats = await (await fetch(`${baseUrl}/api/posts/${slug}/stats`)).json();
  assert.deepEqual(initialStats, { slug, views: 0, likes: 0, liked: false });

  // First view increments; repeat view from same IP deduplicates within 30 min
  const view1 = await (await fetch(`${baseUrl}/api/posts/${slug}/view`, { method: "POST" })).json();
  assert.deepEqual(view1, { slug, views: 1, likes: 0, liked: false });

  const viewDup = await (
    await fetch(`${baseUrl}/api/posts/${slug}/view`, { method: "POST" })
  ).json();
  assert.deepEqual(viewDup, { slug, views: 1, likes: 0, liked: false });

  // Distinct visitor IP increments view count
  const view2 = await (
    await fetch(`${baseUrl}/api/posts/${slug}/view`, {
      method: "POST",
      headers: { "x-real-ip": "198.51.100.2" },
    })
  ).json();
  assert.deepEqual(view2, { slug, views: 2, likes: 0, liked: false });

  // Toggle like on -> verify -> toggle off -> toggle on again for restart check
  const likeOn = await (
    await fetch(`${baseUrl}/api/posts/${slug}/like`, { method: "POST" })
  ).json();
  assert.deepEqual(likeOn, { slug, views: 2, likes: 1, liked: true });

  const statsVisitor2 = await (
    await fetch(`${baseUrl}/api/posts/${slug}/stats`, {
      headers: { "x-real-ip": "198.51.100.2" },
    })
  ).json();
  assert.deepEqual(statsVisitor2, { slug, views: 2, likes: 1, liked: false });

  const likeOff = await (
    await fetch(`${baseUrl}/api/posts/${slug}/like`, { method: "POST" })
  ).json();
  assert.deepEqual(likeOff, { slug, views: 2, likes: 0, liked: false });

  const likeOnAgain = await (
    await fetch(`${baseUrl}/api/posts/${slug}/like`, { method: "POST" })
  ).json();
  assert.deepEqual(likeOnAgain, { slug, views: 2, likes: 1, liked: true });

  const allStats = await (await fetch(`${baseUrl}/api/posts/stats`)).json();
  assert.deepEqual(allStats, {
    "bucket-check": { views: 1, likes: 0 },
    [slug]: { views: 2, likes: 1 },
  });

  // Restart server and verify post_stats & post_likes durability
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = startServer();
  await waitReady();

  const statsAfterRestart = await (await fetch(`${baseUrl}/api/posts/${slug}/stats`)).json();
  assert.deepEqual(statsAfterRestart, { slug, views: 2, likes: 1, liked: true });
  const healthAfterStats = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(healthAfterStats.posts, 2);

  // 8. Admin management API: GET /api/admin/guestbook, PATCH /api/guestbook/:id, GET /api/admin/export
  const unauthAdmin = await fetch(`${baseUrl}/api/admin/guestbook`);
  assert.equal(unauthAdmin.status, 401);

  const adminListRes = await fetch(`${baseUrl}/api/admin/guestbook`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminListRes.status, 200);
  const adminList = await adminListRes.json();
  assert.deepEqual(adminList.summary, {
    active: 2,
    deleted: 1,
    pinned: 1,
    totalViews: 3,
    totalLikes: 1,
  });
  assert.equal(adminList.notes.length, 3);
  for (const n of adminList.notes) {
    assert.equal("ip_hash" in n, false, "ip_hash must not leak in admin list");
  }
  assert.equal(adminList.notes[0].pinned, true);
  assert.equal(adminList.notes[0].deletedAt, null);
  const deletedRow = adminList.notes[adminList.notes.length - 1];
  assert.equal(deletedRow.id, created.id);
  assert.equal(deletedRow.email, "private@example.com");
  assert.ok(deletedRow.deletedAt, "soft-deleted note must include formatted deletedAt");

  // PATCH validation & restore + pin/unpin
  const unauthPatch = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ restore: true }),
  });
  assert.equal(unauthPatch.status, 401);

  const patchWrongCt = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "text/plain",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ restore: true }),
  });
  assert.equal(patchWrongCt.status, 415);

  for (const rawJson of ["{", "[]", "null"]) {
    const r = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: rawJson,
    });
    assert.equal(r.status, 400, `expected 400 for PATCH body ${rawJson}`);
  }

  for (const badBody of [{}, { restore: false }, { pinned: "yes" }]) {
    const r = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(badBody),
    });
    assert.equal(r.status, 400);
  }

  const missingPatch = await fetch(`${baseUrl}/api/guestbook/does-not-exist`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ pinned: true }),
  });
  assert.equal(missingPatch.status, 404);

  const restoreRes = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ restore: true, pinned: true }),
  });
  assert.equal(restoreRes.status, 200);
  const restored = await restoreRes.json();
  assert.equal(restored.ok, true);
  assert.equal(restored.note.deletedAt, null);
  assert.equal(restored.note.pinned, true);
  assert.equal("ip_hash" in restored.note, false, "ip_hash must not leak in PATCH response");

  const publicAfterRestore = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(publicAfterRestore.length, 3);
  assert.ok(publicAfterRestore.some((n) => n.id === created.id && n.pinned === true));

  const unpinRes = await fetch(`${baseUrl}/api/guestbook/${created.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ pinned: false }),
  });
  assert.equal(unpinRes.status, 200);
  const unpinned = await unpinRes.json();
  assert.equal(unpinned.note.pinned, false);

  // Admin JSON backup export
  const unauthExport = await fetch(`${baseUrl}/api/admin/export`);
  assert.equal(unauthExport.status, 401);

  const exportRes = await fetch(`${baseUrl}/api/admin/export`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(exportRes.status, 200);
  assert.match(
    exportRes.headers.get("content-disposition") || "",
    /^attachment; filename="animasomni-backup-\d{4}-\d{2}-\d{2}\.json"$/
  );
  const backup = await exportRes.json();
  assert.equal(backup.version, 1);
  assert.equal(typeof backup.exportedAt, "string");
  assert.equal(backup.notes.length, 3);
  for (const n of backup.notes) {
    assert.equal("ip_hash" in n, false, "ip_hash must not leak in admin export");
  }
  assert.ok(backup.postStats.some((p) => p.slug === slug && p.views === 2 && p.likes === 1));

  // Admin brute-force 429 check on an isolated IP
  const attackerIp = "198.51.100.77";
  for (let i = 0; i < 10; i++) {
    const failRes = await fetch(`${baseUrl}/api/admin/guestbook`, {
      headers: {
        Authorization: "Bearer wrong-token",
        "x-real-ip": attackerIp,
      },
    });
    assert.equal(failRes.status, 401);
  }
  const lockedRes = await fetch(`${baseUrl}/api/admin/guestbook`, {
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "x-real-ip": attackerIp,
    },
  });
  assert.equal(lockedRes.status, 429);

  // Normal IP remains unaffected
  const stillOkAdmin = await fetch(`${baseUrl}/api/admin/guestbook`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(stillOkAdmin.status, 200);

  // 9. Control-char sanitization, CORS PATCH, and malformed URI resilience
  const sanitizedRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-real-ip": "198.51.100.10",
    },
    body: JSON.stringify({
      content: "第一行\r\n第二行\u0000\u0007\u001f\u007f",
      author: "旅\n人\u0000",
    }),
  });
  assert.equal(sanitizedRes.status, 201);
  const sanitized = await sanitizedRes.json();
  assert.equal(sanitized.content, "第一行 第二行");
  assert.equal(sanitized.author, "旅 人");

  const corsRes = await fetch(`${baseUrl}/api/guestbook`, { method: "OPTIONS" });
  assert.equal(corsRes.status, 204);
  assert.ok((corsRes.headers.get("access-control-allow-methods") || "").includes("PATCH"));

  const malformed1 = await fetch(`${baseUrl}/%E0%A4%A`);
  assert.equal(malformed1.status, 400);
  const malformed2 = await fetch(`${baseUrl}/api/guestbook/%E0%A4%A`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(malformed2.status, 400);
  const malformed3 = await fetch(`${baseUrl}/api/posts/%E0%A4%A/stats`);
  assert.equal(malformed3.status, 400);

  const healthyAfterBadUri = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(healthyAfterBadUri.ok, true);

  // 10. Concurrency test: 20 simultaneous view/like writes under SQLite WAL mode
  const concSlug = "wal-concurrency-post";
  const concurrentReqs = [
    ...Array.from({ length: 10 }, (_, i) =>
      fetch(`${baseUrl}/api/posts/${concSlug}/view`, {
        method: "POST",
        headers: { "x-real-ip": `203.0.113.${i + 1}` },
      })
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      fetch(`${baseUrl}/api/posts/${concSlug}/like`, {
        method: "POST",
        headers: { "x-real-ip": `203.0.113.${i + 11}` },
      })
    ),
  ];
  const concurrentRes = await Promise.all(concurrentReqs);
  for (const r of concurrentRes) {
    assert.equal(r.status, 200, "concurrent WAL write must not fail with SQLITE_BUSY");
  }
  const concStats = await (await fetch(`${baseUrl}/api/posts/${concSlug}/stats`)).json();
  assert.equal(concStats.views, 10);
  assert.equal(concStats.likes, 10);

  // 10 simultaneous like toggles from the same IP should stay atomic (even count -> net 0)
  const toggleRes = await Promise.all(
    Array.from({ length: 10 }, () =>
      fetch(`${baseUrl}/api/posts/${concSlug}/like`, {
        method: "POST",
        headers: { "x-real-ip": "203.0.113.200" },
      })
    )
  );
  for (const r of toggleRes) {
    assert.equal(r.status, 200);
  }
  const afterToggles = await (
    await fetch(`${baseUrl}/api/posts/${concSlug}/stats`, {
      headers: { "x-real-ip": "203.0.113.200" },
    })
  ).json();
  assert.equal(afterToggles.likes, 10);
  assert.equal(afterToggles.liked, false);

  // Concurrent POST /api/guestbook burst (5 simultaneous with RATE_LIMIT_MAX=2 -> 2 created, 3 rate-limited)
  const burstRes = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      fetch(`${baseUrl}/api/guestbook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.55",
        },
        body: JSON.stringify({ content: `并发限流测试-${i}` }),
      })
    )
  );
  const burstStatuses = burstRes.map((r) => r.status);
  assert.equal(burstStatuses.filter((s) => s === 201).length, 2);
  assert.equal(burstStatuses.filter((s) => s === 429).length, 3);

  // 11. MAX_POST_STATS distinct-row cap (MAX_POST_STATS=10; 3 slugs already exist)
  for (let i = 1; i <= 7; i++) {
    const r = await fetch(`${baseUrl}/api/posts/cap-slug-${i}/view`, { method: "POST" });
    assert.equal(r.status, 200);
  }
  // Existing slug updates remain allowed even at cap
  const existingAtCapView = await fetch(`${baseUrl}/api/posts/cap-slug-1/view`, {
    method: "POST",
    headers: { "x-real-ip": "198.51.100.60" },
  });
  assert.equal(existingAtCapView.status, 200);
  assert.equal((await existingAtCapView.json()).views, 2);

  const existingAtCapLike = await fetch(`${baseUrl}/api/posts/cap-slug-1/like`, {
    method: "POST",
  });
  assert.equal(existingAtCapLike.status, 200);
  assert.equal((await existingAtCapLike.json()).likes, 1);

  // Brand-new slug beyond cap is rejected cleanly on both /view and /like
  const overCapView = await fetch(`${baseUrl}/api/posts/cap-slug-overflow/view`, {
    method: "POST",
  });
  assert.equal(overCapView.status, 400);
  const overCapLike = await fetch(`${baseUrl}/api/posts/cap-slug-overflow/like`, {
    method: "POST",
  });
  assert.equal(overCapLike.status, 400);

  // Global admin failure cap across rotating IPs (ADMIN_GLOBAL_FAIL_MAX = 30)
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${baseUrl}/api/admin/guestbook`, {
      headers: {
        Authorization: "Bearer wrong-token",
        "x-real-ip": `198.51.100.${100 + i}`,
      },
    });
    if (r.status === 429) break;
    assert.equal(r.status, 401);
  }
  const globalLockedRes = await fetch(`${baseUrl}/api/admin/guestbook`, {
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "x-real-ip": "198.51.100.250",
    },
  });
  assert.equal(globalLockedRes.status, 429);

  // 12. Secondary instance: restricted CORS_ORIGINS, disabled ADMIN_TOKEN, and ALLOWED_SLUGS
  const restrictedUrl = "http://127.0.0.1:18788";
  procRestricted = startServer({
    PORT: "18788",
    DB_PATH: ":memory:",
    CORS_ORIGINS: "https://animasomni.cn",
    ADMIN_TOKEN: "",
    ALLOWED_SLUGS: "allowed-post",
  });
  await waitReady(restrictedUrl);

  const disabledAdminGet = await fetch(`${restrictedUrl}/api/admin/guestbook`);
  assert.equal(disabledAdminGet.status, 403);
  const disabledAdminDel = await fetch(`${restrictedUrl}/api/guestbook/welcome-animasomni`, {
    method: "DELETE",
  });
  assert.equal(disabledAdminDel.status, 403);

  const allowedCorsGet = await fetch(`${restrictedUrl}/api/guestbook`, {
    headers: { Origin: "https://animasomni.cn" },
  });
  assert.equal(allowedCorsGet.status, 200);
  assert.equal(allowedCorsGet.headers.get("access-control-allow-origin"), "https://animasomni.cn");

  const deniedCorsGet = await fetch(`${restrictedUrl}/api/guestbook`, {
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(deniedCorsGet.status, 200);
  assert.equal(deniedCorsGet.headers.get("access-control-allow-origin"), null);

  const deniedCorsOptions = await fetch(`${restrictedUrl}/api/guestbook`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(deniedCorsOptions.status, 204);
  assert.equal(deniedCorsOptions.headers.get("access-control-allow-origin"), null);

  const csrfBlockedPost = await fetch(`${restrictedUrl}/api/guestbook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://evil.example",
    },
    body: JSON.stringify({ content: "跨站请求应被拦截" }),
  });
  assert.equal(csrfBlockedPost.status, 403);
  assert.equal(csrfBlockedPost.headers.get("access-control-allow-origin"), null);

  const allowedOriginPost = await fetch(`${restrictedUrl}/api/guestbook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://animasomni.cn",
    },
    body: JSON.stringify({ content: "允许域名发帖" }),
  });
  assert.equal(allowedOriginPost.status, 201);
  assert.equal(
    allowedOriginPost.headers.get("access-control-allow-origin"),
    "https://animasomni.cn"
  );

  const disallowedSlugRes = await fetch(`${restrictedUrl}/api/posts/not-in-allowlist/view`, {
    method: "POST",
  });
  assert.equal(disallowedSlugRes.status, 404);
  const allowedSlugRes = await fetch(`${restrictedUrl}/api/posts/allowed-post/view`, {
    method: "POST",
  });
  assert.equal(allowedSlugRes.status, 200);

  console.log(
    "✓ Guestbook & post-metrics server passed all persistence, privacy, rate-limit, admin, security, and WAL concurrency tests"
  );
} finally {
  proc.kill("SIGTERM");
  procRestricted?.kill("SIGTERM");
  rmSync(workDir, { recursive: true, force: true });
}
