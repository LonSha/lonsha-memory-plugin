# L28 双计划 36 项 — 同类对表后的超级增强（立项 2026-12-09 / 基线 v3.490.0）

## 一、输在哪（对表 15 个同类项目后的硬读数）

| 能力 | 同类代表 | 本仓修前实测 |
|---|---|---|
| 召回质量可证 | 均声称更准，**无一个可复现评测集** | recall-kernel-v3 三路 RRF 很强，**零金标** |
| 提示缓存 | Memory Wizard 主打 Anthropic prompt cache | `cache_control` 全仓 **0 命中** |
| 可视化 | ST-BME 记忆图谱 / Bakemono 剪辑台 | `canvas|svg|heatmap` **0 命中** |
| 双语 | 多数仅中文 | i18n-keys-parity 只有对拍纯函数，**无运行时** |
| 导入迁移 | 部分有世界书导入 | 外部记忆导入 **0 命中** |
| 性能取证 | 无 | perf_baseline 仅 **7 个读数** |

结论：**不缺引擎（178 纯函数内核 + 178 哲学引擎），缺的是把引擎变成可度量/可解释/可落盘的产品面。**

## 二、A 线（对齐并超越同类）18 项

A1 召回金标评测集 · A2 召回失败归因 · A3 注入分段缓存账 · A4 稳定段单调守卫 ·
A5 图谱邻接导出 · A6 图谱热度分桶 · A7 运行时双语 · A8 缺键运行时显式标记 ·
A9 世界书导入 · A10 外部插件包导入 · A11 导入去重与冲突裁决 · A12 可移植导出(校验和) ·
A13 性能取证扩面 · A14 性能回归门(1.5x) · A15 召回逐路解释 · A16 参数 A/B 对比 ·
A17 窄屏降级 · A18 键盘/aria 可达

## 三、B 线（本仓独有引擎，18 项）

B1 回响债 echoDebt · B2 视角漂移 perspectiveDrift · B3 沉默缺口 silenceGap ·
B4 钩子密度 hookDensity · B5 锚点稳定性 anchorStability · B6 时序自洽 temporalCoherence ·
B7 注意力预算 attentionBudget · B8 叙事半衰期 narrativeHalfLife ·
B9~B18 上述八项与既有十项（折旧/未说出口/债务/胶囊/回放/隔离/透明窗/双时点/温度/可信度）
的**统一玩家面**（player-pages-super）：一页一项、四态、可写动作真落盘。

## 四、纪律（每项默认，不占名额）

- 纯函数内核 + 玩家面 + 持久化 三件成对；缺一件只记「面膜」不记完成。
- 四态 集{ok,empty,absent,error} 文案互不相同，判据按字面比。
- 台账（extra_js / dead_code_budget / consumption / loading_surface / state-report / PLAN 体量行）**一律生成器重绑，零手抄**。
- 新文件禁用 emoji/图标码点（check:glyph 棘轮）。
