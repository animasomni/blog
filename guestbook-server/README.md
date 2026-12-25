# animasomni 星海留言板 · 轻量 Docker 持久化服务

零外部依赖（基于 Node 24 内置 `node:sqlite` + `node:http`），无需 `npm install`，单容器常驻内存约 30 MB，适合直接部署在国内服务器。

## 1. 服务器一键启动

把本目录 `guestbook-server/` 传到国内服务器后执行：

```bash
cd guestbook-server
# 建议先编辑 docker-compose.yml，填入 ADMIN_TOKEN 和你的博客域名 CORS_ORIGINS
docker compose up -d --build
```

验证服务状态：

```bash
curl http://127.0.0.1:8787/health
```

数据持久化保存在 `./data/guestbook.db`（WAL 模式），容器重建或升级不会丢数据。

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
