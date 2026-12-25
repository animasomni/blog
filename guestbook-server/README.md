# animasomni 星海留言板 · 轻量 Docker 持久化服务

零外部依赖（基于 Node 24 内置 `node:sqlite` + `node:http`），单容器常驻内存约 30 MB，已通过 GitHub Actions 自动构建并发布至 `ghcr.io/animasomni/blog-guestbook:latest`（支持 `linux/amd64` 与 `linux/arm64`）。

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

把 [nginx.conf.example](./nginx.conf.example) 里的 `location /api/guestbook` 片段加入你域名对应的 Nginx 配置并 `nginx -s reload`。

## 3. 博客前端接入

二选一：
- **方式一（推荐）**：在博客根目录创建 `.env` 文件，写入：
  ```bash
  PUBLIC_GUESTBOOK_API=https://你的域名.cn/api/guestbook
  ```
- **方式二**：直接修改 `src/config/guestbook.ts` 里的 `apiUrl`。

然后重新执行 `npm run build` 发布静态站即可。

## 4. 管理删除垃圾留言（软删除）

在 `docker-compose.yml` 设置 `ADMIN_TOKEN` 后，可用 `curl` 按留言 `id` 隐藏垃圾留言：

```bash
curl -X DELETE "https://你的域名.cn/api/guestbook/<留言ID>" \
  -H "Authorization: Bearer <你的ADMIN_TOKEN>"
```
