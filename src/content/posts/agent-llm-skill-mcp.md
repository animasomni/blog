---
title: "一文理清大模型、Agent、MCP 与 Skill：AI 工程架构的四层拼图"
published: 2026-05-16
updated: 2026-05-16
description: "从软件工程视角拆解大模型（LLM）、Agent、MCP 与 Skill 四个高频概念的职责边界与协作关系：谁负责推理，谁负责闭环执行，谁负责连接外部系统，谁负责沉淀工作流规范。"
category: "ai"
tags: ["AI", "Agent", "MCP", "Skill"]
author: "animasomni"
---

最近在折腾 AI 编程工作流时，最容易让人概念打架的四个词就是：**大模型（LLM）**、**Agent**、**MCP** 和 **Skill**。网上文章经常把它们混着讲，一会儿说“写个 Agent”，一会儿说“接个 MCP”，一会儿又说“封装成 Skill”。

如果换个后端工程师熟悉的视角来看，它们并不是平级竞品，而是**一套分工清晰的四层架构**：

- **大模型（LLM）**：大脑，负责理解与推理决策；
- **Agent（智能体）**：执行引擎，把大模型包进“思考—行动—观察”的循环里直到把事办完；
- **MCP（Model Context Protocol）**：统一外设接口（就像 JDBC 或 USB-C），把外部工具和真实数据源标准接入；
- **Skill（技能）**：按需加载的领域手册与 SOP，教 Agent 遇到特定任务时该按什么套路、守什么红线去干活。

把这四层拆明白，搭 AI 工作流时就不会再纠结“这个需求该写 Prompt、写 Skill 还是写 MCP”。

## 一、 四层全景图：一次任务里它们怎么配合？

当你在终端或 IDE 里向 AI 下达一个复杂任务时，背后的四层职责与调用闭环大致是这样的：

<figure class="arch-diagram">
  <svg viewBox="0 0 920 520" role="img" aria-label="AI 工程四层架构与调用闭环图：LLM 大脑、Agent 执行闭环、MCP 外部协议连接与 Skill 规范注入" font-family="system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', sans-serif">
    <defs>
      <pattern id="ai4-grid" width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="var(--diag-grid, rgba(167, 139, 250, 0.09))" />
      </pattern>
      <marker id="ai4-arr-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--cyan, #38f6ff)" />
      </marker>
      <marker id="ai4-arr-violet" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--violet, #a78bfa)" />
      </marker>
      <marker id="ai4-arr-rose" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--rose, #f43f8e)" />
      </marker>
      <marker id="ai4-arr-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--gold, #fbbf24)" />
      </marker>
    </defs>
    <rect x="1" y="1" width="918" height="518" rx="16" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.22))" />
    <rect x="1" y="1" width="918" height="518" rx="16" fill="url(#ai4-grid)" />
    <text x="32" y="38" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">AI 工程四层架构与调用闭环</text>
    <g font-size="11" fill="var(--muted, #939db8)">
      <circle cx="536" cy="34" r="4" fill="var(--cyan, #38f6ff)" />
      <text x="546" y="38">LLM 大脑</text>
      <circle cx="622" cy="34" r="4" fill="var(--violet, #a78bfa)" />
      <text x="632" y="38">Agent 闭环</text>
      <circle cx="716" cy="34" r="4" fill="var(--gold, #fbbf24)" />
      <text x="726" y="38">Skill 规范</text>
      <circle cx="804" cy="34" r="4" fill="var(--rose, #f43f8e)" />
      <text x="814" y="38">MCP 协议</text>
    </g>
    <g>
      <rect x="32" y="72" width="172" height="54" rx="12" fill="var(--diag-card, #0f1322)" stroke="var(--line-strong, rgba(56, 246, 255, 0.52))" stroke-width="1.2" />
      <text x="118" y="95" text-anchor="middle" fill="var(--ink, #f3f6fc)" font-size="13" font-weight="600">用户任务</text>
      <text x="118" y="113" text-anchor="middle" fill="var(--muted, #939db8)" font-size="10.5">IDE / 终端复杂目标</text>
    </g>
    <path d="M 204 99 L 260 99" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#ai4-arr-cyan)" />
    <text x="232" y="90" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="10">下发目标</text>
    <g>
      <rect x="266" y="62" width="388" height="148" rx="15" fill="var(--diag-violet-bg, rgba(167, 139, 250, 0.11))" stroke="var(--violet, #a78bfa)" stroke-width="1.5" />
      <text x="282" y="84" fill="var(--violet, #a78bfa)" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAYER 02 · AGENT 执行引擎</text>
      <text x="638" y="84" text-anchor="end" fill="var(--muted, #939db8)" font-size="10.5">运行时调度循环</text>
      <text x="460" y="106" text-anchor="middle" fill="var(--ink, #f3f6fc)" font-size="11.5">管上下文窗口 · 拆步骤 · 控权限与终止条件</text>
      <g font-size="11" font-weight="500" fill="var(--ink, #f3f6fc)">
        <rect x="282" y="122" width="78" height="32" rx="8" fill="var(--surface-solid, #0a0c16)" stroke="var(--violet, #a78bfa)" stroke-opacity="0.7" />
        <text x="321" y="142" text-anchor="middle">Observe</text>
        <path d="M 360 138 L 372 138" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.4" marker-end="url(#ai4-arr-violet)" />
        <rect x="376" y="122" width="78" height="32" rx="8" fill="var(--surface-solid, #0a0c16)" stroke="var(--cyan, #38f6ff)" stroke-opacity="0.75" />
        <text x="415" y="142" text-anchor="middle">Think</text>
        <path d="M 454 138 L 466 138" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.4" marker-end="url(#ai4-arr-violet)" />
        <rect x="470" y="122" width="76" height="32" rx="8" fill="var(--surface-solid, #0a0c16)" stroke="var(--rose, #f43f8e)" stroke-opacity="0.75" />
        <text x="508" y="142" text-anchor="middle">Act</text>
        <path d="M 546 138 L 558 138" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.4" marker-end="url(#ai4-arr-violet)" />
        <rect x="562" y="122" width="76" height="32" rx="8" fill="var(--surface-solid, #0a0c16)" stroke="var(--gold, #fbbf24)" stroke-opacity="0.75" />
        <text x="600" y="142" text-anchor="middle">Verify</text>
      </g>
      <path d="M 600 154 L 600 178 Q 600 186 592 186 L 329 186 Q 321 186 321 178 L 321 159" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#ai4-arr-violet)" />
      <rect x="374" y="176" width="172" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--violet, #a78bfa)" stroke-opacity="0.45" />
      <text x="460" y="190" text-anchor="middle" fill="var(--violet, #a78bfa)" font-size="10">失败纠偏 · 喂回上下文下一轮</text>
    </g>
    <path d="M 654 99 L 710 99" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#ai4-arr-cyan)" />
    <text x="682" y="90" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="10">验证通过</text>
    <g>
      <rect x="716" y="72" width="172" height="54" rx="12" fill="var(--diag-cyan-bg, rgba(56, 246, 255, 0.1))" stroke="var(--cyan, #38f6ff)" stroke-width="1.3" stroke-dasharray="5 3" />
      <text x="802" y="95" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="13" font-weight="600">验收 · 交付结果</text>
      <text x="802" y="113" text-anchor="middle" fill="var(--muted, #939db8)" font-size="10.5">代码 / DDL / 排查结论</text>
    </g>
    <path d="M 166 268 L 166 244 Q 166 238 172 238 L 310 238 Q 316 238 316 232 L 316 215" fill="none" stroke="var(--gold, #fbbf24)" stroke-width="1.6" marker-end="url(#ai4-arr-gold)" />
    <rect x="176" y="228" width="130" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--gold, #fbbf24)" stroke-opacity="0.5" />
    <text x="241" y="242" text-anchor="middle" fill="var(--gold, #fbbf24)" font-size="10">1. 按需注入 SOP 规范</text>
    <path d="M 442 210 L 442 263" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#ai4-arr-cyan)" />
    <text x="434" y="242" text-anchor="end" fill="var(--cyan, #38f6ff)" font-size="10">2a. 拼接上下文</text>
    <path d="M 478 268 L 478 215" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#ai4-arr-cyan)" />
    <text x="486" y="242" text-anchor="start" fill="var(--cyan, #38f6ff)" font-size="10">2b. 输出决策/调用</text>
    <path d="M 604 215 L 604 232 Q 604 238 610 238 L 748 238 Q 754 238 754 244 L 754 263" fill="none" stroke="var(--rose, #f43f8e)" stroke-width="1.6" marker-start="url(#ai4-arr-rose)" marker-end="url(#ai4-arr-rose)" />
    <rect x="612" y="228" width="134" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--rose, #f43f8e)" stroke-opacity="0.5" />
    <text x="679" y="242" text-anchor="middle" fill="var(--rose, #f43f8e)" font-size="10">3. 工具调用 ⇄ 真实结果</text>
    <g>
      <rect x="32" y="268" width="268" height="172" rx="14" fill="var(--diag-gold-bg, rgba(251, 191, 36, 0.1))" stroke="var(--gold, #fbbf24)" stroke-width="1.4" />
      <text x="48" y="291" fill="var(--gold, #fbbf24)" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAYER 04 · SKILL</text>
      <text x="284" y="291" text-anchor="end" fill="var(--muted, #939db8)" font-size="10">渐进式披露</text>
      <text x="48" y="317" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">领域手册与工作流 SOP</text>
      <line x1="48" y1="329" x2="284" y2="329" stroke="var(--line, rgba(167, 139, 250, 0.22))" />
      <text x="48" y="352" fill="var(--muted, #939db8)" font-size="11">• 载体：SKILL.md + 脚本/参考资料</text>
      <text x="48" y="374" fill="var(--muted, #939db8)" font-size="11">• 职责：沉淀最佳实践、清单与红线</text>
      <text x="48" y="396" fill="var(--muted, #939db8)" font-size="11">• 机制：按需挂载，不撑爆上下文</text>
      <text x="48" y="423" fill="var(--gold, #fbbf24)" font-size="10.5">类比：团队开发手册 / 业务插件</text>
    </g>
    <g>
      <rect x="326" y="268" width="268" height="172" rx="14" fill="var(--diag-cyan-bg, rgba(56, 246, 255, 0.1))" stroke="var(--cyan, #38f6ff)" stroke-width="1.4" />
      <text x="342" y="291" fill="var(--cyan, #38f6ff)" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAYER 01 · LLM</text>
      <text x="578" y="291" text-anchor="end" fill="var(--muted, #939db8)" font-size="10">无状态推理核</text>
      <text x="342" y="317" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">大模型（决策大脑）</text>
      <line x1="342" y1="329" x2="578" y2="329" stroke="var(--line, rgba(167, 139, 250, 0.22))" />
      <text x="342" y="352" fill="var(--muted, #939db8)" font-size="11">• 本质：action = LLM(context)</text>
      <text x="342" y="374" fill="var(--muted, #939db8)" font-size="11">• 能力：理解意图、逻辑推理与生成</text>
      <text x="342" y="396" fill="var(--muted, #939db8)" font-size="11">• 边界：无手脚、无状态，依赖宿主</text>
      <text x="342" y="423" fill="var(--cyan, #38f6ff)" font-size="10.5">类比：无状态 CPU / 决策引擎</text>
    </g>
    <g>
      <rect x="620" y="268" width="268" height="172" rx="14" fill="var(--diag-rose-bg, rgba(244, 63, 142, 0.1))" stroke="var(--rose, #f43f8e)" stroke-width="1.4" />
      <text x="636" y="291" fill="var(--rose, #f43f8e)" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAYER 03 · MCP</text>
      <text x="872" y="291" text-anchor="end" fill="var(--muted, #939db8)" font-size="10">M × N → M + N</text>
      <text x="636" y="317" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">统一外设连接协议</text>
      <line x1="636" y1="329" x2="872" y2="329" stroke="var(--line, rgba(167, 139, 250, 0.22))" />
      <text x="636" y="352" fill="var(--muted, #939db8)" font-size="11">• Tools：查 SQL / 搜网页 / 提 PR</text>
      <text x="636" y="374" fill="var(--muted, #939db8)" font-size="11">• Resources：按 URI 读外部数据</text>
      <text x="636" y="396" fill="var(--muted, #939db8)" font-size="11">• Prompts：服务方预置指令模板</text>
      <text x="636" y="423" fill="var(--rose, #f43f8e)" font-size="10.5">类比：JDBC 驱动 / USB-C 接口</text>
    </g>
    <path d="M 754 440 L 754 456" fill="none" stroke="var(--rose, #f43f8e)" stroke-width="1.5" stroke-dasharray="3 2" marker-end="url(#ai4-arr-rose)" />
    <g>
      <rect x="32" y="460" width="856" height="42" rx="10" fill="var(--diag-card, #0f1322)" stroke="var(--line, rgba(167, 139, 250, 0.22))" stroke-dasharray="4 3" />
      <text x="48" y="485" fill="var(--muted, #939db8)" font-size="11">外部真实世界（经由 MCP Server 标准化接入）</text>
      <g font-size="10.5" fill="var(--ink, #f3f6fc)">
        <rect x="344" y="470" width="120" height="22" rx="6" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.25))" />
        <text x="404" y="485" text-anchor="middle">MySQL / 数据库</text>
        <rect x="474" y="470" width="124" height="22" rx="6" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.25))" />
        <text x="536" y="485" text-anchor="middle">本地代码库 / Shell</text>
        <rect x="608" y="470" width="124" height="22" rx="6" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.25))" />
        <text x="670" y="485" text-anchor="middle">GitHub / 工单系统</text>
        <rect x="742" y="470" width="130" height="22" rx="6" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.25))" />
        <text x="807" y="485" text-anchor="middle">实时搜索 / 浏览器</text>
      </g>
    </g>
  </svg>
  <figcaption>图 1 · AI 工程四层架构与调用闭环：Agent 运行时负责串联 LLM 推理大脑、Skill 规范注入与 MCP 外部工具调用</figcaption>
</figure>

一句话总结：**大模型负责想，MCP 提供手脚和眼睛，Skill 提供专业规矩，Agent 负责把这三样东西串成一个能自己闭环干活的循环。**

## 二、 逐个拆解：每一层的职责边界

### 1. 大模型（LLM）：无状态的“推理内核”

大模型本身其实非常简单直接：给它一段上下文文本（Prompt + 历史消息 + 工具返回结果），它通过推理输出下一段文本或一次结构化的工具调用请求。

理解大模型有两个关键边界：

- **它没有手脚**：纯大模型本身既读不到你本地的代码仓库，也连不上测试环境的 MySQL，更执行不了 `mvn test`。一切“行动”都必须由外部程序替它完成。
- **它天生无状态**：模型不会凭空“记住”昨天发生的事。你感觉它记得上下文，是因为宿主程序每次请求都把对话记录、文件内容和摘要重新拼进了它的上下文窗口（Context Window）。

在工程里，可以把大模型看作一个能力极强的无状态决策函数：`action = LLM(context)`。

### 2. Agent（智能体）：能自主闭环的“工作循环”

同样是调用大模型，**普通对话（Chat）** 和 **Agent** 的本质区别在于**谁在驱动循环**：

- **Chat 模式**：你提问 → 模型给建议 → 你自己复制代码、跑测试、把报错贴回去 → 下一轮提问。人是这个循环的“搬运工”。
- **Agent 模式**：你只给目标，Agent 自己跑一个持续循环（经典形态是 `Observe → Think → Act → Verify`）：
  1. 收集当前状态（读文件、查错误日志）；
  2. 调大模型决定下一步调用什么工具；
  3. 执行工具并捕获真实输出；
  4. 把结果塞回上下文让模型复核，失败就调整方案重试，直到通过校验或遇到需要人工拍板的决策点。

因此，**Agent ≠ 大模型本身**。同一个大模型，配上一套简陋的脚本和配上一套完善的 Agent 运行时（带上下文压缩、沙箱执行、错误回退、子任务委派），最终干活的稳定性天差地别。

### 3. MCP（Model Context Protocol）：连接外部世界的“统一协议”

Agent 要干实事，就需要调用各种外部系统：查数据库、搜实时文档、提 GitHub Issue、读飞书文档、操作浏览器等。

在 MCP 出现之前，痛点非常明显：假设有 `M` 个 AI 客户端（Cursor、Claude Code、各类自研 Agent）和 `N` 个外部服务（MySQL、GitHub、Jira、搜索），每两两对接就要写一套私有胶水代码，维护成本是 `M × N`。

**MCP（模型上下文协议）** 做的事情，和 Java 生态里的 **JDBC**、硬件领域的 **USB-C** 完全一样——把调用方（MCP Client / Host）和能力提供方（MCP Server）用一套标准化协议解耦：

- **Tools（工具）**：可主动触发的动作，如执行只读 SQL、搜索网页、创建 PR；
- **Resources（资源）**：可按 URI 读取的结构化数据或文档上下文；
- **Prompts（提示模板）**：由服务方预置的常用指令入口。

工具提供方只要实现一次 MCP Server，任何兼容 MCP 的 Agent 都能即插即用，彻底把 `M × N` 的对接降维成 `M + N`。

### 4. Skill（技能）：按需挂载的“领域 SOP 与经验包”

这是很多人最容易和 MCP 搞混的一层。**MCP 解决“有没有能力连上外部系统”，Skill 解决“遇到这类任务时怎么做得像个资深工程师”。**

举个最直观的例子：就算你通过 MCP 给 Agent 接上了数据库读写能力，它依然可能写出缺少索引、误用物理删除、没考虑存量迁移锁表的烂 DDL。这时候缺的不是连接能力，而是**团队沉淀下来的方法论、检查清单和红线规范**。

为什么不把所有规范全塞进全局 `System Prompt`？原因很现实：

- 规范一多，每次对话都白白吃掉几万 Token；
- 不相关的规则堆在一起，会严重稀释模型注意力，导致该遵守的反而不遵守。

**Skill 采用“按需加载（渐进式披露）”的思路**：把某一类任务的经验封装成一个独立单元（通常以 `SKILL.md` 为入口，按需附带脚本或参考文档）。平时只把极短的名称和触发说明放进上下文；只有当前任务命中对应场景（如“设计数据库表结构”、“做代码审查”、“写特定框架的脚本”）时，Agent 才把完整规范读进来照章执行。

## 三、 一张表看懂四者区别

| 概念 | 核心定位 | 传统软件类比 | 解决的核心问题 | 典型载体 |
| :--- | :--- | :--- | :--- | :--- |
| **大模型 (LLM)** | 推理与生成内核 | 无状态 CPU / 决策引擎 | 理解自然语言、逻辑推理、代码生成 | API 模型（GPT / Gemini / Claude / DeepSeek / GLM 等） |
| **Agent** | 自主任务执行器 | 运行时调度循环 / 应用框架 | 多步规划、工具调用、试错纠偏与闭环交付 | CLI / IDE Agent、多 Subagent 编排框架 |
| **MCP** | 外部能力连接协议 | JDBC 驱动 / USB-C 接口 | 标准化接入数据库、API、搜索等外部工具与数据 | MCP Server（stdio / HTTP JSON-RPC） |
| **Skill** | 领域知识与 SOP | 团队开发手册 / 业务插件 | 沉淀固定工作流、最佳实践与约束，按需加载不撑爆上下文 | `SKILL.md` + 可选脚本与参考资料 |

## 四、 用一个后端场景把四者串起来

假设你让 AI 帮你：**“为现有订单系统加一张优惠券核销记录表，并检查并发防重与存量迁移风险。”**

在四层协同的体系里，流程会这样跑起来：

1. **Agent 接单并识别场景**：判断这是一次“关系型数据库设计与评审”任务；
2. **加载 Skill**：按需读取 `database-design` 技能手册，把字段单位约定（金额用 `BIGINT` 存分）、唯一索引防重、并发锁边界、存量在线 DDL 检查项加载进本次任务上下文；
3. **通过 MCP 获取真实上下文**：调用数据库 MCP（只读权限）或代码库工具，查看现有订单表的主键类型、字符集与分表约定，确保新表风格与旧库一致；
4. **大模型推理输出方案**：综合业务需求、现有库表事实和 Skill 里的设计清单，推导出合理的表结构、联合索引列序和幂等约束；
5. **Agent 驱动验证闭环**：把生成的 SQL 放进本地/测试环境跑语法与执行计划检查，有报错自动修复，最后把干净的 DDL 与取舍说明交给你拍板。

你会发现，少掉任何一层体验都会打折：没大模型不会思考，没 Agent 要人工来回复制，没 MCP 只能盲猜表结构，没 Skill 写出来的东西经常只“能跑”但不“扛线上”。

## 五、 实践中的 4 条选型建议

1. **缺连接与外部数据，上 MCP**：比如查库、联网检索、读写工单、操控浏览器，属于“扩展手脚”，用 MCP 封装最干净。
2. **缺流程与专业标准，写 Skill**：比如代码风格、评审清单、发布步骤、项目踩坑红线，属于“教它做事的方法”，写成短小可执行的 Skill。
3. **别盲目挂一堆 MCP**：每个挂载的 MCP 工具都会把 Schema 塞进上下文。挂几十个平时用不上的 Server，不仅烧 Token，还会让模型在选工具时频频犯迷糊，按需开启或者懒加载是刚需。
4. **Skill 贵精不贵长**：把真正改变决策的硬规矩、踩坑条件和验收动作写清楚，远比堆几千字空泛的“请写出优雅高质量代码”管用得多。
