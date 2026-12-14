# 守夜轮班排班系统 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付离线双击可用的守夜轮班系统，稳定满足排班硬约束、教员大夜均等、公平统计和完整数据进出。

**Architecture:** 经典脚本分为默认数据、求解/校验、界面三层。求解采用相位枚举、单夜两段匹配、跨夜回溯与局部均衡，浏览器通过生成器分片报告进度；独立校验器只读取配置和班表。

**Tech Stack:** HTML、CSS、原生 JavaScript、Node.js 内置测试断言；无 npm 依赖、无构建工具、无后端。

**Spec:** `docs/superpowers/specs/2026-12-14-night-watch-scheduler-design.md`

## Global Constraints

- 全部功能在 Chrome/Edge 的 `file://` 下可用，不使用 Worker、CDN、外部字体或网络请求。
- 人员、代码、搭档名称和默认资质严格按需求内置；界面全中文。
- 普通人员大小夜不连续、同大类不连续；叶青连续 X3 是唯一可切换例外。
- 不为通过测试关闭硬约束；兜底放宽必须出现在结果与校验面板。
- 不执行公网部署，不留下调试日志或临时验收文件。

## Review Focus

- 跨期与历史恢复：最后一夜到下一夜仍须满足交替、大小夜和同大类不连续；由 Task 1 的续排测试覆盖。
- 叶青结构重复：每期仅结构额度内重复单列，额外重复仍为违规；由 Task 1 的独立校验测试覆盖。
- 手工改派造成一人多码/代码空缺：必须同时指出，不允许静默修正；由 Task 3 的浏览器场景覆盖。
- 禁用 localStorage 或旧存档缺相位：应用仍可运行并提示备份，旧档可续排；由 Task 3 的恢复测试覆盖。
- 极紧预算与多随机种子：不得返回半成品，失败须可读；由 Task 2 的压力测试覆盖。

---

### Task 1: 默认数据、相位模型与独立校验

**Files:**
- Create: `js/data.js`
- Create: `js/solver.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Produces: `NightWatchData.createConfig()`、`NightWatchSolver.preflight(config)`、`validate(config, nights)`、`analyze(config, nights)`、`solve(config, options)`。

- [ ] 先写数据原样性、结构预检、S1/S2 与 X1/X2 大类连值、大小夜连值、叶青结构重复、J2+J3 恰好一名教员的失败测试。
- [ ] 运行 `node tests/run-tests.js`，确认因实现缺失而失败。
- [ ] 实现默认配置、预检、统计和独立校验，不依赖搜索内部状态。
- [ ] 重跑核心测试，确认数据与校验用例通过。

### Task 2: 分层求解、公平优化与续排

**Files:**
- Modify: `js/solver.js`
- Test: `tests/run-tests.js`
- Test: `tests/run-rotation.js`
- Test: `tests/stress-jdup.js`
- Test: `tests/inspect-jdup.js`

**Interfaces:**
- Produces: `enumeratePhases(config)`、`rankPhases(config, context)`、`solveGenerator(config, options)`、`solveAsync(config, options, onProgress)`。
- `solve` 返回 `{ nights, allNights, phases, warnings, relaxed, phase }`，不返回部分班表。

- [ ] 添加 24 夜完整覆盖、严格交替零边界放宽、S1/X1 12:6:6、教员大夜 12:12:12、放单含 0、非叶青 J 码零重复、续排和历史统计测试。
- [ ] 添加关闭严格交替与教员大夜均等后 S1/X1 8:8:8 且大小夜不连续测试，运行并确认先失败。
- [ ] 实现相位枚举/结构预测排序、S/X 候选、最受限者优先 J 匹配、跨夜回溯、O(1) 公平代价和三层兜底。
- [ ] 实现同夜重排、跨夜换码、整夜重排以及不改动大夜合计的定向均摊。
- [ ] 运行 `node tests/run-tests.js`、`node tests/run-rotation.js 8 1500`、`node tests/stress-jdup.js 20 1500`，修复至全部达到验收口径。

### Task 3: 中文工作台与完整交互

**Files:**
- Create: `index.html`
- Create: `styles.css`
- Create: `js/app.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Consumes: Task 1–2 的全部公开接口。
- Produces: 可生成、续排、改派、编辑配置、即时校验和查看三类报告的单页工作台。

- [ ] 先添加纯逻辑测试覆盖 CSV 转义、JSON 配置规范化、旧存档相位反推与日期顺延。
- [ ] 实现语义化页面、苹果风格明亮视觉、日期横列/人员纵列的 S/X/J 交叉班表、人员代码编辑、搭档编辑、规则开关和求解进度。
- [ ] 实现教员轮转、大夜/放单均衡、逐代码与逐人明细、结构/可整改违规分栏。
- [ ] 实现就地改派后即时校验与“建议重新生成”，所有配置变更采用相同联动。
- [ ] 实现 CSV BOM、A3 横向分期打印、JSON 备份恢复、localStorage 自动保存及不可用提示。
- [ ] 运行核心测试并用浏览器实测全部操作与键盘焦点。

### Task 4: 单文件交付、说明与最终验收

**Files:**
- Create: `tools/bundle.js`
- Create: `守夜轮班排班系统.html`
- Create: `使用说明.md`

**Interfaces:**
- Produces: 双击可用的单文件版及完整说明书。

- [ ] 为打包器写外部引用检查，先确认缺文件时失败。
- [ ] 实现内联打包并生成单文件版，校验无外部 `src=` / `stylesheet`。
- [ ] 编写操作、规则、结构事实、公平口径、备份和开发者验收说明。
- [ ] 依次运行需求中的四条验收命令，确认输出全部通过。
- [ ] 在浏览器打开 `守夜轮班排班系统.html`，确认零 JavaScript 错误并复核班表、三个均衡/体检面板和校验面板。
