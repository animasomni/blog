import domainsConfig from "@config/domains.json";

export interface DomainProfile {
  siteUrl: string;
  title: string;
  brand: string;
  icpNumber: string;
  icpUrl: string;
}

export interface NavItem {
  index: string;
  label: string;
  href: string;
}

export interface DomainCard {
  code: string;
  category: string;
  title: string;
  sub: string;
  summary: string;
  tags: string[];
  accent: "cyan" | "violet" | "rose" | "gold";
}

export interface StackGroup {
  code: string;
  title: string;
  tags: string[];
  note: string;
  accent: "cyan" | "violet" | "rose";
}

export interface Milestone {
  year: string;
  tag: string;
  text: string;
}

export interface FriendLink {
  name: string;
  handle: string;
  desc: string;
  url: string;
  tag: string;
  accent: "cyan" | "violet" | "rose";
}

const profiles: Record<string, DomainProfile> = domainsConfig.profiles;
const profileKey = (
  import.meta.env.SITE_PROFILE ||
  process.env.SITE_PROFILE ||
  domainsConfig.default
).trim();
const activeDomain = profiles[profileKey];
if (!activeDomain) {
  throw new Error(
    `Unknown SITE_PROFILE "${profileKey}". Expected one of: ${Object.keys(profiles).join(", ")}`
  );
}

export const siteConfig = {
  title: activeDomain.title,
  brand: activeDomain.brand,
  subtitle: "代码落于毫秒，想象浮于星海",
  description:
    "animasomni 的个人空间：全栈开发（Java 后端为主），专注复杂调度求解、MySQL 底层机制、Docker 容器、轻快现代前端与 AI 工程实践。",
  siteUrl: activeDomain.siteUrl,
  icp: activeDomain.icpNumber.trim()
    ? { number: activeDomain.icpNumber.trim(), url: activeDomain.icpUrl }
    : null,
  lang: "zh-CN",
  established: 2022,
  author: {
    name: "animasomni",
    handle: "animasomni",
    githubUrl: "https://github.com/animasomni",
    monogram: "A",
    role: "全栈开发工程师 · Java 核心",
    bio: "全栈开发者（后端 Java 为主）· 偏爱新而快的工程与干净锋利的界面",
    intro: [
      "你好，我是 **animasomni**，一名以 **Java 后端为主力的全栈开发者**。平时既写高可靠后端服务、运筹优化与调度求解器（Timefold Solver / OR-Tools），也喜欢亲手打磨快、轻、有质感的现代前端（Vue / Astro / TypeScript）。",
      "我习惯追问底层为什么这样设计：从回溯剪枝与 JVM 毫秒级分数计算，到 MySQL 临时表生命周期与 Docker 容器网络编排；同时也持续关注 AI 工程工作流与研发提效，反感一切过度封装与臃肿堆砌。",
      "这里沉淀着我真正踩过的坑、拆解过的性能红线，以及偶尔的视觉与交互实验。欢迎逛逛我的 GitHub，若某篇笔记恰好帮你在排查或选型时省下时间，便是它最大的价值。",
    ],
    colophon: {
      label: "站点架构 · 极速重构",
      text: "告别臃肿模板，全新基于 Astro 7 + Vite 8 (Rolldown) + Tailwind CSS v4 独立搭建；内置零外部依赖的 60fps 超新星核 3D 粒子引擎与全息交互，无外部 CDN 阻塞，电脑与手机端均能瞬间打开。",
    },
  },
  license: {
    name: "CC BY-NC-SA 4.0",
    url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  },
  socials: [
    {
      label: "GitHub",
      value: "github.com/animasomni",
      href: "https://github.com/animasomni",
    },
    {
      label: "RSS",
      value: "/rss.xml",
      href: "/rss.xml",
    },
  ],
  nav: [
    { index: "01", label: "首页", href: "/" },
    { index: "02", label: "文章", href: "/archive/" },
    { index: "03", label: "实验室", href: "/lab/" },
    { index: "04", label: "友链", href: "/links/" },
    { index: "05", label: "关于", href: "/about/" },
    { index: "06", label: "留言", href: "/about/#guestbook" },
  ] satisfies NavItem[],
  hero: {
    line1: "代码落于毫秒，",
    line2: "想象浮于星海。",
    caption:
      "你好，我是 animasomni，一名全栈开发者，主力 Java 后端与复杂调度求解；前端偏爱轻快锋利的现代 Web，日常也折腾数据库内核、容器架构与 AI 工程提效。拒绝臃肿，只留经得起推敲的代码与笔记。",
  },
  domains: [
    {
      code: "领域 01",
      category: "java",
      title: "算法与运筹求解",
      sub: "运筹调度与搜索剪枝",
      summary:
        "从手写 DFS 剪枝到 Timefold Solver / OR-Tools 工业级约束调度，在 NP-Hard 组合爆炸里压榨毫秒级响应。",
      tags: ["Java", "Timefold Solver", "OR-Tools", "DFS 剪枝"],
      accent: "cyan",
    },
    {
      code: "领域 02",
      category: "mysql",
      title: "数据库底层机制",
      sub: "存储引擎与临时表解析",
      summary:
        "剖析 MySQL 会话级与事务级临时表生命周期、内存/磁盘退化阈值，以及连接池与主从复制边界。",
      tags: ["MySQL", "InnoDB", "临时表", "SQL 调优"],
      accent: "violet",
    },
    {
      code: "领域 03",
      category: "docker",
      title: "容器与基础设施",
      sub: "镜像分层与服务编排",
      summary:
        "深入 UnionFS 镜像分层、数据卷挂载、自定义桥接网络与 Docker Compose 多服务编排实践。",
      tags: ["Docker", "UnionFS", "Dockerfile", "Compose"],
      accent: "rose",
    },
    {
      code: "领域 04",
      category: "ai",
      title: "AI 工程与多 Agent 协作",
      sub: "四层架构与多角色协同",
      summary:
        "拆解 LLM、Agent、MCP 与 Skill 的职责边界，落地六角色 Subagent 协作流水线与编程模型选型实践。",
      tags: ["Agent", "MCP", "Skill", "Subagent"],
      accent: "gold",
    },
  ] satisfies DomainCard[],
  stackGroups: [
    {
      code: "01",
      title: "后端架构与调度求解",
      tags: ["Java", "Timefold Solver", "OR-Tools", "回溯剪枝"],
      note: "主力生产栈。专注排班/路径等复杂约束建模、JVM 低 GC 分数计算优化与启发式算法选型。",
      accent: "cyan",
    },
    {
      code: "02",
      title: "数据库内核与性能",
      tags: ["MySQL", "InnoDB", "临时表", "索引优化"],
      note: "关注执行计划、会话/事务作用域差异与连接池复用隐患，写出可预期的高性能 SQL。",
      accent: "violet",
    },
    {
      code: "03",
      title: "容器化与云原生工具",
      tags: ["Docker", "Linux", "Compose", "Cloudflare"],
      note: "用镜像分层复用、自定义网络和轻量脚本打造可复现的研发与部署环境。",
      accent: "rose",
    },
    {
      code: "04",
      title: "现代前端与 AI 提效工具链",
      tags: ["Vue", "Astro 7", "TypeScript", "AI 工作流"],
      note: "前端追求极致首屏速度与流畅交互，日常打磨 AI 编程工作流与极简效率工具，拒绝冗余堆砌。",
      accent: "cyan",
    },
  ] satisfies StackGroup[],
  milestones: [
    {
      year: "2022",
      tag: "起航",
      text: "开始系统沉淀技术博客，梳理 Docker 容器核心机制与 MySQL 临时表底层特性。",
    },
    {
      year: "2025",
      tag: "深耕",
      text: "深耕组合优化与调度难题，总结回溯剪枝、启发式算法与运筹求解器选型方法论。",
    },
    {
      year: "2026",
      tag: "重构",
      text: "实战落地 Timefold Solver 并攻克 BigDecimal 性能瓶颈；用 Astro 7 + 超新星核 3D 引擎独立重构 animasomni 主站。",
    },
  ] satisfies Milestone[],
  friends: [
    {
      name: "animasomni · GitHub",
      handle: "@animasomni",
      desc: "我的 GitHub 主页，记录日常代码与开源探索。",
      url: "https://github.com/animasomni",
      tag: "开源主页",
      accent: "cyan",
    },
    {
      name: "Astro",
      handle: "astro.build",
      desc: "以内容为核心的现代 Web 框架，也是驱动本站毫秒级打开的核心引擎。",
      url: "https://astro.build",
      tag: "驱动框架",
      accent: "violet",
    },
    {
      name: "Timefold AI",
      handle: "timefold.ai",
      desc: "现代开源 Java 运筹规划求解器，解决排班、路径规划与复杂资源调度难题。",
      url: "https://timefold.ai",
      tag: "运筹求解",
      accent: "rose",
    },
  ] satisfies FriendLink[],
} as const;
