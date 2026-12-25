#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const rawArg = process.argv.slice(2).join("-").trim();
if (!rawArg) {
  console.error("Usage: npm run new-post <slug-or-title>");
  process.exit(1);
}

const slug = rawArg
  .toLowerCase()
  .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
  .replace(/^-+|-+$/g, "");

if (!slug) {
  console.error("Invalid post slug.");
  process.exit(1);
}

const postsDir = resolve(process.cwd(), "src/content/posts");
mkdirSync(postsDir, { recursive: true });

const filePath = join(postsDir, `${slug}.md`);
if (existsSync(filePath)) {
  console.error(`Post already exists: ${filePath}`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const template = `---
title: "${rawArg}"
published: ${today}
description: ""
category: "notes"
tags: ["开发"]
draft: false
pinned: false
---

在这里开始撰写你的文章内容。
`;

writeFileSync(filePath, template, "utf8");
console.log(`Created: ${filePath}`);
