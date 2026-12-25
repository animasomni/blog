# animasomni

> 代码落于毫秒，想象浮于星海。

基于 **Astro 7 + Vite 8 (Rolldown) + Tailwind CSS v4 + TypeScript 6** 构建的极速个人博客，保留原有 `/posts/<slug>/` 文章路径，兼顾桌面端 3D 空间交互与移动端流畅阅读体验。

## 特性

- **极致打开速度**：纯静态 HTML 直出（SSG），零外部 CDN 阻塞，按路由自动拆包（首页 JS 约 49 KB，留言板按需加载），内置悬停预取与 Astro View Transitions 无缝切页。
- **超新星核 3D 粒子引擎**：零依赖 60fps Canvas 2D Additive 辉光二十面体粒子晶格，支持拖拽 3D 旋转、长按释放脉冲冲击波，阅读文章时自动低干扰淡化。
- **3D Z 轴空间舞台 & 全息交互**：桌面端首页四幕沿 Z 轴排布（支持滚轮、方向键与右侧景深导轨切幕，切幕联动粒子纵深跃迁），搭配逐字入场标题、鼠标视差、层间景深浮尘与 3D 卡片浅弧展台；移动端（`<= 900px`）自动退化为原生流畅纵滚。
- **双栏黑胶音乐台**：顶栏「歌单」入口 + 左下角悬浮播放胶囊，支持网易云歌单直连（Meting API 多节点容灾 + 本地音频兜底）、实时滚动歌词与跨页无缝续播。
- **星海便签留言板（支持自托管持久化）**：位于 `/about/#guestbook`，支持便签墙 / 列表双视图、鼠标与触屏自由拖拽、方向键微调、一键整理与 7 色贴纸写留言；自带零依赖 Docker + SQLite 轻量服务端（`guestbook-server/`），国内服务器直连 ~30 MB 内存即可持久化。
- **完整博客能力**：分类 / 标签 / 关键词实时筛选、`⌘K` 站内搜索、Shiki 双主题代码高亮 + 一键复制、桌面吸顶/移动折叠目录、暗色/亮色主题切换、友链与 GitHub 主页入口（`/links/`）、`RSS` 与 `Sitemap`。

## 常用命令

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

## 留言板持久化部署（国内服务器 Docker）

默认未配置后端时，留言与拖拽坐标保存在浏览器 `localStorage`；如需全网访客持久化共享：

1. 将 `guestbook-server/` 上传至国内服务器，编辑 `guestbook-server/docker-compose.yml` 设置 `ADMIN_TOKEN`（管理删帖口令）与 `CORS_ORIGINS`（博客域名），启动容器：
   ```bash
   cd guestbook-server && docker compose up -d --build
   ```
2. 按 `guestbook-server/nginx.conf.example` 配置 Nginx HTTPS 反代 `/api/guestbook` 到 `127.0.0.1:8787`。
3. 在博客根目录创建 `.env`（或直接修改 `src/config/guestbook.ts` 的 `apiUrl`）：
   ```bash
   PUBLIC_GUESTBOOK_API=https://你的域名.cn/api/guestbook
   ```
4. 重新执行 `npm run build` 部署静态产物 `dist/`。详细运维与删帖命令见 [guestbook-server/README.md](./guestbook-server/README.md)。

## 目录结构

```text
├── src/
│   ├── config/
│   │   ├── site.ts             # 站点信息、animasomni 资料、友链与里程碑
│   │   ├── music.ts            # 网易云歌单 Meting API 与本地兜底音源配置
│   │   └── guestbook.ts        # 留言板配置、便签配色、贴纸与默认示例便签
│   ├── content/posts/          # Markdown 文章目录
│   ├── scripts/
│   │   ├── singularity.ts      # 零依赖 60fps 超新星核 3D 粒子引擎
│   │   ├── stage.ts            # 首页四幕 3D Z 轴空间切幕与视差相机
│   │   ├── musicPlayer.ts      # 持久化音乐台与歌词同步控制器
│   │   └── guestbook.ts        # 可拖拽便签墙、键盘微调与远端 API 同步
│   ├── components/             # 顶栏、页脚、粒子画布、搜索、目录、音乐台、留言板等
│   ├── layouts/                # 全局布局（View Transitions、滚屏动效、代码块增强）
│   ├── pages/                  # 首页、归档、友链、关于与留言、文章详情、RSS、搜索索引、404
│   ├── styles/global.css       # 暗黑/亮色设计系统、3D 舞台、便签墙与双端响应式样式
│   └── utils/posts.ts          # 文章排序、字数与阅读时长统计、相关推荐
├── guestbook-server/           # 零依赖 Node 24 + SQLite 留言板 Docker 持久化服务
└── scripts/                    # 新文章生成脚本 & 静态产物自动校验脚本
```
