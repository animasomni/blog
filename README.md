# animasomni

> 代码落于毫秒，想象浮于星海。

基于 **Astro 7 + Vite 8 (Rolldown) + Tailwind CSS v4 + TypeScript 6** 构建的极速个人博客，保留原有 `/posts/<slug>/` 文章路径，兼顾桌面端 3D 空间交互与移动端流畅阅读体验；已配置 GitHub Actions 自动打包多架构 Docker 镜像到 **GitHub Container Registry (GHCR)**，服务器一条命令开箱即用。

## 特性

- **极致打开速度**：纯静态 HTML 直出（SSG），零外部 CDN 阻塞，按路由自动拆包（首页 JS 约 49 KB，留言板按需加载），内置悬停预取与 Astro View Transitions 无缝切页。
- **超新星核 3D 粒子引擎**：零依赖 60fps Canvas 2D Additive 辉光二十面体粒子晶格，支持拖拽 3D 旋转、长按释放脉冲冲击波，阅读文章时自动低干扰淡化。
- **3D Z 轴空间舞台 & 全息交互**：桌面端首页四幕沿 Z 轴排布（支持滚轮、方向键与右侧景深导轨切幕，切幕联动粒子纵深跃迁），搭配逐字入场标题、鼠标视差、层间景深浮尘与 3D 卡片浅弧展台；移动端（`<= 900px`）自动退化为原生流畅纵滚。
- **双栏黑胶音乐台**：顶栏「歌单」入口 + 左下角悬浮播放胶囊，支持网易云歌单直连（Meting API 多节点容灾 + 本地音频兜底）、实时滚动歌词与跨页无缝续播。
- **星海便签留言板（SQLite 持久化）**：位于 `/about/#guestbook`，支持便签墙 / 列表双视图、鼠标与触屏自由拖拽、方向键微调、一键整理与 7 色贴纸写留言；自带零依赖 Node 24 + SQLite 轻量服务，常驻内存 ~30 MB。
- **完整博客能力**：分类 / 标签 / 关键词实时筛选、`⌘K` 站内搜索、Shiki 双主题代码高亮 + 一键复制、桌面吸顶/移动折叠目录、暗色/亮色主题切换、友链与 GitHub 主页入口（`/links/`）、`RSS` 与 `Sitemap`。

---

## 一键部署（开箱即用 · Docker）

每次推送到 `main` 分支（或打 `v*` 标签），GitHub Actions 会自动构建 `linux/amd64` 与 `linux/arm64` 双架构镜像并发布到 GHCR：

| 镜像地址 | 作用 | 体积 / 内存 |
| :--- | :--- | :--- |
| `ghcr.io/animasomni/blog:latest` | 编译好的静态博客 + Nginx（内置 `/api/guestbook` 同域反代） | 镜像 ~20 MB / 内存 ~10 MB |
| `ghcr.io/animasomni/blog-guestbook:latest` | 零依赖 Node 24 + SQLite 留言板持久化 API 服务 | 镜像 ~50 MB / 内存 ~30 MB |

> **首次部署提示**：GitHub Actions 首次推送镜像后，如果服务器执行 `docker compose pull` 提示 `denied`，请打开 GitHub 仓库右侧 **Packages** → 点进 `blog` 和 `blog-guestbook` → **Package settings → Change visibility** 改为 **Public**，之后任何服务器都可以免登录直接拉取。

### 方式一：全站一键起飞（博客 + 留言板持久化，推荐）

服务器只需安装 Docker，**不需要克隆源码、不需要 Node、不需要配置跨域**。

1. 在服务器创建目录并拉取编排文件（或直接复制仓库根目录的 [docker-compose.yml](./docker-compose.yml)）：

```bash
mkdir -p ~/animasomni-blog && cd ~/animasomni-blog
curl -fsSL https://raw.githubusercontent.com/animasomni/blog/main/docker-compose.yml -o docker-compose.yml
```

2. （可选）创建 `.env` 自定义端口与管理员删帖口令：

```bash
cat <<'EOF' > .env
BLOG_PORT=8080
ADMIN_TOKEN=换成你的随机强口令
EOF
```

3. 启动服务：

```bash
docker compose up -d
```

打开 `http://你的服务器IP:8080` 即可访问博客，`/about/#guestbook` 留言板已自动走同域 `/api/guestbook` 持久化到 `./data/guestbook.db`。

#### 环境变量说明

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `BLOG_PORT` | `8080` | 宿主机暴露端口（若宿主机未装 Nginx 可直接设为 `80`） |
| `ADMIN_TOKEN` | 空（关闭删除） | 管理删帖口令，用于 `DELETE /api/guestbook/:id` 软删垃圾留言 |
| `CORS_ORIGINS` | `*` | 允许跨域的来源域名，多个用英文逗号隔开（同域反代无需修改） |
| `RATE_LIMIT_MAX` | `5` | 单 IP 在限流窗口内最多发布留言条数 |
| `RATE_LIMIT_WINDOW_MS` | `600000` | 限流时间窗口（毫秒，默认 10 分钟） |

#### 宿主机 Nginx 配置 HTTPS（推荐）

在宿主机域名对应的 Nginx `server` 块中反代到本地 `8080` 即可（保留 `X-Real-IP` 和 `X-Forwarded-For` 让留言限流准确识别访客真实 IP）：

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

#### 后续更新博客内容（零停机升级）

本地写完新文章并 `git push origin main` 后，等待 GitHub Actions 完成镜像打包，在服务器执行：

```bash
docker compose pull && docker compose up -d
```

数据文件位于 `./data/guestbook.db`（SQLite WAL 模式），升级或重建容器不会丢失任何留言。

---

### 方式二：前端静态托管 + 单独部署留言板容器

如果你希望把博客静态文件（`dist/`）托管在 GitHub Pages / 宿主机 Nginx，只在自己的国内服务器单独跑留言板接口：

1. 服务器只部署 [guestbook-server/docker-compose.yml](./guestbook-server/docker-compose.yml)（直接拉取 `ghcr.io/animasomni/blog-guestbook:latest`），并用 [guestbook-server/nginx.conf.example](./guestbook-server/nginx.conf.example) 为 `/api/guestbook` 配好 HTTPS 反代。
2. 在博客根目录创建 `.env` 指向你的留言接口域名：
   ```bash
   PUBLIC_GUESTBOOK_API=https://你的域名.cn/api/guestbook
   ```
3. 执行 `npm run build` 并将 `dist/` 上传到静态托管平台即可。

---

### 管理留言与数据备份

- **软删除垃圾留言**（需已设置 `ADMIN_TOKEN`）：
  ```bash
  curl -X DELETE "https://你的域名.cn/api/guestbook/<留言ID>" \
    -H "Authorization: Bearer <你的ADMIN_TOKEN>"
  ```
- **查看健康状态与留言数**：
  ```bash
  docker exec animasomni-guestbook wget -qO- http://127.0.0.1:8787/health
  ```
- **备份数据**：直接定时备份宿主机 `./data/` 目录（含 `guestbook.db`）即可。

---

## 本地开发与常用命令

```bash
npm install                              # 安装依赖
npm run dev                              # 启动本地开发服务器 (http://localhost:4321)
npm run build                            # 静态构建至 dist/
npm run preview                          # 本地预览构建产物
npm run check                            # TypeScript 与 Astro 模板检查
npm run verify                           # 校验构建产物、品牌统一、路由与体积预算
npm run new-post my-slug                 # 快速创建新文章 Markdown 模板
node guestbook-server/test-server.mjs    # 运行留言板服务端集成测试
```

## 目录结构

```text
├── .github/workflows/
│   └── docker-publish.yml      # GitHub Actions 自动构建并推送双架构镜像至 GHCR
├── docker/nginx.conf           # 博客容器内置 Nginx 配置（静态缓存 + /api/guestbook 反代）
├── Dockerfile                  # 博客多阶段构建 Dockerfile（Astro 静态构建 + Nginx）
├── docker-compose.yml          # 全站一键开箱即用编排文件（博客 + SQLite 留言板）
├── guestbook-server/           # 零依赖 Node 24 + SQLite 留言板服务、Dockerfile 与集成测试
├── scripts/                    # 新文章生成脚本 & 静态产物自动校验脚本
└── src/
    ├── config/
    │   ├── site.ts             # 站点信息、animasomni 资料、友链与里程碑
    │   ├── music.ts            # 网易云歌单 Meting API 与本地兜底音源配置
    │   └── guestbook.ts        # 留言板配置、便签配色、贴纸与默认示例便签
    ├── content/posts/          # Markdown 文章目录
    ├── scripts/
    │   ├── singularity.ts      # 零依赖 60fps 超新星核 3D 粒子引擎
    │   ├── stage.ts            # 首页四幕 3D Z 轴空间切幕与视差相机
    │   ├── musicPlayer.ts      # 持久化音乐台与歌词同步控制器
    │   └── guestbook.ts        # 可拖拽便签墙、键盘微调与远端 API 同步
    ├── components/             # 顶栏、页脚、粒子画布、搜索、目录、音乐台、留言板等
    ├── layouts/                # 全局布局（View Transitions、滚屏动效、代码块增强）
    ├── pages/                  # 首页、归档、友链、关于与留言、文章详情、RSS、搜索索引、404
    ├── styles/global.css       # 暗黑/亮色设计系统、3D 舞台、便签墙与双端响应式样式
    └── utils/posts.ts          # 文章排序、字数与阅读时长统计、相关推荐
```
