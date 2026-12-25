#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const distDir = resolve(process.cwd(), "dist");
assert.ok(existsSync(distDir), "dist/ directory must exist. Run `npm run build` first.");

const requiredFiles = [
  "index.html",
  "archive/index.html",
  "lab/index.html",
  "links/index.html",
  "about/index.html",
  "404.html",
  "posts/subagent-collaboration/index.html",
  "posts/agent-llm-skill-mcp/index.html",
  "posts/timefold-solver/index.html",
  "posts/back-pruning/index.html",
  "posts/mysql-temp-table/index.html",
  "posts/docker-start/index.html",
  "rss.xml",
  "sitemap-index.xml",
  "search-index.json",
  "robots.txt",
  "og/site.svg",
  "og/lab.svg",
  "og/posts/subagent-collaboration.svg",
  "og/posts/agent-llm-skill-mcp.svg",
  "og/posts/timefold-solver.svg",
  "og/posts/back-pruning.svg",
  "og/posts/mysql-temp-table.svg",
  "og/posts/docker-start.svg",
  "favicon.svg",
  "assets/music/使一颗心免于哀伤-哼唱.mp3",
  "assets/music/cover/109951169585655912.webp",
];

for (const rel of requiredFiles) {
  assert.ok(existsSync(join(distDir, rel)), `Missing expected build artifact: dist/${rel}`);
}

const homeHtml = readFileSync(join(distDir, "index.html"), "utf8");
assert.ok(homeHtml.includes("viewport-fit=cover"), "Mobile viewport-fit=cover meta missing");
assert.ok(homeHtml.includes('id="menu-toggle"'), "Mobile drawer menu toggle missing");
assert.ok(homeHtml.includes('id="singularity-canvas"'), "3D Singularity canvas missing");
assert.ok(homeHtml.includes("https://github.com/animasomni"), "GitHub link missing on home page");
assert.ok(
  !/<(?:script|link)[^>]+(?:fonts\.googleapis|cdn\.jsdelivr|unpkg\.com)/i.test(homeHtml),
  "Unexpected external CDN asset found in index.html"
);

// Verify unified animasomni branding with zero leftover old names across key HTML pages
for (const rel of ["index.html", "archive/index.html", "lab/index.html", "links/index.html", "about/index.html"]) {
  const html = readFileSync(join(distDir, rel), "utf8");
  assert.ok(!/dreamscape/i.test(html), `Leftover old brand 'dreamscape' found in dist/${rel}`);
  assert.ok(!/ning348/i.test(html), `Leftover old domain 'ning348' found in dist/${rel}`);
  assert.ok(!/>\s*Ning\s*</.test(html), `Leftover old author 'Ning' found in dist/${rel}`);
}

const labHtml = readFileSync(join(distDir, "lab/index.html"), "utf8");
assert.ok(labHtml.includes('id="panel-solver"') && labHtml.includes('id="panel-mysql"') && labHtml.includes('id="panel-nova"'), "Lab panels missing on /lab/");
assert.ok(labHtml.includes("/og/lab.svg"), "Lab OG image missing on /lab/");
assert.ok(labHtml.includes("CollectionPage"), "Lab CollectionPage JSON-LD missing on /lab/");
assert.ok(
  !/<(?:script|link)[^>]+(?:fonts\.googleapis|cdn\.jsdelivr|unpkg\.com)/i.test(labHtml),
  "Unexpected external CDN asset found in lab/index.html"
);

const labOgSvg = readFileSync(join(distDir, "og/lab.svg"), "utf8");
assert.ok(labOgSvg.includes("<svg ") && labOgSvg.includes("animasomni"), "Invalid lab OG SVG");

const linksHtml = readFileSync(join(distDir, "links/index.html"), "utf8");
assert.ok(linksHtml.includes("https://github.com/animasomni"), "GitHub link missing on /links/");

const aboutHtml = readFileSync(join(distDir, "about/index.html"), "utf8");
assert.ok(aboutHtml.includes('id="guestbook"') && aboutHtml.includes('id="gb-board"'), "Sticky-note guestbook missing on /about/");

const postHtml = readFileSync(join(distDir, "posts/timefold-solver/index.html"), "utf8");
assert.ok(homeHtml.includes('data-field="nova"'), "Home must stay locked to nova mode");
assert.ok(!homeHtml.includes("data-shape-btn"), "Shape switcher buttons must be removed");
assert.ok(!homeHtml.includes('id="motion-toggle"'), "Unused FX ON toggle must be removed");
assert.ok(!homeHtml.includes("Latest notes.") && !homeHtml.includes("Core domains."), "English section titles must be translated to Chinese");
assert.ok(homeHtml.includes('id="nav-music-trigger"'), "Navbar music trigger missing");
assert.ok(homeHtml.includes('id="spatial-stage"'), "3D spatial stage missing on home page");
assert.ok(!homeHtml.includes("status-pill") && !homeHtml.includes("marquee-track"), "Removed hero status pill / marquee must stay gone");
assert.ok(homeHtml.includes("你好，我是 animasomni"), "Personalized Hero greeting missing");
assert.ok(homeHtml.includes('id="music-dock"'), "Floating music player missing");
assert.ok(homeHtml.includes('id="page-scroll-bar"'), "Global scroll progress bar missing");
assert.ok(aboutHtml.includes('data-reveal='), "Scroll reveal markers missing");
assert.ok(homeHtml.includes('application/ld+json'), "JSON-LD missing on home page");
assert.ok(homeHtml.includes('/og/site.svg'), "Site OG image missing on home page");
assert.ok(homeHtml.includes('AI 工程与多 Agent 协作'), "4th AI domain card missing on home page");
assert.ok(aboutHtml.includes('data-gb-admin-open'), "Guestbook admin trigger missing on /about/");
assert.ok(aboutHtml.includes('application/ld+json'), "Person JSON-LD missing on /about/");
assert.ok(postHtml.includes("Timefold Solver"), "Migrated post title missing");
assert.ok(postHtml.includes('/og/posts/timefold-solver.svg'), "Post OG image missing on article page");
assert.ok(postHtml.includes('application/ld+json'), "BlogPosting JSON-LD missing on article page");
assert.ok(postHtml.includes('data-post-engagement'), "PostEngagement bar missing on article page");
assert.ok(postHtml.includes('id="toc-mobile"'), "Mobile collapsible TOC missing");
assert.ok(postHtml.includes("animasomni"), "Author animasomni missing on post page");

const aiPostHtml = readFileSync(join(distDir, "posts/agent-llm-skill-mcp/index.html"), "utf8");
assert.ok(aiPostHtml.includes('class="arch-diagram"'), "Inline SVG architecture diagram missing in agent-llm-skill-mcp");
const subagentPostHtml = readFileSync(join(distDir, "posts/subagent-collaboration/index.html"), "utf8");
assert.ok(subagentPostHtml.includes('class="arch-diagram"'), "Inline SVG architecture diagram missing in subagent-collaboration");

const notFoundHtml = readFileSync(join(distDir, "404.html"), "utf8");
assert.ok(notFoundHtml.includes('name="robots" content="noindex"'), "404 page must emit noindex meta");
assert.ok(!notFoundHtml.includes('rel="canonical"'), "404 page must omit canonical link");

const siteOgSvg = readFileSync(join(distDir, "og/site.svg"), "utf8");
assert.ok(siteOgSvg.includes("<svg ") && siteOgSvg.includes("animasomni"), "Invalid site OG SVG");
const postOgSvg = readFileSync(join(distDir, "og/posts/subagent-collaboration.svg"), "utf8");
assert.ok(postOgSvg.includes("<svg ") && postOgSvg.includes("Agent"), "Invalid post OG SVG");

const searchIndex = JSON.parse(readFileSync(join(distDir, "search-index.json"), "utf8"));
assert.equal(searchIndex.length, 6, "Expected 6 posts in search-index.json");
const expectedSlugs = [
  "subagent-collaboration",
  "agent-llm-skill-mcp",
  "timefold-solver",
  "back-pruning",
  "mysql-temp-table",
  "docker-start",
];
for (const slug of expectedSlugs) {
  assert.ok(
    searchIndex.some((item) => item.slug === slug),
    `Missing migrated post slug in search-index.json: ${slug}`
  );
}

const rssXml = readFileSync(join(distDir, "rss.xml"), "utf8");
assert.ok(rssXml.includes("<rss"), "rss.xml is not valid RSS");
assert.ok(rssXml.includes("Timefold Solver"), "rss.xml missing migrated article");

const astroAssetsDir = join(distDir, "_astro");
const jsFiles = readdirSync(astroAssetsDir).filter((f) => f.endsWith(".js"));
const isLabChunk = (f) => /^(?:lab\.astro|solverLab|mysqlLab|novaLab)/.test(f);

const coreJsBytes = jsFiles
  .filter((f) => !isLabChunk(f))
  .reduce((sum, f) => sum + statSync(join(astroAssetsDir, f)).size, 0);
const labJsFiles = jsFiles.filter(isLabChunk);
const labJsBytes = labJsFiles.reduce((sum, f) => sum + statSync(join(astroAssetsDir, f)).size, 0);

assert.ok(
  coreJsBytes < 80 * 1024,
  `Core blog client JS bundle too large: ${(coreJsBytes / 1024).toFixed(1)} KB`
);
assert.ok(labJsFiles.length >= 4, "Expected route-scoped lazy chunks for /lab/ and all 3 sandboxes");
assert.ok(
  labJsBytes < 60 * 1024,
  `Lab lazy JS bundle too large: ${(labJsBytes / 1024).toFixed(1)} KB`
);
for (const f of labJsFiles) {
  const size = statSync(join(astroAssetsDir, f)).size;
  assert.ok(size < 22 * 1024, `Individual lab chunk too large (${f}): ${(size / 1024).toFixed(1)} KB`);
}

// Guarantee zero lab chunks leak onto non-lab blog pages
for (const rel of ["index.html", "archive/index.html", "links/index.html", "about/index.html", "posts/timefold-solver/index.html"]) {
  const html = readFileSync(join(distDir, rel), "utf8");
  for (const lf of labJsFiles) {
    assert.ok(!html.includes(lf), `Lab chunk ${lf} must not be loaded by dist/${rel}`);
  }
}

console.log(
  `✓ Verified ${requiredFiles.length} routes/artifacts, unified animasomni brand, GitHub links, mobile markup, zero external CDN, core JS = ${(
    coreJsBytes / 1024
  ).toFixed(1)} KB, lab lazy JS = ${(labJsBytes / 1024).toFixed(1)} KB (${labJsFiles.length} chunks)`
);
