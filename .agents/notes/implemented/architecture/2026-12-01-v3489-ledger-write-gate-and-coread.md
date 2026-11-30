# Agent Note: v3.489.0 钱财账本写入门禁 + 共享失效抑制 + 证据共读推荐
Status: implemented
Version: 3.489.0

## Problem

Horon 里有三条机制，本仓三处都是真缺口（不是「还没抄」）：

1. **P0 钱财写入没有凭据概念。** `engine-execution-pipeline.js` 的 `money_changes` 分支对每一笔
   都无条件 `setMoney`/`addDelta`。`maxMoneyDelta`（v3.128）只管**幅度**：它能把「一键暴富 100 万」
   clamp 到 `旧值±上限`，但**分不出**「我打算给阿明 100 元」和「我已经付给阿明 100 元」——
   两句话在账上一模一样。已存在的 `generation-fact-receipt.js` 有三态回执
   （`confirmed_fact`/`conditional_proposal`/`model_draft`），也被 `memoryToolsSources()` 引用着，
   但它**从未接到任何实际写入点**，只是给模型看的工具说明。
2. **P1 失效事件抑制缺失。** 楼层回滚（`rollbackFloor`，已 `_bumpEpoch`）、切聊（`CHAT_CHANGED`）
   之后，上一代的写入回执还留在内存里。后果是具体的：被回滚的那笔若重新提取，会被判成重复而不入账
   ——**「回滚过一次」变成「永久不许再记」**。
3. **P2 「看详情」是唯一的显式兴趣信号，看完就丢。** `settings-ui.js` 的 `row.detail` 是
   记忆中心里**唯一**由用户显式点击触发的入口（`memoryCenterView` 兼着渲染、翻页、批量预览，
   不能当作用户行为）。没有它，下一条记忆的提示条只能靠内容相似，不能靠「上次你也顺着这条看了」。

## Decision

三条机制各自的判据不同，落点也不同：

**P0 新建 `money-ledger-write-gate.js`（228 行，纯函数，双导出 IIFE）。**
- 分类三态，`mixed`（完成体与计划标记同现）**按完成体判**。这是保守方向的取舍：
  宁可放过一句「我打算给他 100，其实已经付了」，也不要拦下一笔真付款。
- `adjudicate` 返回**两个**字段：`apply`（是否真落笔）与 `decision`（`write`/`would-block`/`block`/`duplicate`）。
  影子模式下 `apply === true` 而 `decision === 'would-block'` —— 合成一个布尔，误报率就再也查不出来。
  这是整条机制能「先观察再收紧」的全部基础。
- `claimKey` = 楼层 + 归一化角色名 + 金额 + **理由前 24 字**。把 reason 纳入是刻意的：
  只按「楼层+角色+金额」去重会把「定金 100 + 尾款 100」当成同一笔吞掉。
- 接线在 `setMoney`/`addDelta` **之前**，`apply === false` 时 `continue` 并把
  `{character, kind, why, decision}` 推进 `_gateBlocked`，循环后 `opLog.log('money','gate-hold',...)`。
  幅度 clamp（`maxMoneyDelta`）一字未动：两条闸门判据不同、不互相顶替。
- 取库失败返回 `null` ⇒ 整段跳过、走旧路径。装错版本时宁可少一道闸，也不静默丢记忆。

**P1 两处挂点，顺序被断言锁死。**
- `rollbackFloor`：在 `_bumpEpoch(...)` **之后**调 `moneyWriteGatePurgeFromFloor(floor)`。
  顺序不能反 —— 先清后抬，新代际的 `activeReceipts` 会把旧回执算回来。
- `CHAT_CHANGED`：在 `_applyCardOverrides` 之后调 `moneyWriteGatePurgeAll()`。
- 作废必须同时 `delete state.keys[claimKey]`，否则 P0 的去重面会把「已作废」记成「已写过」。

**P2 新建 `evidence-coread-recommend.js`（188 行）。**
- `recordView` 硬性要求 `source === 'explicit'`；`batch`/`render`/`auto` 返回
  `{learned:false, skipped:'non-explicit:xxx'}` 且**不写 `pairs`**。渲染不是用户行为。
- 同一 ref 连点两次记 `same-ref`，不记先后（否则单条记忆会被自己推荐）。
- 半衰期 7 天、最多 400 对、可 `forget`。输出只有 `ref/score/why`，**不含百分比或置信度**
  —— 那会把一个弱信号伪装成统计结论。
- 唯一记录点：`settings-ui.js` 的 `row.detail`，且在 try/catch 里（推荐失败不得让看详情失败）。
  推荐文案拼到既有 toast 尾部，不新开面板。

**刻意不新增存档顶层键。** `ARCHIVE_TOP_LEVEL_KEYS` 是冻结契约（`v3139` 强制 `collectExport`
键集与该清单相等），门禁与共读状态只活在宿主内存（`_moneyWriteGateState` / `_coreadState`）。

## Alternatives considered

- **整套移植 Horon 的账本层（自带回执表 + 自己的持久化）。** 放弃。理由是本仓已有
  `moneyLedger` 一处真源、`generation-fact-receipt.js` 已有三态语义、`rollbackFloor` 已有代际。
  再引一层账本等于造**第二份真相**：两边一旦漂移，谁对谁错无法判定，而且任何一方都要为对方的
  兼容性负责。所以本轮只借「裁决前置 + 双字段 + 去重键要带理由」这几个做法，实现全部重写。
- **把门禁做成独立的 `money_changes` 消费方（订阅式），不改管线。** 放弃。管线里那一笔是在
  同一个 `try` 内直接 `setMoney` 的；下游再「修正」它意味着先写入再撤销，账上会短暂出现一个
  不存在的状态，且撤销失败就是脏账。闸门必须在写入**之前**。
- **把新状态塞进 `collectExport`（多两个顶层键）。** 放弃。存档键集是冻结契约，
  为两个「可以重算的运行时读数」破坏它不划算。代价是同会话有效、跨会话不持久——
  已在 `index.js` 注释里写明「留给将来的显式迁移」，不假装已解决。
- **P2 复用 `memoryCenterView` 的渲染钩子记录「看过」。** 放弃。它同时服务翻页与批量预览，
  拿它当兴趣信号会把「系统渲染了 20 条」学成「用户连看了 20 条」，预测会自我强化。
- **门禁默认 `enforce`。** 放弃。分类器基于中文完成体/计划标记的正则，误杀一笔真付款的代价
  远高于放过一笔计划。先 `shadow` 收误报率，看够了再手动切 `enforce`。

## Consequences

- 默认行为不变（`shadow` + `coreadRecommendEnabled`），但每笔钱财写入多记一条回执（上限 200 条，
  常量写在管线里而非配置键，避免为调参再动一次配置登记面）。
- 新增两个配置键，必须四处同步：`memory-config.js` 默认块 / `config-effect-policy.json` 的
  `effect_at` / `settings-ui.js` 控件 / `CARD_CFG_KEYS` 白名单，然后重跑
  `tools/gen_config_effect_registry.mjs`（否则 `v34355_l13_o9_effect_at`、`v3113` 会红）。
  中途加过 `moneyWriteGateReceiptMax` 又删掉了，就是为了不再多一个键。
- `manifest.extra_js` 465→467，必须重跑 `gen_module_consumption_ledger.mjs`（否则新模块被判
  `zero_consumption` 并 exit 1）与 `gen_extra_js_seam_ledger.mjs`（否则 `orphan` 非零）。
- 门禁状态跨会话不持久：关掉 ST 再开，之前的回执与去重键都不在了。这是有意换来的（见上）。
- 分类器可能漏判：`mixed` 按完成体判，会放过「我打算给 X，其实已经付了」这类混合表述。
  这是保守方向的已知代价，不是缺陷。

## Verification

`node --test` 两档共 34 条：

- `tests/v3489_ledger_gate_and_coread.test.mjs`（24 条）：三态分类 / `mixed` 方向 / `selfCheck`
  正反例 / 影子下 `apply` 与 `decision` 分裂 / `off` 档不谎称拦过 / `enforce` 拦计划放完成 /
  幅度 clamp ≠ 事实确认 / 幂等 / 同额不同由不误判重复 / 作废与代际 / 共读只学显式点击 /
  连点不记先后 / 衰减 / 可遗忘 / 无置信度键 / 两个接线点的**顺序**断言 /
  「`engine-evidence-center.js` 全文不得出现 `noteEvidenceView`」的反向守卫。
- `tests/v3489_ledger_gate_pipeline_e2e.test.mjs`（10 条）：真管线 + 假引擎读**结果**。
  计划句 shadow→100 / enforce→0；完成句两档均→100；被拦回执记 `block/conditional_proposal`；
  影子记 `would-block`；同楼重放两次 enforce 下只入账一次；`off` 档退回旧行为且回执记 `write`；
  无 `money_changes` 时余额面不动；门禁模块缺席时退回旧行为（余额 100）且**不留下门禁状态**。

这一档单独存在的理由：**顺序对不等于行为对。** 把 `adjudicate` 写进 `if` 里却忘了 `continue`、
或把 `mode` 读成恒定值，静态判据全都看不出来。
