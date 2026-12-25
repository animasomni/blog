---
title: "多 Agent 协作实战：六角色分工体系与主流编程模型选型心得"
published: 2026-12-25
updated: 2026-12-25
description: "结合日常多 Subagent 协作经验，拆解组长、技术负责人、前端、后端、测试、Code Review 六角色分工逻辑，并复盘 gpt-6.3-astra、gemini-4-neon、Claude、DeepSeek、GLM 的实测优缺点与搭配方案。"
category: "ai"
tags: ["AI", "Subagent", "开发"]
author: "animasomni"
---

用 AI 写代码到一定阶段，很快就会碰到单会话、单模型的天花板：上下文一长注意力就开始发散，前端好看的模型后端容易粗心，逻辑死磕到底的模型又常常缺乏审美和架构感；更麻烦的是，让同一个模型既写代码又自己验收，它往往会顺着刚才的思路一路给自己开绿灯。

拆成**多 Subagent 分角色协作**后，这套问题会清晰很多。核心只剩两件事：**角色边界怎么划**，以及**每个角色配什么模型**。下面结合我目前的实战配置，聊聊六角色分工和几款主力模型的真实体感。

## 一、 六角色分工：把“想、定、写、查”拆开

我目前把研发链路固定拆成 6 个角色，让沟通、架构约束、编码执行和质量把关互相制衡：

1. **组长（指挥与沟通）**：直接对接需求，把模糊想法拆成结构化任务单，协调上下游顺序、汇总结果，不亲自下场抠底层实现。
2. **技术负责人（方案与约束）**：在写代码前把接口契约、数据边界、目录归属和风险点定死，防止执行层自由发挥把代码库写散。
3. **前端**：专注页面布局、交互动效、视觉细节与组件封装。
4. **后端**：专注业务逻辑、数据一致性、并发边界与接口实现。
5. **测试**：专门唱反调，补边界用例、验证失败路径和回归风险，不听执行者口头保证“应该没问题”。
6. **Code Review**：独立看 diff，盯住两类问题——**逻辑漏洞**和**越界/脏乱改动**，守住合并前的最后一道门。

一条完整任务的「想 → 定 → 写 → 查」流水线与打回反馈回路如下：

<figure class="arch-diagram">
  <svg viewBox="0 0 940 500" role="img" aria-label="六角色 Subagent 协作流水线图：组长、技术负责人、前端与后端并行、测试与 Code Review 的想、定、写、查闭环及打回反馈回路" font-family="system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', sans-serif">
    <defs>
      <pattern id="sa6-grid" width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="var(--diag-grid, rgba(167, 139, 250, 0.09))" />
      </pattern>
      <marker id="sa6-arr-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--cyan, #38f6ff)" />
      </marker>
      <marker id="sa6-arr-violet" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--violet, #a78bfa)" />
      </marker>
      <marker id="sa6-arr-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--gold, #fbbf24)" />
      </marker>
      <marker id="sa6-arr-rose" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--rose, #f43f8e)" />
      </marker>
    </defs>
    <rect x="1" y="1" width="938" height="498" rx="16" fill="var(--surface-solid, #0a0c16)" stroke="var(--line, rgba(167, 139, 250, 0.22))" />
    <rect x="1" y="1" width="938" height="498" rx="16" fill="url(#sa6-grid)" />
    <text x="28" y="36" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">六角色 Subagent 协作流水线 · 「想 → 定 → 写 → 查」闭环</text>
    <text x="912" y="36" text-anchor="end" fill="var(--muted, #939db8)" font-size="11">最小上下文交接 · 禁止乐观模型自验</text>
    <g font-size="11.5" font-weight="600">
      <rect x="28" y="58" width="186" height="32" rx="9" fill="var(--diag-cyan-bg, rgba(56, 246, 255, 0.1))" stroke="var(--cyan, #38f6ff)" stroke-opacity="0.65" />
      <text x="121" y="78" text-anchor="middle" fill="var(--cyan, #38f6ff)">01 · 想 · 拆解指挥</text>
      <rect x="242" y="58" width="192" height="32" rx="9" fill="var(--diag-violet-bg, rgba(167, 139, 250, 0.11))" stroke="var(--violet, #a78bfa)" stroke-opacity="0.65" />
      <text x="338" y="78" text-anchor="middle" fill="var(--violet, #a78bfa)">02 · 定 · 方案边界</text>
      <rect x="462" y="58" width="212" height="32" rx="9" fill="var(--diag-gold-bg, rgba(251, 191, 36, 0.1))" stroke="var(--gold, #fbbf24)" stroke-opacity="0.65" />
      <text x="568" y="78" text-anchor="middle" fill="var(--gold, #fbbf24)">03 · 写 · 前后端并行</text>
      <rect x="702" y="58" width="210" height="32" rx="9" fill="var(--diag-rose-bg, rgba(244, 63, 142, 0.1))" stroke="var(--rose, #f43f8e)" stroke-opacity="0.65" />
      <text x="807" y="78" text-anchor="middle" fill="var(--rose, #f43f8e)">04 · 查 · 测试与审查</text>
    </g>
    <g fill="none" stroke="var(--line, rgba(167, 139, 250, 0.2))" stroke-dasharray="4 3">
      <rect x="28" y="98" width="186" height="290" rx="12" />
      <rect x="242" y="98" width="192" height="290" rx="12" />
      <rect x="462" y="98" width="212" height="290" rx="12" />
      <rect x="702" y="98" width="210" height="290" rx="12" />
    </g>
    <g>
      <rect x="40" y="112" width="162" height="38" rx="10" fill="var(--diag-card, #0f1322)" stroke="var(--line-strong, rgba(56, 246, 255, 0.52))" />
      <text x="121" y="135" text-anchor="middle" fill="var(--ink, #f3f6fc)" font-size="12" font-weight="600">原始需求输入</text>
      <path d="M 121 150 L 121 173" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.5" marker-end="url(#sa6-arr-cyan)" />
      <rect x="40" y="178" width="162" height="132" rx="12" fill="var(--diag-cyan-bg, rgba(56, 246, 255, 0.1))" stroke="var(--cyan, #38f6ff)" stroke-width="1.4" />
      <text x="52" y="198" fill="var(--cyan, #38f6ff)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 01</text>
      <text x="52" y="219" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">组长</text>
      <text x="52" y="238" fill="var(--cyan, #38f6ff)" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gemini-4-neon</text>
      <text x="52" y="261" fill="var(--muted, #939db8)" font-size="10.5">• 接住模糊需求</text>
      <text x="52" y="279" fill="var(--muted, #939db8)" font-size="10.5">• 拆结构化任务单</text>
      <text x="52" y="297" fill="var(--muted, #939db8)" font-size="10.5">• 排优先级与收口</text>
      <rect x="40" y="336" width="162" height="38" rx="10" fill="var(--diag-card, #0f1322)" stroke="var(--cyan, #38f6ff)" stroke-dasharray="4 3" />
      <text x="121" y="359" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="11.5" font-weight="600">汇总验收 · 交付</text>
    </g>
    <path d="M 202 244 L 249 244" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#sa6-arr-cyan)" />
    <text x="225" y="236" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="9.5">任务单</text>
    <g>
      <rect x="254" y="164" width="168" height="162" rx="12" fill="var(--diag-violet-bg, rgba(167, 139, 250, 0.11))" stroke="var(--violet, #a78bfa)" stroke-width="1.4" />
      <text x="266" y="184" fill="var(--violet, #a78bfa)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 02</text>
      <text x="266" y="205" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">技术负责人</text>
      <text x="266" y="224" fill="var(--violet, #a78bfa)" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gpt-6.3-astra / Claude</text>
      <text x="266" y="248" fill="var(--muted, #939db8)" font-size="10.5">• 定接口契约与数据边界</text>
      <text x="266" y="266" fill="var(--muted, #939db8)" font-size="10.5">• 划目录与文件归属</text>
      <text x="266" y="284" fill="var(--muted, #939db8)" font-size="10.5">• 写死禁止项与验收标准</text>
      <text x="266" y="302" fill="var(--muted, #939db8)" font-size="10.5">• 框住架构防代码乱扔</text>
    </g>
    <path d="M 422 244 L 444 244 Q 450 244 450 238 L 450 176 Q 450 170 456 170 L 469 170" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.6" marker-end="url(#sa6-arr-violet)" />
    <path d="M 422 244 L 444 244 Q 450 244 450 250 L 450 312 Q 450 318 456 318 L 469 318" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.6" marker-end="url(#sa6-arr-violet)" />
    <g>
      <rect x="474" y="112" width="188" height="116" rx="12" fill="var(--diag-gold-bg, rgba(251, 191, 36, 0.1))" stroke="var(--gold, #fbbf24)" stroke-width="1.4" />
      <text x="486" y="132" fill="var(--gold, #fbbf24)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 03 · 并行</text>
      <text x="486" y="153" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">前端开发</text>
      <text x="486" y="172" fill="var(--gold, #fbbf24)" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gemini-4-neon / Claude</text>
      <text x="486" y="194" fill="var(--muted, #939db8)" font-size="10.5">• 页面布局与交互动效</text>
      <text x="486" y="212" fill="var(--muted, #939db8)" font-size="10.5">• 视觉细节与组件封装</text>
      <text x="568" y="247" text-anchor="middle" fill="var(--gold, #fbbf24)" font-size="10">⚡ 按文件边界并行执行</text>
      <rect x="474" y="260" width="188" height="116" rx="12" fill="var(--diag-gold-bg, rgba(251, 191, 36, 0.1))" stroke="var(--gold, #fbbf24)" stroke-width="1.4" />
      <text x="486" y="280" fill="var(--gold, #fbbf24)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 04 · 并行</text>
      <text x="486" y="301" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">后端开发</text>
      <text x="486" y="320" fill="var(--gold, #fbbf24)" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gpt-6.3 / GLM / DeepSeek</text>
      <text x="486" y="342" fill="var(--muted, #939db8)" font-size="10.5">• 业务逻辑与并发一致性</text>
      <text x="486" y="360" fill="var(--muted, #939db8)" font-size="10.5">• 严守 Diff 围栏不越界</text>
    </g>
    <path d="M 662 170 L 709 170" fill="none" stroke="var(--gold, #fbbf24)" stroke-width="1.6" marker-end="url(#sa6-arr-gold)" />
    <path d="M 662 318 L 682 318 Q 688 318 688 312 L 688 184 Q 688 178 694 178 L 709 178" fill="none" stroke="var(--gold, #fbbf24)" stroke-width="1.6" marker-end="url(#sa6-arr-gold)" />
    <g>
      <rect x="714" y="112" width="186" height="116" rx="12" fill="var(--diag-rose-bg, rgba(244, 63, 142, 0.1))" stroke="var(--rose, #f43f8e)" stroke-width="1.4" />
      <text x="726" y="132" fill="var(--rose, #f43f8e)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 05 · 门禁 1</text>
      <text x="726" y="153" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">测试验证</text>
      <text x="726" y="172" fill="var(--rose, #f43f8e)" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gpt-6.3-astra / Claude</text>
      <text x="726" y="194" fill="var(--muted, #939db8)" font-size="10.5">• 唱反调补边界与异常用例</text>
      <text x="726" y="212" fill="var(--muted, #939db8)" font-size="10.5">• 验证失败路径与回归风险</text>
      <path d="M 807 228 L 807 255" fill="none" stroke="var(--rose, #f43f8e)" stroke-width="1.6" marker-end="url(#sa6-arr-rose)" />
      <text x="815" y="246" fill="var(--rose, #f43f8e)" font-size="9.5">通过测试</text>
      <rect x="714" y="260" width="186" height="116" rx="12" fill="var(--diag-rose-bg, rgba(244, 63, 142, 0.1))" stroke="var(--rose, #f43f8e)" stroke-width="1.4" />
      <text x="726" y="280" fill="var(--rose, #f43f8e)" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ROLE 06 · 门禁 2</text>
      <text x="726" y="301" fill="var(--ink, #f3f6fc)" font-size="14.5" font-weight="600">Code Review</text>
      <text x="726" y="320" fill="var(--rose, #f43f8e)" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">gpt-6.3-astra / Claude</text>
      <text x="726" y="342" fill="var(--muted, #939db8)" font-size="10.5">• 独立审 diff 查逻辑漏洞</text>
      <text x="726" y="360" fill="var(--muted, #939db8)" font-size="10.5">• 拦截越界改动与代码乱放</text>
    </g>
    <path d="M 780 376 L 780 418 Q 780 424 774 424 L 574 424 Q 568 424 568 418 L 568 381" fill="none" stroke="var(--rose, #f43f8e)" stroke-width="1.5" stroke-dasharray="5 3" marker-end="url(#sa6-arr-rose)" />
    <path d="M 568 424 L 344 424 Q 338 424 338 418 L 338 331" fill="none" stroke="var(--violet, #a78bfa)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#sa6-arr-violet)" />
    <rect x="590" y="414" width="178" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--rose, #f43f8e)" stroke-opacity="0.55" />
    <text x="679" y="428" text-anchor="middle" fill="var(--rose, #f43f8e)" font-size="10">✗ 漏洞/越界 diff → 打回修复</text>
    <rect x="366" y="414" width="156" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--violet, #a78bfa)" stroke-opacity="0.55" />
    <text x="444" y="428" text-anchor="middle" fill="var(--violet, #a78bfa)" font-size="10">架构越界 → 复核边界</text>
    <path d="M 844 376 L 844 456 Q 844 462 838 462 L 127 462 Q 121 462 121 456 L 121 379" fill="none" stroke="var(--cyan, #38f6ff)" stroke-width="1.6" marker-end="url(#sa6-arr-cyan)" />
    <rect x="355" y="452" width="234" height="20" rx="10" fill="var(--surface-solid, #0a0c16)" stroke="var(--cyan, #38f6ff)" stroke-opacity="0.55" />
    <text x="472" y="466" text-anchor="middle" fill="var(--cyan, #38f6ff)" font-size="10">✓ 测试与 Review 双通过 → 收口交付</text>
  </svg>
  <figcaption>图 1 · 六角色 Subagent 协作流水线：按「想 → 定 → 写 → 查」分工制衡，未过门禁打回修复或复核边界</figcaption>
</figure>

这样做最大的收益不是“同时开很多个窗口显得热闹”，而是**让不同性格的模型各干各最擅长的活**，把模型本身的短板关进流程约束里。

## 二、 五款主力模型实战画像

下面仅总结我实际深度用过的五款模型；像 Kimi、MiniMax 这些没有实战用过，本文不做评价。

### 1. `gpt-6.3-astra`：严谨的硬核执行者与把关人

- **长板**：后端能力很强，逻辑极其严谨，抠边界条件和复杂业务推导非常稳。
- **适合角色**：后端执行、Code Review、测试、技术负责人。
- **短板**：
  - 主动沟通与发散能力偏弱，不适合当“接模糊需求、帮你想清楚要做什么”的沟通/许愿模型。
  - 写出来的代码**缺乏美感与整体框架架构意识**，代码经常随手乱扔，目录分层和文件组织容易变得凌乱。
- **使用要点**：必须提前把目录结构、模块边界和改动规范写死，靠约束框住它的产出位置，只释放它在逻辑严谨度上的优势。

### 2. `gemini-4-neon`：审美在线的前端与指挥官

- **长板**：前端审美在线，页面质感、交互创意和沟通表达能力都很强，理解意图快。
- **适合角色**：前端开发、组长/指挥角色。
- **短板**：性格过于乐观，长链路下的细节注意力相比 GPT 偏弱，容易高估改动已经“差不多好了”。
- **使用要点**：绝不要把后端复杂执行或严格测试交给它独自兜底；让它站在前面沟通需求、做视觉与前端实现、调度全局，后面的严谨核对交给更挑刺的模型。

### 3. `Claude`：代码最好看的编程全能选手

- **长板**：前端审美在线；后端在极端细节的死磕程度上虽略弱于 GPT，但在**工程结构、代码分层与代码美感**上明显强于 GPT，写出来的代码干净、克制，最适合人工阅读和长期维护。
- **适合角色**：几乎所有编程角色都能扛，尤其适合需要兼顾可读性与架构整洁的全栈实现、重构以及架构层面的 Code Review。

### 4. `DeepSeek`：需要看紧边界的后端执行力

- **长板**：后端编码能力在线，性价比高（前端表现未实测，暂标记未知）。
- **短板**：有一个非常明显的小毛病——**喜欢顺手改一些不该改的代码**，哪怕任务没要求，也容易顺路动到旁边的文件或无关逻辑。
- **使用要点**：适合作为后端执行模型，但**必须配合更严格的审查模型核验 diff**，防止在不知不觉中误伤其他模块。

### 5. `GLM`：改动极度克制的稳健后端

- **长板**：后端能力在线；和 Claude 一样，**代码改动非常克制**，倾向于用最小、最精准的 diff 完成任务，不会大拆大改把仓库搅浑。
- **适合角色**：存量业务迭代、定点修 Bug、需求边界明确的后端执行任务。

### 速查对比表

| 模型 | 核心长板 | 代码美感 / 改动克制度 | 主要短板 | 推荐角色 |
| :--- | :--- | :--- | :--- | :--- |
| **gpt-6.3-astra** | 后端极强、逻辑严谨 | 偏弱，容易乱扔代码 | 主动沟通弱、缺架构美感 | 后端、技术负责人、测试、Code Review |
| **gemini-4-neon** | 前端审美在线、沟通强 | 前端观感好 | 过于乐观、注意力弱于 GPT | 组长/指挥、前端 |
| **Claude** | 工程结构强、编程全能 | 强，干净克制、适合人工读 | 后端细节极限略弱于 GPT | 全栈执行、架构落地、Code Review |
| **DeepSeek** | 后端能力在线 | 偏松，爱顺手改无关代码 | 易越界改动（前端未知） | 后端执行（需严格审查兜底） |
| **GLM** | 后端能力在线 | 很克制，最小改动优先 | 偏向稳健执行 | 存量项目后端执行、精准修复 |

## 三、 六角色怎么配模型：一套可直接落地的组合

按照“扬长避短、互相兜底”的原则，我目前倾向于这样组合：

| 角色 | 推荐首选 | 可选替代 | 搭配逻辑 |
| :--- | :--- | :--- | :--- |
| **组长** | `gemini-4-neon` | `Claude` | 沟通顺畅、能接住模糊诉求并快速拆解任务 |
| **技术负责人** | `gpt-6.3-astra` | `Claude` | GPT 审逻辑与技术边界；若偏重工程骨架和目录优雅，可叠加 Claude 把关 |
| **前端** | `gemini-4-neon` | `Claude` | 两者前端审美都在线，前者交互发散更灵动，后者组件工程化更规整 |
| **后端** | `gpt-6.3-astra` / `GLM` | `DeepSeek` / `Claude` | 硬核复杂逻辑上 GPT；存量最小改动选 GLM/Claude；常规任务可用 DeepSeek |
| **测试** | `gpt-6.3-astra` | `Claude` | 测试角色不能乐观，需要逻辑严谨、专门挑边界漏洞的模型 |
| **Code Review** | `gpt-6.3-astra` | `Claude` | 专治 DeepSeek 越界乱改和 GPT 代码乱放，同时复核边界条件 |

## 四、 多 Agent 协作最容易踩的 4 个坑

模型选对了只是第一步，协作规矩没立住一样会翻车。实践中这四条约束最管用：

### 1. 给 `gpt-6.3-astra` 明确目录与架构红线

别只扔一句“把某某功能写了”。下发任务前，先把**允许新建/修改的文件路径、分层职责、复用哪些现有模块**写清楚。框住结构之后，它严谨的后端实力才能发挥到最大，写出来的代码也不至于满目录乱飞。

### 2. 给 `DeepSeek` 设死 Diff 围栏

派给 `DeepSeek` 的任务，最好显式写上“只允许修改列出的文件，禁止顺手重构无关代码”。任务结束后，**务必让 `gpt-6.3-astra` 或 `Claude` 完整过一遍 `git diff`**，把顺手改坏的旁路代码全部打回。

### 3. 不让“乐观模型”自己验收自己

用 `gemini-4-neon` 做指挥或写前端非常顺手，但不要顺口问它一句“你检查一下没问题了吧”就结束。一旦进入联调、异常处理或后端边界验证，切给 `gpt-6.3-astra` 当测试和 Review，把乐观情绪过滤掉。

### 4. 用“最小上下文 + 可验证产物”交接

Subagent 之间不要来回转发整段冗长闲聊。每次派活只交付四样东西：**目标、涉及文件范围、明确禁止项、验收标准（测试命令或预期行为）**；收回结果时看实际运行输出和 diff，而不是听一句“已完成”。

## 五、 小结

多 Agent 协作本质上是在搭一个小团队：

- 想把想法聊透、把界面做亮眼，交给 **`gemini-4-neon`**；
- 想把后端逻辑死磕到底、把测试和审查卡严，交给 **`gpt-6.3-astra`**（记得提前给框架约束）；
- 既想要工程结构优雅、又想代码读起来舒服，**`Claude`** 是最省心的全能位；
- 跑存量项目求稳求最小改动，**`GLM`** 很让人放心；
- 用 **`DeepSeek`** 扛后端执行时，把审查门禁架好，就能稳稳吃下它的执行力。

没有哪个模型能在所有环节通吃，把分工和制衡搭顺了，组合起来的战斗力远大于单打独斗。
