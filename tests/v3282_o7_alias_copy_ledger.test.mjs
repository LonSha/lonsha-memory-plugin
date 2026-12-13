// tests/v3282_o7_alias_copy_ledger.test.mjs — v3.282.0 O7 第四项（续二）：别名副本面
// 主题：**同一份实现被抄到另一个名字下** —— 「名字不同」让既有判据整片看不见它。
//
//   【为什么本档存在（真缺口，逐条有读数）】
//     O7 到此为止已经建了三层副本判据，但三层的枚举面都**只按名字**配对：
//       · v3280「宿主 index.js ↔ 模块」——LEDGER 是 [函数名, 模块文件]，靠**同名**发现副本
//       · v3281「模块 ↔ 模块」——buildClusters 的名字→体→成员三层 Map，同样按**同名**聚类
//       · v3264 / v3266 的 VERBATIM_CONSTS —— 同名常量声明在场性
//     于是「同名同体的副本」已被三层夹住，而**「同体不同名」整面没有任何判据**：
//     把同一段实现换个名字抄过去，三层判据全部静默（这正是「判据的面漏一类」的第五处）。
//
//     实测（真源 tests/_audit_lib.mjs 的 stripComments 归一化口径，全 103 个根级 .js，
//     3 种形态：function 声明 / 类方法 / 常量表与箭头常量，体长下限 30/20）-> **18 个簇**：
//
//       _numOrNull / numOrNull        index.js ↔ snapshot-checkpoint.js （258 字符）
//       floorOrNull / toNum           ledger-replay.js ↔ archive-shift.js （208）
//       RESIDENT_FALLBACK / _MARKERS  cost-ledger.js ↔ index.js （159，跨行数组）
//       keys / pFields                index.js ↔ settings-page-memory.js （64；O17 后随面板迁页文件）
//       _trunc / truncateText         unified-recall.js ↔ ai-select.js （61）
//       _num / _num0                  cost-forecast.js ↔ projection-pipeline.js （60，箭头）
//       _text / txt                   sleep-awaken.js ↔ world-ledger-reader.js （56）
//       normOp / normRef / normStr    index.js · fuzzy-patch.js · changeset.js · relation-disclosure.js （34）
//       PRECHECK / PREVIEW            branch-semantics.js ↔ volume-continuation.js （42，常量表；v3.293.0 补）
//       keyOf / strOf                 branch-semantics.js · recall-explain.js · volume-continuation.js （100；v3.294.0 补）
//       KINDS / TARGET_KINDS          correction-plan.js · recall-explain.js (25,常量表;v3.326.0 补登)
//
//     其中两条注释**自己承认**了跨文件重复（真源逐字）：
//       archive-shift.js:28-29 「两处是**各自路径上的门**……不是同一份事实的两份实现；
//                               改口径必须两处同改（v3275 C2 把两者钉在同一批样本上）」
//       cost-ledger.js:43    「常驻标记表回落值（与 index.js RESIDENT_MARKERS 保持同字面量）」
//     但注释里那两条「钉」都是**行为等价**（v3239 A2 抽方法体逐输入比对 / v3211 §8 只比成员集合），
//     不是逐字副本台账 —— 值级漂移（改一个字面量、改一处空白布局）它们都看不见。
//
//   【与既有三层的关系（补第四面，不是重复建设）】
//     本档判的是「**同名**副本之外的**别名**副本」：一条登记在 v3281（如 hash32 模块簇）
//     与一条登记在本档（如 _num/_num0）是两件不同的事 —— 前者的副本靠名字就能被发现，
//     后者只能靠**体**去发现。本档刻意**不**登记同名簇（它们已归 v3280 / v3281），
//     以保持「四档射程互不重叠、合起来才是全枚举面」。
//
//   【判据（fail-closed）】
//     A  枚举面：全仓 items 下限 + 别名簇数下限 + 登记表格式（名字互不相同，否则它就不是别名簇）
//     B  读盘实测：14 簇逐字相同；任一簇少一个成员即「漂移/消失」（红，且点名差异成员）
//     C  真源码破坏（三向）：改成员 A 的体 -> 该簇成员缩水；改另一族成员 -> 同样；凭空抄一份 -> 新增未登记
//     D  工具两向自证：breakSource 的 0 次 / 同值必抛；原版判据真、破坏副本真红
//     E  判据纯度 H5：破坏锚点字面量在本档各只声明一次（按**转义形态**计数），真源上各恰中一次
//     F  自防护 + 三源同源 + 当版锚点
//
//   【边界（诚实）】
//     ① 本档只保证「登记在案的别名副本仍在、且新出现的必须登记」。它**不**判定某一簇是否
//        应当合并去重 —— 收拢到共用原语是设计决定（例如 `_numOrNull` 那份注释已说明是刻意
//        「模块不加载时仍要工作」的双实现），不是文本比对能得出的结论。
//     ② 阈值（体长 30/20、仅两文件不同名）是**面**的选择而非事实边界：调到 12/12 会多出
//        `_r2shift` 之类探针助手（tests/ 下，不是根级 .js，本档不覆盖）；调到 60/40 会漏掉
//        `_text/txt`（56）。取 30/20 是让「一行取值门」（normOp 那一簇 34 字符）也在面内，
//        而不是因为它们「重要程度相当」。
//     ③ 本档与 v3281 共享同一个体的归一化口径（都从 tests/_audit_lib.mjs 进口 stripComments），
//        但**枚举与聚类各写一遍**是有意的：两档要能各自独立翻红，不共享运行时状态。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { breakSource, assertSingleHit } from './_break_kit.mjs';
import { stripComments } from './_audit_lib.mjs';
/* [v3.421.0] 宿主面合并读：index.js 的方法已大批外提到 engine-*.js / memory-core.js，
 *   入口只剩一行委派。只读入口的测试因此两重受害 ——
 *   ① 方法体根本不在入口里（断言找不到）；
 *   ② 抠出来的片段没有闭包作用域（_moduleLib / errLog …）→ ReferenceError。
 *   改读 hostSurface 的合并面（v3160/v3161/v3163 同一机制）。变量名与下游断言一字不改。
 *   顺序：入口在前、模块在后 —— 版本常量这类「以入口为准」的断言必须先命中入口；
 *   而入口里的单行委派体一律先剥掉，否则抽取助手取首次命中会抠到委派（只剩一句委托）。 */
import { hostSurface as __hostSurfaceRaw } from './_audit_lib.mjs';
import __hostPath from 'node:path';
import { fileURLToPath as __hostFu } from 'node:url';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }

/* 写成函数声明而不是 const 箭头：读取语句常落在文件前几行，而 import 段可能在它下面。
 *   声明提升是唯一与语句顺序无关的写法（const 会撞 TDZ，实测 4 档因此新红）。 */
function __hostSurface() {
    const __root = __hostFu(new URL('..', import.meta.url));
    const __face = __hostSurfaceRaw(__root, {
        fs: { readFileSync: fs.readFileSync, existsSync: () => true },
        path: __hostPath,
    });
    /* 单行委派形如 `foo(a) { const M = _moduleLib(...); return M ? ... ; }` —— 从正文里**移走**。
     *   两行以上的委派很少，且那种形态抽取助手本来就抠不全，留给模块面兜。
     *   [v3.421.0] 但**不能丢弃**：一批「宿主出口各恰一处」的判据问的就是这些委派桩本身
     *   （`foo(...args) {` 只存在于入口的委派行里，模块面是 `function foo(engine, ...)`）。
     *   故剥下来的行收集到扫描面**最末**：抽取助手仍先命中模块面的真实现（委派在尾部），
     *   而字符串在场判据照旧命中。丢弃会让那批判据整片假红。 */
    const __deleg = [];
    const __squeeze = (raw) => raw.split(String.fromCharCode(10))
        .filter((ln) => {
            const __isDeleg = /^[ \t]*[_a-zA-Z$][\w$]*[ \t]*\(.*\)[ \t]*\{.*_moduleLib\(.*\}[ \t]*$/.test(ln);
            if (__isDeleg) __deleg.push(ln);
            return !__isDeleg;
        })
        .join(String.fromCharCode(10));
    return __face.files.map((f) => __squeeze(f.raw)).join(String.fromCharCode(10))
        + String.fromCharCode(10) + '// ==== 剥下的单行委派（入口原文，供「出口在场」判据） ====' + String.fromCharCode(10)
        + __deleg.join(String.fromCharCode(10));
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ok = (m) => console.log('  ✓ ' + m);
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex').slice(0, 8);

/** 体长下限：30 让「一行取值门」（normOp 那一簇 34）也在面内；常量表 20（跨行数组较短）。 */
const MIN_BODY = 30;
const MIN_TAB = 20;
/** 全仓 items 下限（实 3015）：枚举面塌陷时「0 别名簇」会伪装成卫生。 */
const MIN_ITEMS = 1200;
/** 别名簇数下限（实 14）：登记表被清空或聚类失效时立刻红。 */
const MIN_CLUSTERS = 6;

/**
 * 登记表（唯一真源）。
 * 每条：['形态', [该簇各成员的名字]（必须互不相同）, [成员文件], 体长, 体 md5(8)]
 * 名字互不相同 -> 它天然是别名簇；同名簇归 v3280 / v3281。
 */
const ALIAS_LEDGER = [
    /* [L30-FA15] 本别名簇由 L30-FA15 引入：两页各自持一份「按名字取字段」原语（fieldOf / numFieldOf），
     *   体长 147 / md5 8d6ee4a3 由盘上实测复算得出，不是手抄。 */
    /* [L29 超更新] 36 个玩家页带来的**同体不同名**副本：每个页按仓内先例自持通用原语
     *   （取数 / 判形 / 文本化 / 数组归一），名字随页作者而异，故按名配对的三层判据看不见，
     *   正落入本档射程。为什么留多份：extra_js 无模块系统，收拢即「依赖另一块先挂载」。 */
    /* [L28] 四舍五入原语：四个新内核各自持一份（名字 r4 / round / round4 同体）——
     *   零依赖 IIFE 自足原语，收拢即让「本模块自足」变成「依赖兄弟模块先挂载」。
     *   体长 33 / md5 573b588f 由盘上实测枚举得出，不是手抄。 */
    /* [v4.158.0 · R24] 同体不同名：memory-write-idempotent 的 `str` 与 phone-fact-bridge 的 `_s` 逐字相同。
     *   模块各自持自足字符串转换原语（不引跨模块耦合）；体长/md5 均由盘上实测得出，不是手抄。 */
    /* [L29] 本条已被下方「36 页」那条取代：同一体，成员里多了 listOf 与 36 个玩家页。 */
    /* [v3.344.0 · M4-X6] 内核 narrative-layer.js 自持一份与 causal-chain / correction-plan /
     *   extraction-driver / perspective-card / relation-history / testimony-board **逐字同源**的
     *   楼层归一(`floorOf`,体长 234;别名 floorOrNull,与前者**同体不同名**,故归本档)。
     *   本面是**零依赖 IIFE**,按仓内先例自持一份(不引兄弟模块:跨模块引用归一口径
     *   会把两处抬版变成一处悄悄读旧值)。
     *   * 本行是**当版自报**(与簇同批落盘、同批登记),体 md5 与磁盘同源。 */
    /* [v3.343.0 · M4-X5] 内核 testimony-board.js 自持一份与
     *   knowledge-network / knowledge-trace **逐字同源**的事实原文归一(`normFact`,体长 360)——它必须能判「两条说法是不是同一句」,
     *   这是来源去重与事件聚合的前置;而本面是**零依赖 IIFE**,故按仓内先例自持一份
     *   (不引兄弟模块:跨模块引用归一口径会把两处抬版变成一处悄悄读旧值)。
     *   * 本行是**当版自报**(与簇同批落盘、同批登记),体 md5 与磁盘同源。 */
    /* [v3.490.0] 既有漂移补登（**不是本轮引入**）：`escapeRe/escapeRegexLiteral`（56 字符）
     *   在 doc-readings-generator.js 与 nde-game-prose.js 里逐字相同。本轮跑 B1 当场点名，
     *   故按「登记 + 留痕理由」处理：两个文件一个属生成器、一个属产品模块，收拢会让生成器
     *   反向依赖产品模块。 */
    /* [v3.490.0 · season-export] 新增簇：`_num/num`（46 字符）——season-export.js 的 `_num`
     *   与 recall-quality-gate.js 的 `num` 逐字同源（`isFinite` 兜 0 的那个取值门）。
     *   同上理由：零依赖 IIFE 自持，不引兄弟模块。* 判据真抓到东西，不是为过门禁补登记。 */
    /* [v3.490.0 · season-export] 该簇多了一个成员与一个名字：season-export.js 自持一份与
     *   memory-migrate-pack / worldline-memory **逐字同源**的空值文本化原语，并且用的是第三个名字
     *   `_str`。**刻意各持一份**：本模块同样是零依赖纯函数 IIFE（档头声明「请求与持久归宿主」），
     *   收拢即引入跨模块静默读旧值。md5 未漂移（体还是那 56 字符），变的是名字集与成员集 ——
     *   名字集是簇键的一部分，必须一并登记，否则 B1 会把「同一份体换了第三个名字」读成新簇。 */
    /* [v3.445.0 · L13-X5] memory-migrate-pack.js 是**零依赖纯函数 IIFE**（档头声明不引兄弟模块、
     *   能力一律由宿主注入），故自持一份与 extract-feedback 等同形同值的 _isObj 原语并入了上行；
     *   另自持空值文本化原语 _s（与 worldline-memory.js 的 txt 同体异名）—— 收拢即引入跨模块
     *   静默读旧值，与 v3281 同簇留痕一致。体 md5/体长由判据体在真磁盘上复算得出（非手抄）。 */
    /* [v3.490.0 · dossier-v1] 三个零依赖 IIFE 内核（inject/parse/store）各自持一份判形原语，
     *   与 extract-feedback / memory-migrate-pack / project-registry / projection-pipeline
     *   **逐字同源**（md5 dd6bb22c 未变，体长 57）。四簇同族理由：extra_js 逐条 script 装载、
     *   无模块系统，收拢成一份即「依赖另一块先挂载」＝本仓反过的跨模块静默读旧值。
     *   本次是**成员集合扩容**（md5 未漂移），不是为本档开洞：B1 原样点名了这三个新成员；
     *   * 同一簇的名字集也多了一个 `isObj`（dossier 三模块用的就是这个名字，与原四模块
     *   的 `_isObj` / `_isPlain` / `isPlainObject` 同体）—— 名字集是簇键的一部分，必须一并登记。 */
    /* [v3.439.0 · L13-X3] 新内核 pov-projection.js 自持一份与 extract-feedback /
     *   knowledge-preview / knowledge-trace **逐字同源**的楼层归一(`floorOf`)——本面是**零依赖 IIFE**,
     *   档头声明不引兄弟模块的原语(理由与 v3281 同簇留痕一致:收拢会把「本模块自足」换成
     *   「依赖另一个模块先挂载」)。* 判据真抓到东西:成员集合确实多了一处。 */
    /* [v3.313.0 · M-X8] 两簇各多一个成员 memory-package.js：M-X8 自持与 X6/X7 同形同值的原语/词表\n     *   （档头声明「不引兄弟模块」），故不合并成一份；登记 + 留痕理由，与上两条同处理。\n     *   * 判据真抓到东西（不是为过门禁而补登记）：既有两模块的簇成员集合确实变了。 */
    /* [v3.294.0 · X8] 同一个「取值门」体在三个模块里挂了两个名字：X6/X7 的 `keyOf`
     *   与 X8 的 `strOf`（体长 100）—— 名字不同，故按名配对的三层判据整片看不见它。
     *   * 这是**判据真抓到东西**（不是为过门禁而补登记）：X8 档头刻意声明「本模块自持
     *   一份、不引 X6/X7 的常量」，故不合并成一份；登记 + 留痕理由，与 PRECHECK/PREVIEW 同处理。 */
    /* [v3.355.0 · M6-O1/M6-O5] 同一个「文本化」体在五份模块里挂了**两个**名字：三个既有模块叫
     *   `normStr`、两个新内核叫 `str` —— 名字不同，故按**名**配对的三层判据（v3280/v3281）整片看不见它，
     *   正落入本档射程。* 判据真抓到东西（B1 当场报「新增未登记的别名副本」），不是为过门禁而补登记。
     *   **为什么留多份**：两个新内核是零依赖纯函数 IIFE，档头声明不引兄弟模块常量（理由与既有
     *   PRECHECK/PREVIEW、keyOf/strOf 簇同族）—— 收拢即引入跨模块静默读旧值。 */
    /* [v3.474.0] L23-X 内核引入的「同体不同名」副本：十二件持 `numOrNull`、memory-causal-chain-replay
     *   持同体的 `floorOf`（名字不同、体逐字相同 -> 它不是同名簇，归本档而不是 v3280/v3281）。
     *   前七件是 v3.472.0 L22 内核，后五件是 v3.473.0 L23-X 新内核 —— 抬版时本台账没跟上，
     *   B1 的「新增未登记」当场点名（体长 109 / md5 28e37536 由盘上实测得出，不是手抄）。
     *   * [L30-FA3] 名字集加 `floorIn`：floor-scrubber.js 内核取名为 floorIn（同体），
     *   成员加 floor-scrubber.js / floor-scrubber-page.js —— 两者都零依赖 IIFE 自持一份，理由同前。 */
    /* 单行委派形如 `foo(a) { const M = _moduleLib(...); return M ? ... ; }` —— 从正文里**移走**。
     *   两行以上的委派很少，且那种形态抽取助手本来就抠不全，留给模块面兜。
     *   [v3.421.0] 但**不能丢弃**：一批「宿主出口各恰一处」的判据问的就是这些委派桩本身
     *   （`foo(...args) {` 只存在于入口的委派行里，模块面是 `function foo(engine, ...)`）。
     *   故剥下来的行收集到扫描面**最末**：抽取助手仍先命中模块面的真实现（委派在尾部），
     *   而字符串在场判据照旧命中。丢弃会让那批判据整片假红。 */
    ['fn', ['num', 'safeNum'], ['commitment-instance-lifecycle.js', 'knowledge-relay-chain.js', 'lineage-heritage-tree.js', 'memory-maintenance-session.js', 'memory-migration-boundary.js', 'profile-dossier-view.js'], 64, 'd8bcc558'],
    ['fn', ['finiteOrNull', 'numOrNull'], ['dual-time.js', 'experience-rebuild.js', 'temporal-validity-workflow.js'], 98, 'dbac9c0d'],
    ['fn', ['floorIn', 'floorOf', 'numOf', 'numOrNull'], [
            'accessibility-page.js', 'archive-deletion-page.js', 'archive-isolation-page.js', 'archive-overview-page.js', 'budget-autopilot.js', 'budget-slider-page.js', 'chronicle-page.js', 'commitment-followthrough.js', 'conflict-mediation-page.js', 'correction-entry-page.js', 'credibility-page.js', 'cross-session-continuation.js', 'dossier-visibility-page.js', 'export-migration-page.js', 'floor-scrubber-page.js', 'floor-scrubber.js', 'forgetting-explanation.js', 'forgetting-right-page.js', 'future-letter.js', 'graph-explore-page.js', 'injection-explain-page.js', 'injection-transparency-page.js', 'legacy-entry-closeout-page.js', 'memory-archive-pack.js', 'memory-capacity-watermark.js', 'memory-capsule.js', 'memory-card-page.js', 'memory-causal-chain-replay.js', 'memory-checkup.js', 'memory-compaction.js', 'memory-health-check-page.js', 'memory-timeline.js', 'page-governance-page.js', 'param-calibration-page.js', 'perf-baseline-page.js', 'query-syntax-page.js', 'recall-bench-page.js', 'recall-quality-loop.js', 'recall-ranking-explain.js', 'relation-milestone.js', 'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js', 'session-replay.js', 'sleep-consolidation.js', 'time-capsule-page.js', 'worldline-readability-page.js'], 109, '28e37536'],
    /* ── [v3.467.0] 第二十一期 X 面四件读层内核（X2 伏笔时机 / X3 默契暗号 / X4 创伤防线，
     *   外加 X 面之前的 engine-story-annual）各自持有一份「取值门」原语：两个名字
     *   `kOf`（story-annual 侧）与 `textOf`（X2/X3/X4 三侧）**同体不同名** ——
     *   名字不同，故按**名**配对的三层判据（v3280 / v3281）整片看不见它，正落入本档射程。
     *   **为什么留四份**：四个模块全是**零依赖 IIFE**（档头声明能力一律经 deps 注入、
     *   不引兄弟模块的原语），装载时机与存活期互不包含；收拢会把「本模块自足」换成
     *   「依赖另一个模块先挂载」—— 本仓反过的跨模块静默读旧值，与 PRECHECK/PREVIEW、
     *   keyOf/strOf、KINDS/TARGET_KINDS 同族处理。
     *   * 本行是**判据真抓到东西**（不是为过门禁而补登记）：三件 X 面内核与 story-annual
     *   确实各持一份逐字体。体长 34 / md5 由判据体在真磁盘上复算得出（/tmp 探针复算，
     *   零手抄；四个文件逐字同为 `String(x == null ? '' : x).trim();`）。 */
    ['arr', ['safeStr', 'trim'], ['generation-material-reconcile.js', 'scene-book.js'], 34, '2f6d2657'],
    ['meth', ['_numOrNull', 'numOrNull'], ['engine-persistence-ops.js', 'snapshot-checkpoint.js'], 258, '2ea9877b'],
    ['fn', ['floorOrNull', 'toNum'], ['archive-shift.js', 'ledger-replay.js'], 208, 'b3a7cfaf'],
    /* ── [v3.421.0] 补登：以下簇由 v3.361.0–v3.421.0 连续新内核累积，
     *   同一份通用原语被不同模块起了不同名（本档射程正是这种同体不同名）。
     *   留多份的理由与既有各条同族：零依赖 IIFE 自持原语，收拢即让「本模块自足」
     *   变成「依赖兄弟模块先挂载」。体长与 md5 由盘上实测枚举得出。 */
    /* [v3.350.0 · 预存补登] fact-state.js 的 STATES 与 material-pack.js 的 FACT_STATES
     *   是同体不同名的「事实五态」词表(Object.freeze(['active','superseded','revoked','disputed','unknown'])) ——
     *   名字不同,故按**名**配对的三层判据(v3280 / v3281)整片看不见它,正落入本档射程。
     *   为什么留两份:与 PRECHECK/PREVIEW、KINDS/TARGET_KINDS 同族 —— 它是**通用词表原语**;
     *   两模块装载时机与存活期互不包含(事实账可缺席而素材包在,反之亦然),
     *   收拢会把「本模块自足」换成「依赖另一个模块先挂载」(本仓反过的跨模块静默读旧值)。
     *   * 预存问题补登(非本刀引入):v3.346.0 落盘 material-pack.js 时已存在,至 v3.350.0 全量回归时被本档抓到。 */
    /* [v3.349.0 · 缝入上游 conditionPatch] 新内核 condition-patch.js 自持一份与
     *   world-ledger-reader.js **逐字同源**的数组取值门(本刀侧叫 `arrOf`、前者叫 `arr`,体长 33)
     *   —— 名字不同,故按**名**配对的三层判据(v3280 / v3281)整片看不见它,正落入本档射程。
     *   为什么留两份:与 PRECHECK/PREVIEW、keyOf/strOf、normFact 同族 —— 它是**通用取值门原语**;
     *   本面是**零依赖 IIFE**(档头声明能力一律经 deps 注入、不引兄弟模块的原语),
     *   收拢会把「本模块自足」换成「依赖另一个模块先挂载」(本仓反过的跨模块静默读旧值)。
     *   * 本行是**当版自报**(与簇同批落盘、同批登记):体长/md5 由判据体在真磁盘上复算得出,
     *   非手抄。 */
    /* [v3.345.0 · M4-X7] 内核 `return-gate.js` 自持一份与 `fated-recall.js` **逐字同源**的触发键种类
     *   词表(D 包侧叫 `KINDS`、本刀侧叫 `TRIGGERS`,体长 40 —— 名字不同,故按**名**配对的
     *   三层判据(v3280 / v3281)整片看不见它,正落入本档射程)。
     *   **为什么留两份**:与 PRECHECK/PREVIEW、keyOf/strOf 同族 —— 它是**通用词表原语**;
     *   本面是**零依赖 IIFE**(档头声明能力一律经 deps 注入、不引兄弟模块的常量),
     *   收拢会把「本模块自足」换成「依赖另一个模块先挂载」(本仓反过的跨模块静默读旧值)。
     *   * 本行是**当版自报**(与簇同批落盘、同批登记):体长/md5 由判据体在真磁盘上复算得出,
     *   非手抄。 */
    /* [v3.326.0 · A1 第九刀] 两模块各持一份「建议目标三态」词表(config / data / rerun)。
     *   D 包侧叫 `KINDS`、C 包侧叫 `TARGET_KINDS` —— 名字不同,故按**名**配对的三层判据(v3280 / v3281)整片看不见它。
     *   **为什么留两份**:与 PRECHECK/PREVIEW、keyOf/strOf 同族 —— 它是**通用词表原语**,
     *   两模块装载时机与存活期互不包含(建议方案面可缺席而召回解释在,反之亦然),
     *   收拢会把「本模块自足」换成「依赖另一个模块先挂载」(本仓反过的跨模块静默读旧值)。
     *   * 该簇由 v3.323.0(C 包)+ v3.324.0(D 包)两次抬版累积而成,
     *   **两次都漏了同步本台账**;在干净基线 afb6071 上单跑本档
     *   同样翻红(取证:非本刀引入)。体 md5 与磁盘同源。 */
    /* [v3.327.0 · E 包记忆侧] lore-import.js / story-annual.js 各持一份与 X6/X7/X8 同形同值的
     *   取值门(keyOf)与预检三档词表 —— 两模块是**零依赖 IIFE**,档头声明能力一律经 deps 注入、
     *   不引兄弟模块的常量(跨模块引用常量会把两处抬版变成一处悄悄读旧值)。
     *   * 本行是**当版自报**(与簇同批落盘、同批登记),不是事后补登。 */
    /* X6/X7：同一个「预检三档」体在两个新模块里挂了两个名字 —— 名字不同，故三层按名配对的
     *   判据（v3280/v3281）整片看不见它，正落入本档射程。两模块刻意各持一份（见 v3281 同簇留痕）。 */
    /* [O17] pFields 随「记忆浏览器」面板迁到 settings-page-memory.js（settings-ui.js 只剩骨架），
     *   簇名与体 md5 未变、成员文件变一处 —— 台账按新页文件布局校正。 */
    ['tab', ['RESIDENT_FALLBACK', 'RESIDENT_MARKERS'], ['cost-ledger.js', 'engine-injection-pipeline.js'], 159, '61d3358a'],
    ['tab', ['keys', 'pFields'], ['engine-execution-pipeline.js', 'index.js', 'settings-page-memory.js'], 64, '0b16baa8'],
    ['fn', ['_trunc', 'truncateText'], ['ai-select.js', 'unified-recall.js'], 61, 'f7c9c6b4'],
    ['arr', ['_num', '_num0'], ['cost-forecast.js', 'projection-pipeline.js'], 60, '885d07fc'],
    ['fn', ['_text', 'txt'], ['sleep-awaken.js', 'world-ledger-reader.js'], 56, 'c590df35'],
    ['fn', ['normOp', 'normRef', 'normStr'], ['changeset.js', 'fuzzy-patch.js', 'index.js', 'relation-disclosure.js'], 34, '311c820d'],
    ['fn', ['normStr', 'safeStr', 'str'], ['batch-maintenance-pipeline.js', 'character-growth-drama.js', 'conflict-adjudication-bench.js', 'coverage-ledger.js', 'cross-project-migration-desk.js', 'dual-time.js', 'era-continuation-drama.js', 'evidence-solver.js', 'experience-rebuild.js', 'fact-correction-bench.js', 'generation-fact-receipt.js', 'generation-fact-replay.js', 'generation-memory-plan.js', 'meaning-map.js', 'memory-archaeology.js', 'memory-budget-orchestrator.js', 'memory-inbox.js', 'memory-lineage-replay.js', 'memory-readable-workbench.js', 'memory-ritual.js', 'memory-season.js', 'memory-symbiosis-bridge.js', 'memory-work-mode.js', 'perspective-preview.js', 'recall-artifact.js', 'recall-correction.js', 'recall-route-orchestrator.js', 'resolution-ladder.js', 'scene-orchestrator.js', 'secret-theater.js', 'task-inbox.js', 'temporal-validity-workflow.js'], 41, 'db249204'],
    ['tab', ['PRECHECK', 'PREVIEW'], ['branch-canon.js', 'branch-semantics.js', 'lore-import.js', 'memory-package.js', 'volume-continuation.js'], 42, '9471dab4'],
    ['fn', ['keyOf', 'strOf'], ['branch-canon.js', 'branch-semantics.js', 'fated-recall.js', 'lore-import.js', 'memory-package.js', 'recall-explain.js', 'story-annual.js', 'volume-continuation.js'], 100, 'cb4883eb'],
    ['fn', ['_t', 'text'], ['extract-feedback.js', 'knowledge-preview.js', 'knowledge-trace.js'], 142, 'bc94705d'],
    ['fn', ['_floorOf', 'floorOf'], ['extract-feedback.js', 'knowledge-preview.js', 'knowledge-trace.js', 'pov-projection.js'], 228, '6fe7a611'],
    ['fn', ['_isObj', '_isPlain', 'isObj', 'isPlainObject', 'objOf'], ['accessibility-page.js', 'archive-deletion-page.js', 'archive-isolation-page.js', 'dossier-inject.js', 'dossier-parse.js', 'dossier-store.js', 'echo-engines.js', 'export-migration-page.js', 'extract-feedback.js', 'forgetting-right-page.js', 'graph-view-model.js', 'i18n-runtime-page.js', 'i18n-runtime.js', 'import-adjudication-page.js', 'import-pipeline-page.js', 'injection-cache-ledger.js', 'injection-explain-page.js', 'memory-migrate-pack.js', 'memory-portability.js', 'page-governance-page.js', 'perf-regression-gate.js', 'player-ui-a11y.js', 'project-registry.js', 'projection-pipeline.js', 'recall-gold-bench.js', 'recall-quality-loop.js'], 57, 'dd6bb22c'],
    ['fn', ['_s', '_str', 'txt'], ['memory-migrate-pack.js', 'season-export.js', 'worldline-memory.js'], 56, '3d93fa2f'],
    ['fn', ['_num', 'num', 'numOf'], [
        'aging-curve-page.js', 'aging-curve.js', 'config-effect-page.js', 'dead-method-page.js',
        'first-run-tour-page.js', 'graph-diffusion-page.js', 'long-term-digest-page.js',
        'module-registry-page.js', 'prompt-budget-plan-page.js', 'prompt-budget-plan.js',
        'recall-quality-gate.js', 'redaction-presets-page.js', 'redaction-presets.js', 'search-facets-page.js',
        'search-facets.js', 'season-export-page.js', 'season-export.js', 'snapshot-diff-page.js',
        'snapshot-row-diff.js', 'ui-seam-page.js'
    ], 46, '9506c7e5'],
    ['fn', ['escapeRe', 'escapeRegexLiteral'], ['doc-readings-generator.js', 'nde-game-prose.js'], 56, '7f3d88df'],
    ['tab', ['KINDS', 'TARGET_KINDS'], ['correction-plan.js', 'recall-explain.js'], 25, '96a6f5e8'],
    ['fn', ['normFact', 'normalizeFact'], ['knowledge-network.js', 'knowledge-trace.js', 'narrative-layer.js', 'testimony-board.js'], 360, 'f9ab8403'],
    ['fn', ['floorOf', 'floorOrNull'], ['causal-chain.js', 'correction-plan.js', 'extraction-driver.js', 'narrative-layer.js', 'perspective-card.js', 'relation-history.js', 'testimony-board.js'], 234, '245e905a'],
    ['tab', ['KINDS', 'TRIGGERS'], ['fated-recall.js', 'return-gate.js'], 40, '0247fd11'],
    ['tab', ['FACT_STATES', 'STATES'], ['fact-state.js', 'material-pack.js'], 56, 'eb79360e'],
    ['tab', ['AUDIENCE_FIELDS', 'audienceFields'], ['cognitive-horizon-bucket-filter.js', 'memory-ledgers.js'], 167, 'fbaa560d', '读者字段表。叶子账本模块零依赖，不 require 认知过滤器，自持一份；两表逐项一致由 speaker_recall_derivatives 钉住。'],
    ['tab', ['STRENGTHS', 'TB_STRENGTH'], ['evidence-solver.js', 'testimony-board.js'], 34, '15138df4', '证词强度档词表。证词面与证据求解面同形同源，各自自持一份词表。'],
    ['fn', ['num', 'safeNum'], ['generation-fact-receipt.js', 'generation-memory-plan.js', 'memory-inbox.js', 'memory-weather.js', 'retrieval-audit.js', 'temporal-validity-workflow.js'], 62, '35412d94', '数值兜底原语（非法 -> 缺省，不编 0）。与 safeNum 簇同族，成员见上。'],
    ['fn', ['r4', 'round', 'round4'], [
        'echo-engines.js', 'first-run-tour.js', 'graph-view-model.js', 'long-term-digest.js',
        'recall-gold-bench.js'
    ], 37, '573b588f', '四舍五入到 4 位小数的读数原语。三个零依赖内核各自自持，装载时机互不包含。'],
    ['fn', ['_s', 'asText', 'str', 'textOf', 'txt'], [
        'accessibility-page.js', 'aging-curve-page.js', 'aging-curve.js', 'archive-deletion-page.js',
        'archive-isolation-page.js', 'archive-sync-page.js', 'archive-sync.js', 'budget-autopilot-page.js',
        'budget-autopilot.js', 'chatlog-import-page.js', 'chatlog-import.js', 'compaction-page.js',
        'echo-engines.js', 'export-migration-page.js', 'first-run-tour-page.js', 'first-run-tour.js',
        'floor-scrubber-page.js', 'floor-scrubber.js', 'forgetting-right-page.js', 'graph-view-model.js',
        'i18n-runtime-page.js', 'i18n-runtime.js', 'import-adjudication-page.js', 'import-pipeline-page.js',
        'injection-cache-ledger.js', 'injection-explain-page.js', 'long-term-digest-page.js',
        'long-term-digest.js', 'memory-compaction.js', 'memory-portability.js', 'memory-safety-gate.js',
        'memory-safety-page.js', 'memory-write-idempotent.js', 'page-governance-page.js',
        'perf-regression-gate.js', 'persona-knowledge-ledger.js', 'persona-knowledge-page.js',
        'phone-fact-bridge.js', 'player-ui-a11y.js', 'prompt-budget-plan-page.js', 'prompt-budget-plan.js',
        'recall-bench-page.js', 'recall-citation-page.js', 'recall-citation.js', 'recall-gold-bench.js',
        'recall-quality-loop.js', 'redaction-presets-page.js', 'redaction-presets.js', 'search-facets-page.js',
        'search-facets.js', 'session-replay-page.js', 'session-replay.js', 'snapshot-diff-page.js',
        'snapshot-row-diff.js', 'story-consistency-audit.js', 'story-consistency-page.js'
    ], 54, '92ed98da'],
    ['fn', ['_str', 'strOf'], ['autobiographical-memory.js', 'character-agency-contract.js', 'conditional-consequence.js', 'continuous-research.js', 'goal-reroute.js', 'goal-tracker.js', 'institutional-memory.js', 'relation-dynamics.js'], 43, 'ae1368bf', '文本化原语（缺省空串）。两人格制记忆面各自自持，装载时机互不包含。'],
    ['fn', ['_num', 'numOr'], ['hierarchical-pyramid-evolution.js', 'sleep-awaken.js', 'stm-close-quota.js'], 56, 'ee0d41d9', '数值兜底原语（缺省值必填）。睡眠唤醒面与 STM 截断配额面同批落盘、各自自持。'],
    ['arr', ['kOf', 'textOf'], ['engine-story-annual.js', 'foreshadow-timing-explain.js', 'tacit-code-legibility.js', 'trauma-defense-depth-read.js'], 34, '72bf1001', '取值门原语（nullish -> 空串 -> trim）。四模块零依赖 IIFE 各自自持，收拢即跨模块读旧值。'],
    ['fn', ['_arr', 'arr', 'arrOf', 'asList', 'listOf', 'safeArr'], [
        'accessibility-page.js', 'aging-curve-page.js', 'aging-curve.js', 'archive-deletion-page.js',
        'archive-isolation-page.js', 'archive-overview-page.js', 'archive-sync-page.js', 'archive-sync.js',
        'batch-maintenance-pipeline.js', 'budget-autopilot-page.js', 'budget-autopilot.js',
        'budget-slider-page.js', 'chapter-arc-page.js', 'character-growth-drama.js', 'chatlog-import-page.js',
        'chatlog-import.js', 'chronicle-page.js', 'cognitive-dual-time-page.js', 'compaction-page.js',
        'condition-patch.js', 'conditional-consequence.js', 'config-effect-page.js',
        'conflict-adjudication-bench.js', 'conflict-mediation-page.js', 'continuous-research.js',
        'correction-entry-page.js', 'credibility-page.js', 'cross-archive-copy-page.js',
        'cross-project-migration-desk.js', 'dead-method-page.js', 'dossier-visibility-page.js',
        'echo-engines.js', 'era-continuation-drama.js', 'era-handoff-draft.js', 'export-migration-page.js',
        'fact-correction-transaction.js', 'first-run-tour-page.js', 'first-run-tour.js',
        'floor-scrubber-page.js', 'floor-scrubber.js', 'forgetting-right-page.js', 'gameplay-preset-page.js',
        'generation-fact-replay.js', 'graph-diffusion-page.js', 'graph-explore-page.js', 'graph-view-model.js',
        'host-compatibility-matrix.js', 'i18n-runtime-page.js', 'import-adjudication-page.js',
        'import-pipeline-page.js', 'injection-cache-ledger.js', 'injection-explain-page.js',
        'injection-panel.js', 'injection-transparency-page.js', 'institutional-memory.js',
        'legacy-entry-closeout-page.js', 'long-term-digest-page.js', 'long-term-digest.js', 'meaning-map.js',
        'memory-archaeology.js', 'memory-budget-orchestrator.js', 'memory-card-page.js',
        'memory-checkup-page.js', 'memory-compaction.js', 'memory-correction-loop.js',
        'memory-health-check-page.js', 'memory-mode-page.js', 'memory-portability.js',
        'memory-readable-workbench.js', 'memory-ritual.js', 'memory-safety-gate.js', 'memory-safety-page.js',
        'memory-season.js', 'memory-share-page.js', 'memory-time-machine.js', 'memory-views.js',
        'memory-work-mode.js', 'migration-wizard-page.js', 'module-registry-page.js', 'multimodal-memory.js',
        'page-governance-page.js', 'param-calibration-page.js', 'perf-baseline-page.js',
        'perf-regression-gate.js', 'persona-knowledge-ledger.js', 'persona-knowledge-page.js',
        'perspective-memory.js', 'player-continuity-page.js', 'player-ui-a11y.js',
        'privacy-forgetting-proof.js', 'prompt-budget-plan-page.js', 'prompt-budget-plan.js',
        'query-syntax-page.js', 'query-workbench-page.js', 'recall-bench-page.js', 'recall-citation-page.js',
        'recall-citation.js', 'recall-gold-bench.js', 'recall-quality-gate.js', 'recall-quality-loop.js',
        'recall-route-orchestrator.js', 'redaction-presets-page.js', 'redaction-presets.js',
        'relation-temperature-page.js', 'relationship-repair-response.js', 'replay-bookmarks-page.js',
        'replay-page.js', 'search-facets-page.js', 'search-facets.js', 'season-export-page.js',
        'secret-theater.js', 'session-replay-page.js', 'session-replay.js', 'shared-event-memory.js',
        'snapshot-diff-page.js', 'snapshot-row-diff.js', 'story-consistency-audit.js',
        'story-consistency-page.js', 'temporal-validity-workflow.js', 'time-capsule-page.js',
        'ui-seam-page.js', 'world-ledger-page.js', 'world-ledger-reader.js', 'worldline-readability-page.js'
    ], 33, '6b39ffca'],
    ['fn', ['i18nOf', 'runtimeOf'], ['i18n-runtime-page.js', 'player-pages-quality.js'], 216, '78ba9711'],
    ['fn', ['uni', 'union'], ['graph-view-model.js', 'worldline-readability-page.js'], 63, 'b744c1ba'],
    ['fn', ['same', 'sameJson'], ['correction-entry-page.js', 'param-calibration-page.js'], 47, 'd720633a'],
    ['fn', ['strOf', 'textOf'], ['archive-overview-page.js', 'budget-slider-page.js', 'chapter-arc-page.js', 'chronicle-page.js', 'cognitive-dual-time-page.js', 'config-effect-page.js', 'conflict-mediation-page.js', 'correction-entry-page.js', 'credibility-page.js', 'cross-archive-copy-page.js', 'dead-method-page.js', 'dossier-visibility-page.js', 'gameplay-preset-page.js', 'graph-diffusion-page.js', 'graph-explore-page.js', 'injection-transparency-page.js', 'legacy-entry-closeout-page.js', 'lore-crosscheck.js', 'material-pack.js', 'memory-card-page.js', 'memory-health-check-page.js', 'memory-mode-page.js', 'memory-share-page.js', 'migration-wizard-page.js', 'module-registry-page.js', 'param-calibration-page.js', 'perf-baseline-page.js', 'player-continuity-page.js', 'query-syntax-page.js', 'query-workbench-page.js', 'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js', 'return-gate.js', 'season-export-page.js', 'time-capsule-page.js', 'ui-seam-page.js', 'world-clock-page.js', 'world-ledger-page.js', 'worldline-readability-page.js'], 34, 'f62cdc24'],
    ['fn', ['fieldOf', 'numFieldOf'], [
        'aging-curve-page.js', 'first-run-tour-page.js', 'long-term-digest-page.js',
        'prompt-budget-plan-page.js', 'redaction-presets-page.js'
    ], 147, '8d6ee4a3']
];

/* ---- 破坏锚点（逐字取自真源，禁改；本档须逐字持有） ---- */
/* 取两条短而唯一的**声明行**做破坏坐标：体级多行锚点在真源里的缩进形态易漂（本轮已踩两次）。 */
const A_NUM = 'function numOrNull(v) ';                                    // snapshot-checkpoint.js（fn）
/* 体十批外提后 `_numOrNull` 的实现已搬到 engine-persistence-ops.js、index.js 只剩一行同字面量的
 *   委派桩（`_numOrNull(v) { const M = _moduleLib(…) }`）—— 故锚点改认**持有实现的那一侧**，
 *   否则 `__hostSurface()` 合并面上恒中 2 次（E1 唯一性红），而破坏 index.js 的桩又不改体、
 *   簇成员集合原地不动（C2 静默假绿）。 */
const A_NUM2 = '        _numOrNull(v) ';                                   // engine-persistence-ops.js（meth，另一成员）
const A_TO = '    function toNum(v) ';                                     // archive-shift.js（fn）
const A_PF = "const pFields = ['gender'";                                  // settings-page-memory.js（tab）
const A_SELF_LEN = 'assert.ok(self.length > 6000';
const A_SELF_LEDGER = 'const ALIAS_LEDGER = [';

const FILES = fs.readdirSync(ROOT)
    .filter((f) => f.endsWith('.js') && !f.endsWith('.bak'))
    .sort();

/* ══════════════ 判据体（纯函数：吃源码表，返回问题列表） ══════════════ */

/** 归一化：剥注释 → 折叠空白 → trim。与 v3280 / v3281 同口径（唯一真源 stripComments）。 */
const norm = (s) => stripComments(String(s)).replace(/\s+/g, ' ').trim();

/**
 * 配平取块（跳过引号 / 注释 / 字符串内转义）。
 * 为什么不能裸数花括号：体里的正则字面量或字符串可能含 `{`，裸计数会提前收口 ——
 *   于是两侧即使真漂移也可能「同样地被截断」而看起来相等。
 */
function blockFrom(src, startBrace) {
    let depth = 0, i = startBrace, quote = null, prevSig = '';
    const n = src.length;
    /* 唯一真源的「/ 是正则起始还是除号」判定（同 tests/_audit_lib.mjs 的 stripComments）：
     *   v3.335.0 给 index.js 加了一行正则字面量 `/[「“"](...)[」”"]/g`，
     *   其字符类里含 `"`；只跳字符串、不跳正则的旧实现会把它当成字符串起始，
     *   状态机从此失步 —— MemoryEngine 类体永不闭合（blockFrom → null），
     *   `_numOrNull` 不被枚举，同名不同体的副本面整片塌掉（本档自注释已声明要防这条）。 */
    const word = (end) => {
        let k = end;
        while (k > 0 && /[A-Za-z0-9_$]/.test(src[k - 1])) k--;
        return src.slice(k, end);
    };
    const REGEX_PREV = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '^', '~', '<', '>']);
    const REGEX_PREV_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'case', 'do', 'else', 'yield', 'await']);
    while (i < n) {
        const c = src[i];
        if (quote) {
            if (c === '\\') { i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; prevSig = c; i++; continue; }
        if (c === '/' && src[i + 1] === '/') { const e = src.indexOf(String.fromCharCode(10), i); i = e < 0 ? n : e + 1; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i); i = e < 0 ? n : e + 2; continue; }
        if (c === '/' && (REGEX_PREV.has(prevSig) || REGEX_PREV_WORD.has(word(i)))) {
            let j = i + 1, cls = false;
            while (j < n) {
                const d = src[j];
                if (d === '\\') { j += 2; continue; }
                if (d === '[') cls = true;
                else if (d === ']') cls = false;
                else if (d === '/' && !cls) { j++; break; }
                else if (d === String.fromCharCode(10)) break;
                j++;
            }
            i = j; prevSig = ')'; continue;
        }
        if ('{[('.includes(c)) { depth++; prevSig = c; i++; continue; }
        if ('}])'.includes(c)) { depth--; prevSig = c; if (depth === 0) return src.slice(startBrace + 1, i); i++; continue; }
        if (!/\s/.test(c)) prevSig = c;
        i++;
    }
    return null;
}

/** 跳过参数表，返回其后的 `{` 下标（找不到给 -1）。 */
function braceAfterParams(src, parenOpen) {
    let depth = 0, i = parenOpen, quote = null;
    const n = src.length;
    while (i < n) {
        const c = src[i];
        if (quote) {
            if (c === '\\') { i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
        if (c === '/' && src[i + 1] === '/') { const e = src.indexOf(String.fromCharCode(10), i); i = e < 0 ? n : e + 1; continue; }
        if (c === '(') { depth++; i++; continue; }
        if (c === ')') { depth--; if (depth === 0) break; i++; continue; }
        i++;
    }
    const j = src.indexOf('{', i);
    return j < 0 ? -1 : j;
}

const CLASS_RE = /(?:^|\n)[ \t]*class[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[^{]*\{/g;
const METH_RE = /(?:^|\n)[ \t]*(?:static[ \t]+)?(?:async[ \t]+)?(?:get[ \t]+|set[ \t]+)?([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\([^)]*\)[ \t]*\{/g;
const KW = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'do', 'else', 'try', 'new', 'typeof', 'await', 'delete', 'void']);
const FN_RE = /(?:^|\n)[ \t]*(?:async[ \t]+)?function[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\(/g;
const TAB_RE = /(?:^|\n)[ \t]*const[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=[ \t]*(?:Object\.freeze\(\s*)?(?:new\s+(?:Set|Map)\s*\(\s*)?([\[{])/g;
const ARR_RE = /(?:^|\n)[ \t]*const[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=[ \t]*(?:async[ \t]+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=>[ \t]*([^\n]*)/g;

/** 枚举某源码里三种形态的实现体 → [{kind, name, body}]。 */
function itemsOf(src) {
    const out = [];
    let m;
    FN_RE.lastIndex = 0;
    while ((m = FN_RE.exec(src)) !== null) {
        const j = braceAfterParams(src, m.index + m[0].length - 1);
        if (j < 0) continue;
        const b = blockFrom(src, j);
        if (b === null) continue;
        const nb = norm(b);
        if (nb.length >= MIN_BODY) out.push({ kind: 'fn', name: m[1], body: nb });
    }
    CLASS_RE.lastIndex = 0;
    while ((m = CLASS_RE.exec(src)) !== null) {
        const cb = blockFrom(src, m.index + m[0].length - 1);
        if (cb === null) continue;
        let mm; METH_RE.lastIndex = 0;
        while ((mm = METH_RE.exec(cb)) !== null) {
            if (KW.has(mm[1])) continue;
            const b = blockFrom(cb, mm.index + mm[0].length - 1);
            if (b === null) continue;
            const nb = norm(b);
            if (nb.length >= MIN_BODY) out.push({ kind: 'meth', name: mm[1], body: nb });
        }
    }
    TAB_RE.lastIndex = 0;
    while ((m = TAB_RE.exec(src)) !== null) {
        const i = m.index + m[0].length - 1;
        const b = (src[i] === '[' || src[i] === '{') ? blockFrom(src, i) : null;
        if (b === null) continue;
        const nb = norm(b);
        if (nb.length >= MIN_TAB) out.push({ kind: 'tab', name: m[1], body: nb });
    }
    ARR_RE.lastIndex = 0;
    while ((m = ARR_RE.exec(src)) !== null) {
        const nb = norm(m[2]);
        if (nb.length >= MIN_BODY) out.push({ kind: 'arr', name: m[1], body: nb });
    }
    return out;
}

/** 按**体**聚类，只留「跨 ≥2 文件、且名字互不相同」的簇 —— 这就是别名副本面。 */
function buildAliasClusters(srcMap) {
    const per = new Map();     // body -> [{file, name, kind}]
    for (const [f, src] of Object.entries(srcMap)) {
        for (const it of itemsOf(src)) {
            if (!per.has(it.body)) per.set(it.body, []);
            per.get(it.body).push({ file: f, name: it.name, kind: it.kind });
        }
    }
    const rows = [];
    for (const [body, list] of per) {
        const files = [...new Set(list.map((x) => x.file))].sort();
        if (files.length < 2) continue;
        const names = [...new Set(list.map((x) => x.name))].sort();
        if (names.length < 2) continue;          // 同名簇归 v3280 / v3281
        rows.push([list[0].kind, names, files, body.length, md5(body)]);
    }
    return rows;
}

/** 把簇压成可比对的键：kind|名字集|成员集|体长|md5。 */
const keyOf = (r) => [r[0], r[1].join('+'), r[2].join(','), r[3], r[4]].join('|');

/**
 * 真判据体：给定「全仓源码表」，返回问题列表；空数组 = 卫生。
 * @param {Object<string,string>} srcMap { 文件名: 源码 }
 * @param {Array} ledger 登记表（[kind, names, files, len, md5]）
 */
function judge(srcMap, ledger) {
    const P = [];
    const files = Object.keys(srcMap);
    const clusters = buildAliasClusters(srcMap);
    /* A. 枚举面：整仓必须真的被枚举（否则「0 别名簇」是空对空） */
    if (files.length < 60) P.push('A 枚举面失效：只扫到 ' + files.length + ' 个根级 .js（下限 60）');
    const items = files.reduce((a, f) => a + itemsOf(srcMap[f]).length, 0);
    if (items < MIN_ITEMS) P.push('A 枚举面失效：只枚举出 ' + items + ' 个实现体（下限 ' + MIN_ITEMS + '）');
    if (clusters.length < MIN_CLUSTERS) P.push('A 枚举面失效：只枚举出 ' + clusters.length + ' 个别名簇（下限 ' + MIN_CLUSTERS + '）');

    const disk = new Map(clusters.map((r) => [keyOf(r), r]));
    const decl = new Map(ledger.map((r) => [keyOf(r), r]));

    for (const [k, r] of disk) {
        if (!decl.has(k)) P.push('B1 新增未登记的别名副本（同体不同名）：' + r[0] + ' ' + r[1].join('/') + ' @[' + r[2].join(',') + '] md5=' + r[4]);
    }
    for (const [k, r] of decl) {
        if (!disk.has(k)) {
            P.push('B2 登记在案的别名副本已不再逐字相同（漂移）或已消失：'
                + r[0] + ' ' + r[1].join('/') + '（登记成员 [' + r[2].join(',') + '] md5=' + r[4] + '）');
            continue;
        }
        const got = disk.get(k);
        if (got[2].join(',') !== r[2].join(',')) {
            P.push('B2 ' + r[0] + ' ' + r[1].join('/') + ' 成员集合变了：登记 [' + r[2].join(',') + '] / 实测 [' + got[2].join(',') + ']');
        }
    }
    /* B3. 名字/成员不足以定位时点名（登记项自身退化） */
    for (const r of ledger) {
        if (new Set(r[1]).size !== r[1].length) P.push('B3 登记项的名字必须互不相同（否则它不是别名簇）：' + r[1].join('/'));
        if (r[2].length < 2) P.push('B3 登记项的成员文件必须 >= 2：' + r[1].join('/'));
    }
    return P;
}

/** 读盘：全仓根级 .js → { 文件名: 源码 }。 */
function readAll() {
    const m = {};
    for (const f of FILES) m[f] = read(f);
    return m;
}

const SELF_REL = path.join('tests', 'v3282_o7_alias_copy_ledger.test.mjs');

/* ══════════════ A. 结构面 ══════════════ */
test('v3282 A1. ★* 枚举面与登记表都在场（枚举失效时「0 别名簇」是空对空）', () => {
    assert.ok(FILES.length >= 60, '根级 .js 面须 >= 60 个（实 ' + FILES.length + '）');
    const items = FILES.reduce((a, f) => a + itemsOf(read(f)).length, 0);
    assert.ok(items >= MIN_ITEMS, '全仓实现体枚举须非空（实 ' + items + '，下限 ' + MIN_ITEMS + '）');
    assert.ok(ALIAS_LEDGER.length >= MIN_CLUSTERS, '登记表不得被清空（实 ' + ALIAS_LEDGER.length + ' 簇）');
    const seen = new Set();
    for (const [kind, names, files, len, h] of ALIAS_LEDGER) {
        assert.ok(['fn', 'meth', 'tab', 'arr'].includes(kind), '登记项形态须受控：' + kind);
        assert.ok(Array.isArray(names) && names.length >= 2, '别名簇须 >= 2 个名字：' + names.join('/'));
        assert.equal(new Set(names).size, names.length, '别名簇的名字必须互不相同（同名簇归 v3280/v3281）：' + names.join('/'));
        assert.ok(Array.isArray(files) && files.length >= 2, '成员文件须 >= 2：' + names.join('/'));
        for (const f of files) assert.ok(FILES.includes(f), '登记成员须是真根级 .js：' + f + '（在 ' + names.join('/') + ' 里）');
        assert.ok(Number.isInteger(len) && len > 0, '须登记体长：' + names.join('/'));
        assert.ok(/^[0-9a-f]{8}$/.test(h), '须登记体 md5(8)：' + names.join('/'));
        const k = kind + '|' + names.slice().sort().join('+') + '|' + files.slice().sort().join(',') + '|' + len + '|' + h;
        assert.ok(!seen.has(k), '同一簇不得重复登记：' + names.join('/'));
        seen.add(k);
    }
    ok('根级 ' + FILES.length + ' 个 .js；登记表 ' + ALIAS_LEDGER.length + ' 簇，名字集/成员集/体长/md5 格式全过');
});

/* ══════════════ B. 读盘实测 ══════════════ */
test('v3282 B1. ★★* 登记别名簇逐字副本与登记表双向一致（少一个成员即漂移）', () => {
    const problems = judge(readAll(), ALIAS_LEDGER);
    assert.deepEqual(problems, [], '盘上真源必须卫生：' + problems.join(' | '));
    ok('簇级双向一致；无新增未登记别名簇，无成员漂移');
});

test('v3282 B2. ★* 漂移可归因（成员缩水会点名，不是「有一簇不一样」）', () => {
    const mods = readAll();
    /* 把 settings-page-memory.js 的 pFields 改掉一个字符 —— 该文件必须从 keys/pFields 那一簇掉出去 */
    mods['settings-page-memory.js'] = breakSource(mods['settings-page-memory.js'], A_PF,
        "const pFields = ['genderX'", 'v3282_b2');
    const problems = judge(mods, ALIAS_LEDGER);
    assert.ok(problems.some((p) => p.includes('pFields')), '必须点名 pFields：' + problems.join(' | '));
    assert.ok(problems.some((p) => p.includes('settings-page-memory.js')), '归因必须点名掉出去的成员：' + problems.join(' | '));
    ok('改 settings-page-memory.js 的 pFields 一处字面量 -> judge 点名该簇成员集合变化');
});

/* ══════════════ C. 真源码破坏（三向） ══════════════ */
test('v3282 C1. ★* 改「取值门」簇成员（snapshot-checkpoint.js 的 numOrNull）-> 同一条 judge 翻红', () => {
    /* 替换文本刻意**不包含** A_NUM 作为前缀：A_NUM 无右边界，若写成 `A_NUM + 后缀`，
     *   `!includes(A_NUM)` 恒假（原串仍在新串里），可观察性断言会自相矛盾。 */
    const broken = breakSource(read('snapshot-checkpoint.js'), A_NUM,
        'function numOrNullX(v) ', 'v3282_c1');
    assert.ok(broken.includes('function numOrNullX(v) '), '破坏必须可观察（替换文本进场）');
    assert.equal(broken.includes(A_NUM), false, '破坏必须可观察（原锚点退出）');
    const mods = readAll();
    mods['snapshot-checkpoint.js'] = broken;
    const problems = judge(mods, ALIAS_LEDGER);
    assert.ok(problems.some((p) => p.includes('numOrNull')), '必须点名 numOrNull：' + problems.join(' | '));
    ok('改 snapshot-checkpoint.js 的 numOrNull -> judge 翻红（该簇成员缩水）');
});

test('v3282 C2. ★* 改另一族成员（engine-persistence-ops.js 的 _numOrNull / archive-shift.js 的 toNum）-> 同一条 judge 翻红', () => {
    const mods = readAll();
    mods['engine-persistence-ops.js'] = breakSource(mods['engine-persistence-ops.js'], A_NUM2, '        _numOrNullX(v) ', 'v3282_c2');
    let problems = judge(mods, ALIAS_LEDGER);
    assert.ok(problems.some((p) => p.includes('_numOrNull')), '必须点名 _numOrNull：' + problems.join(' | '));

    const mods2 = readAll();
    mods2['archive-shift.js'] = breakSource(mods2['archive-shift.js'], A_TO, '    function toNumX(v) ', 'v3282_c2b');
    problems = judge(mods2, ALIAS_LEDGER);
    assert.ok(problems.some((p) => p.includes('toNum')), '必须点名 toNum：' + problems.join(' | '));
    ok('改 engine-persistence-ops.js 的 _numOrNull / archive-shift.js 的 toNum -> judge 均翻红');
});

test('v3282 C3. ★* 凭空把同一段体抄到两个新名字下 -> judge 点名「新增未登记别名簇」', () => {
    const mods = readAll();
    const B = "function probeAliasFn(v) {\n  const n = Number(v);\n  if (!Number.isFinite(n)) return null;\n  return n > 1000 ? 1000 : n;\n}\n";
    mods['age-anchor.js'] = mods['age-anchor.js'] + '\n' + B;
    mods['crosslink.js'] = mods['crosslink.js'] + '\n' + B.replace('probeAliasFn', 'probeAliasTw');
    const problems = judge(mods, ALIAS_LEDGER);
    assert.ok(problems.some((p) => p.includes('B1') && p.includes('新增未登记')), '必须报新增未登记：' + problems.join(' | '));
    assert.ok(problems.some((p) => p.includes('probeAliasFn') || p.includes('probeAliasTw')), '归因须点名新簇：' + problems.join(' | '));
    ok('凭空抄一份到 age-anchor.js + crosslink.js -> judge 点名新增未登记别名簇');
});

/* ══════════════ D. 工具两向自证 ══════════════ */
test('v3282 D1. ★★* 工具两向自证：锚点 0 次/不唯一/同值替换必抛；原版判据真、破坏副本真红', () => {
    const src = read('snapshot-checkpoint.js');
    assert.throws(() => assertSingleHit(src, 'function 绝不存在的锚点', 'v3282_n0'), /锚点/, '锚点不存在必须抛');
    assert.throws(() => assertSingleHit(src, 'function ', 'v3282_nmany'), /锚点/, '锚点不唯一必须抛');
    assert.throws(() => breakSource(src, A_NUM, A_NUM, 'v3282_same'), /改变|替换/, '同值替换必须抛');
    const broken = breakSource(src, A_NUM, 'function numOrNullZ(v) ', 'v3282_db');
    assert.notEqual(src, broken, '破坏须真的改变源码');
    assert.deepEqual(judge(readAll(), ALIAS_LEDGER), [], '原版上同判据必须真成立');
    const mods = readAll();
    mods['snapshot-checkpoint.js'] = broken;
    assert.notDeepEqual(judge(mods, ALIAS_LEDGER), [], '破坏副本上同判据必须真翻红');
    ok('两向自证通过；原版判据真、破坏副本真红');
});

/* ══════════════ E. 判据纯度（H5） ══════════════ */
test('v3282 E1. ★* 判据纯度：破坏锚点字面量在本档各只声明一次，且真源上各恰中一次', () => {
    const self = read(SELF_REL);
    /* 计数用**转义形态**（`\n` 两字符）只是保险：本档刻意只用**单行**声明行做锚点
     *   （多行体级锚点的缩进形态易漂，本轮已踩两次）。若将来改成多行锚点，
     *   下面这条「无多行锚点」的断言会先红，提醒计数口径要重判。 */
    for (const [label, a] of [['NUM', A_NUM], ['NUM2', A_NUM2], ['TO', A_TO], ['PF', A_PF]]) {
        assert.equal(a.includes(String.fromCharCode(10)), false, label + ' 须是单行锚点（计数口径依赖此事实）');
        const esc = a.replace(/\n/g, '\\n');
        const n = self.split(esc).length - 1;
        assert.equal(n, 1, label + ' 锚点字面量在本档须恰好出现 1 次（实 ' + n + '）');
    }
    /* 坐标在各被破坏文件里唯一 —— E1 与 C1/C2/C3 用的是同一批常量，故下面也是那几段的定点证明。 */
    assertSingleHit(read('snapshot-checkpoint.js'), A_NUM, 'v3282_h1');
    assertSingleHit(read('engine-persistence-ops.js'), A_NUM2, 'v3282_h2');
    assertSingleHit(read('archive-shift.js'), A_TO, 'v3282_h3');
    assertSingleHit(__lsUI(f => read(f)), A_PF, 'v3282_h4');
    ok('4 个破坏锚点字面量各只声明一次；4 个坐标在真源上各恰中一次');
});

/* ══════════════ F. 自防护 + 三源 + 当版锚点 ══════════════ */
test('v3282 F1. * 自防护：登记表与判据自身不得被摘掉；O7 既有真源特征仍在场', () => {
    assert.ok(__hostSurface().includes('const VERSION = '), 'index.js 版本常量在场');
    assert.ok(__hostSurface().includes('rebindModuleDeps'), 'O7 第一批真源特征仍在场');
    assert.ok(read('snapshot-checkpoint.js').includes('numOrNull'), '本档第一簇的真源成员仍在场');
    const self = read(SELF_REL);
    const selfLen = self.length;
    assert.ok(selfLen > 6000, '本档自身不得被清空（实 ' + selfLen + ' 字符）');
    assert.ok(self.includes(A_SELF_LEDGER), '本档须逐字持有登记表锚点');
    assert.ok(self.includes(A_SELF_LEN), '本档须持有自防护锚点');
    ok('真源特征 / 登记表 / 本档自身均在位（' + selfLen + ' 字符）');
});

test('v3282 F2. * 三源同源，且本档恰锚当版（供版本守卫 V4 计数）', () => {
    const pkg = JSON.parse(read('package.json')).version;
    const man = JSON.parse(read('manifest.json')).version;
    const SQ = String.fromCharCode(39);
    const vnum = (s) => String(s).split('.').map((x) => Number(x)).join('.');
    assert.equal(pkg, man, 'package.json 与 manifest.json 版本一致');
    assert.ok(__hostSurface().includes('const VERSION = ' + SQ + pkg + SQ + ';'), 'index.js 版本常量与 package.json 一致');
    /* [v3.283.0 交棒] 本档写于 3.282.0；转下限锚：后续版本须 >= 它，不得把历史档锁成恰好等于当版。 */
    assert.ok(vnum(pkg) >= vnum('3.282.0'), '本档版本下界 3.282.0 不得被绕过（实 ' + pkg + '）');
    ok('三源同源；本档锚 v3.282.0');
});
