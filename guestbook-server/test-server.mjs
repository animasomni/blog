#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), "animasomni-gb-test-"));
const dbPath = join(workDir, "guestbook.db");
const port = 18787;
const baseUrl = `http://127.0.0.1:${port}`;
const adminToken = "test-secret-token-123";

function startServer() {
  return spawn(process.execPath, [join(here, "server.mjs")], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DB_PATH: dbPath,
      ADMIN_TOKEN: adminToken,
      RATE_LIMIT_MAX: "2",
      RATE_LIMIT_WINDOW_MS: "60000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitReady() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // Wait for server bind
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("guestbook server failed to start in time");
}

let proc = startServer();
try {
  await waitReady();

  // 1. Health & initial seeded welcome note
  const health = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.count, 1);

  const initial = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(initial.length, 1);
  assert.equal(initial[0].pinned, true);

  // 2. Reject empty / oversized content
  const badRes = await fetch(`${baseUrl}/api/guestbook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: "   " }),
  });
  assert.equal(badRes.status, 400);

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

  const afterDel = await (await fetch(`${baseUrl}/api/guestbook`)).json();
  assert.equal(afterDel.length, 2);
  assert.ok(!afterDel.some((n) => n.id === created.id));

  console.log("✓ Guestbook Docker server passed all persistence, privacy, rate-limit, and admin tests");
} finally {
  proc.kill("SIGTERM");
  rmSync(workDir, { recursive: true, force: true });
}
