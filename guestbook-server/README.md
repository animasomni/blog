# animasomni 博客后端 · 轻量 Docker 持久化服务

零外部依赖（基于 Node 24 内置 `node:sqlite` + `node:http`），提供星海留言板、文章阅读量/点赞统计以及后台管理与备份导出能力。单容器常驻内存约 30 MB，已通过 GitHub Actions 自动构建并发布至 `ghcr.io/animasomni/blog-guestbook:latest`（支持 `linux/amd64` 与 `linux/arm64`）。

## 1. 服务器一键启动（拉取 GHCR 预构建镜像）

编辑 [docker-compose.yml](./docker-compose.yml) 填入 `ADMIN_TOKEN` 与 `CORS_ORIGINS`（博客域名）后执行：

```bash
cd guestbook-server
docker compose up -d
```

验证服务状态：

```bash
curl http://127.0.0.1:8787/health
```

数据持久化保存在 `./data/guestbook.db`（SQLite WAL 模式），容器重建或升级不会丢数据。

> 如果需要连博客前端一起一键部署，请直接使用仓库根目录的 [docker-compose.yml](../docker-compose.yml)。

## 2. Nginx 反代（配置 HTTPS）

把 [nginx.conf.example](./nginx.conf.example) 里的 `location ^~ /api/` 片段与安全响应头加入你域名对应的 Nginx 配置并 `nginx -s reload`（统一反代 `/api/guestbook`、`/api/posts/` 与 `/api/admin/`）。

## 3. 博客前端接入

二选一：
- **方式一（推荐）**：在博客根目录创建 `.env` 文件，写入：
  ```bash
  PUBLIC_GUESTBOOK_API=https://你的域名.cn/api/guestbook
  ```
- **方式二**：直接修改 `src/config/guestbook.ts` 里的 `apiUrl`。

然后重新执行 `npm run build` 发布静态站即可。

## 4. API 一览

### 健康检查与留言板
- `GET /health`：返回 `{ ok: true, count, posts }`。
- `GET /api/guestbook`：获取公开便签列表（按置顶、时间倒序，最多 200 条）。
- `POST /api/guestbook`：发布便签（单 IP 默认 10 分钟最多 5 条；携带非空 `website` 蜜罐字段直接拒绝）。

### 文章阅读量与点赞（`slug` 需匹配 `/^[a-z0-9][a-z0-9-]{0,79}$/`）
- `GET /api/posts/stats`：批量返回 `{ [slug]: { views, likes } }`（默认最多 200 篇，可通过 `MAX_POST_STATS` 调整）。
- `GET /api/posts/:slug/stats`：返回 `{ slug, views, likes, liked }`。
- `POST /api/posts/:slug/view`：记录阅读（同一 `(slug, ip_hash)` 30 分钟内滑窗去重），返回最新统计。
- `POST /api/posts/:slug/like`：SQLite 事务原子切换点赞状态，返回最新统计（独立限流桶，不占用留言配额）。

### 管理接口（需配置 `ADMIN_TOKEN` 并携带 `Authorization: Bearer <TOKEN>`；单 IP 10 分钟内连续失败 10 次、全局累计失败 30 次均触发 429）
- `GET /api/admin/guestbook`：返回 `{ summary: { active, deleted, pinned, totalViews, totalLikes }, notes }`（含软删除记录与私密邮箱，最多 500 条）。
- `PATCH /api/guestbook/:id`：置顶/取消置顶或恢复软删除留言，请求体 `{ pinned?: boolean, restore?: boolean }`（需 `Content-Type: application/json`）。
- `DELETE /api/guestbook/:id`：软删除指定留言。
- `GET /api/admin/export`：下载 JSON 备份（`animasomni-backup-YYYY-MM-DD.json`，最多 2000 条留言与 500 篇统计）。

```bash
# 置顶或恢复留言
curl -X PATCH "https://你的域名.cn/api/guestbook/<留言ID>" \
  -H "Authorization: Bearer <你的ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"pinned":true,"restore":true}'

# 软删除留言
curl -X DELETE "https://你的域名.cn/api/guestbook/<留言ID>" \
  -H "Authorization: Bearer <你的ADMIN_TOKEN>"

# 导出 JSON 备份
curl -OJ "https://你的域名.cn/api/admin/export" \
  -H "Authorization: Bearer <你的ADMIN_TOKEN>"
```

## 5. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | 监听端口与地址 |
| `DB_PATH` | `./data/guestbook.db` | SQLite 文件路径（`:memory:` 仅用于测试） |
| `ADMIN_TOKEN` | 空（关闭管理接口） | 后台管理口令（使用 SHA-256 常量时间比对） |
| `CORS_ORIGINS` | `*` | 允许的来源域名（逗号分隔）；配置具体域名后同时校验写请求的 `Origin` |
| `TRUST_PROXY` | `auto` | 是否信任 `X-Real-IP` / `X-Forwarded-For`：`auto`（仅回环与内网来源）、`true`/`1`、`false`/`0` |
| `IP_SALT` | 默认内置盐值 | 计算 `ip_hash` 的盐值，生产环境建议显式配置随机字符串 |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `5` / `600000` | 留言板单 IP 滑窗限流次数与窗口（毫秒） |
| `METRIC_RATE_MAX` | `120` | 阅读/点赞接口单 IP 每分钟限流次数 |
| `MAX_POST_STATS` | `200` | `post_stats` 表允许记录的最大不同文章数上限 |
| `ALLOWED_SLUGS` | 空（不限） | 可选逗号分隔的文章 `slug` 白名单；配置后未命中白名单的写入返回 `404` |
