// tests/v3281_o7_module_copy_ledger.test.mjs — v3.281.0 O7 第四项（续）：模块↔模块副本面
// 主题：**模块之间**的逐字重复实现 —— 本仓既有的副本判据 100% 只覆盖「宿主 ↔ 模块」，
//   模块 ↔ 模块这一整面**从未被枚举过**。
//
//   【为什么本档存在（真缺口，逐条有读数）】
//     v3.280.0 的逐字副本台账（tests/v3280）查的是「宿主 index.js 内联实现 ↔ 根级模块同名实现」。
//     把同一套归一化口径（剥注释 + 折叠空白，真源 tests/_audit_lib.mjs）掉转**横向**用在模块之间，
//     实测 **28 个簇**逐字副本(v3.326.0 口径 —— 本刀补登 oneLine / floorOrNull / clip / labelOf 四簇后;
//     v3.317.0 口径为 24 簇(v3.313.0 / v3.317.0 两次补登后);v3.296.0 口径为 18 簇 / 63 对,建档时 15 簇 / 60 对,
//     X6/X7 两个新模块带来 numOf / keyOf 两簇，X1 的 evidence-query 带来 text 一簇），清一色两个族：
//
//       族 A「账本状态形状」
//         reject     六账版 6 模块 / 三账版 3 模块
//         result     六账版 6 模块 / 三账版 3 模块
//         record     4 模块      clone   3 模块
//         openCount  2 模块
//         remove     2 模块
//       族 B「哈希与文本原语」
//         hash32 3 模块（FNV-1a 32 位，模块注释自称「与 index.js hash32 逐字同构」）
//         fnv1a 3 模块 · textOf 3 模块 · stableStringify 2 模块
//         toSet 2 模块 · fpOf 2 模块 · normTime 2 模块
//
//     **这个面没有任何判据**：全仓扫一遍 tests/audit，唯一具备「反重复」语义的是
//     scan_ledger_contract.mjs 的 R3，而它只钉三个字面量（`revision: finite(`、
//     `.revision += 1`、本地 `function text(`）—— 上面这批簇里**只有 text 在它的射程内**
//     （R3 认出 text 正是「不该有两份」，但把「哪两份、是否已登记」留给本档，故本档须登记它）。
//     于是这 63 对里任何一对漂移，本仓没有任何东西会响（与 v3.279.0「形态面漏一类」
//     同族：判据的面漏一类，结论就完全反了）。
//
//   【与 v3280 的关系（不是重复建设，是补另一面）】
//     v3280 判「宿主 ↔ 模块」；本档判「模块 ↔ 模块」。两档共享同一套归一化口径
//     （都从 tests/_audit_lib.mjs 进口 stripComments），但枚举面与登记表各自独立 ——
//     一条登记在 v3280（如 hash32@branch-guard.js）与一条登记在本档（hash32 的模块簇）
//     说的是两件不同的事：前者「宿主一份、该模块一份」，后者「模块彼此各有一份」。
//
//   【判据（fail-closed，簇级双向）】
//     A  枚举面：模块面确实被横向比较（模块数下限 + 簇数下限），登记表与枚举簇**双向一致**
//     B  读盘实测：登记的各簇逐字相同；任一簇的成员集合变了即「漂移/消失」（红，且点名差异成员）
//     C  真源码破坏（三向）：改成员 A 的体 -> 该簇成员缩水；改另一族的成员 -> 同样；凭空抄一份 -> 新增未登记簇
//     D  工具两向自证：breakSource 的 0 次 / 不唯一 / 同值必抛；原版判据真、破坏副本真红
//     E  判据纯度 H5：三个破坏锚点字面量在本档各只声明一次，且真源上各恰中一次
//     F  自防护 + 三源同源 + 当版锚点
//
//   【边界（诚实）】
//     ① 本档只保证「登记在案的模块↔模块副本仍在、且新出现的必须登记」。它**不**判定
//        某一族应当收拢到哪 —— 族 A 有现成载体（ledger-entity.js 契约，其文件头已记
//        「原为六本账各自抄一份，逐字相同」并把 finite/text/names/revision/recordEvent/
//        copyHistory 六项收了上去），族 B 则没有任何现成载体（`hash32` 甚至被门禁
//        scan_witness_provenance 之类按**字面量逐字**要求，见下）；收拢与否取决于那些契约，
//        不是文本比对能得出的结论。
//     ② 同名不同体**必须分开成簇**：`reject`/`result` 各有两种形状（六账版带 `changed:false`、
//        三账版不带），合并成一簇会把「两种语义」的差异抹掉 —— 这正是 v3.243.0
//        「同形而不同义，比不同形更危险」那条留痕的同一个坑。
//     ③ 本档只覆盖 `function` 声明形态（与 v3280 同界）。类方法与常量表在 v3280 的
//        侦察里实测无模块级逐字副本，但**没有**常驻判据守着，故那里仍是已知的观测缺口。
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

/** 副本体长度下限：低于此长度不构成「实现副本」（1 行的转发包装不该被本档收进来）。 */
const MIN_BODY = 60;
/** 模块面下限（实 83）：低于此说明模块枚举失效，「0 簇」变成空对空。 */
const MIN_MODULES = 60;
/** 簇数下限(实 28):登记表被清空或枚举面塌陷时立刻红。 */
const MIN_CLUSTERS = 12;

/**
 * 登记表（唯一真源）。每条：[函数名, [成员模块], 体 md5(8), 这一簇为什么存在 / 为什么留多份]。
 * **成员集合与体 md5 都与磁盘实测同源**：新增/删除任一条、或任一成员的体漂移，
 * 本档 A/B 段会当场翻红（簇级双向判据）。
 */
const LEDGER = [
    /* [v3.490.0 · dossier-v1] 四个零依赖 IIFE 内核各自持一份取值/判形原语：本仓装载模型没有模块系统
     *   （extra_js 逐条 script 装载，模块间只能走 window 全局），收拢成一份等于「依赖另一块先挂载」，
     *   即本仓反过的跨模块静默读旧值形态。四簇由 B1 从盘上实测点名（md5 与成员集合同源，非手抄）。 */
    ['_schema', ['dossier-inject.js', 'dossier-parse.js', 'dossier-store.js'], 'dea2faa5',
        '取当前类别的列定义（KINDS[k] 与 byKind 索引）；三模块自足，避免「schema 没挂载就静默读空」'],
    ['_store', ['dossier-inject.js', 'dossier-parse.js'], '428e8732',
        '取/建类别节点（id → node）；两模块各持一份，不引 store 模块的私有结构'],
    ['s', ['dossier-inject.js', 'dossier-parse.js'], 'dc379cf7',
        '字符串化原语（非串给空串）；解析面与注入面对「没给」同口径'],
    ['s', ['dossier-schema.js', 'dossier-store.js'], 'e1f21a65',
        '同一体在 schema/store 各一份：schema 定列、store 写列，两层都要把值串化'],
    ['safeStr', ['era-handoff-draft.js', 'fact-correction-transaction.js', 'relationship-repair-response.js'], 'dc385445', '字符串安全转换原语；三模块自足避免跨模块静默读旧值'],
    ['_sanitizeStr', ['character-reinterpretation-versions.js', 'lore-version-conclusion-reconcile.js', 'scene-character-seating-partition.js'], '757a290a', '字符串净化原语；三模块各自持有独立作用域'],
    ['text', ['commitment-instance-lifecycle.js', 'knowledge-relay-chain.js', 'past-event-narration-compare.js'], '4dd05e42', '通用文本提取原语；各模块零依赖运行独立自足'],
    ['num', ['commitment-instance-lifecycle.js', 'knowledge-relay-chain.js'], 'd8bcc558', '通用数值归一原语；各模块独立运行避免跨模块耦合'],
    ['isObject', ['era-handoff-draft.js', 'fact-correction-transaction.js', 'relationship-repair-response.js'], '08ccd009', '纯对象校验原语；模块各自持有保持单文件自足性'],
    ['copy', ['era-handoff-draft.js', 'fact-correction-transaction.js', 'relationship-repair-response.js'], '28aebebd', '浅层对象复制原语；各模块独立使用不引全局共享'],

    ['reject', ['commitment-ledger.js', 'echo-ledger.js', 'parallel-ledger.js', 'recall-echo.js', 'secret-ledger.js', 'seed-ledger.js'], '8eb6fe95',
        '六账拒绝形状 {ok:false, reason, changed:false, state:normalize(state)}；契约 ledger-entity.js 的六项里没有它'],
    ['result', ['commitment-ledger.js', 'echo-ledger.js', 'parallel-ledger.js', 'recall-echo.js', 'secret-ledger.js', 'seed-ledger.js'], 'c1b0fedc',
        '六账成功形状 Object.assign({ok:true, state:normalize(state)}, extra)；同上，契约未收'],
    ['record', ['commitment-ledger.js', 'parallel-ledger.js', 'secret-ledger.js', 'seed-ledger.js'], 'b3290291',
        '一行转发 LE.recordEvent(item, event, {maxHistory: MAX_HISTORY, stampFloor: true})；四账的 maxHistory/stampFloor 恰好同值'],
    /* [v3.421.2 · L30-FA3] 第四种「状态克隆」形态：物业级深拷贝原语。
     *   floor-scrubber.js 与 memory-compaction.js 都是零依赖 IIFE（extra_js 逐条装载，模块间只能走 window 全局），
     *   收拢会把「本模块自足」换成「依赖另一块先挂载」——即本仓反复整治的跨模块静默读旧值形态。
     *   * 判据真抓到东西：本簇由 L30-FA3 的 floor-scrubber.js 引入，抬版时台账未同步，B1 当场报「新增未登记的模块·模块逐字副本」。 */
    ['clone', ['parallel-ledger.js', 'secret-ledger.js', 'seed-ledger.js'], 'd5d00b8d',
        '三账状态克隆 {version:1, seq:finite(...)||0, items:...map(copyItem)}；已走契约的 finite/copyItem，但形状各账自带'],
    ['reject', ['event-completeness.js', 'fact-version.js', 'repair-loop.js'], '42ee6084',
        '三账拒绝形状（多一个 changed:false、键序不同）—— **与六账版是两种语义，不得合并成簇**'],
    ['result', ['event-completeness.js', 'fact-version.js', 'repair-loop.js'], '297d1a0d',
        '三账成功形状 Object.assign({ok:true, changed:false, state:normalize(state)}, extra||{})'],
    ['hash32', ['branch-guard.js', 'evidence-source-locator.js', 'floor-ledger.js', 'summary-provenance.js'], '6b78dbb6',
        'FNV-1a 32 位双 hash；模块注释自称「与 index.js hash32 逐字同构……两端口径必须一致」，是**刻意声明**的副本'],
    /* ── [v3.488.0] 补登一簇：本版新模块 `frozen-archive-blocks.js` 与 `cache-safe-injection-segments.js` 逐字同源。
     *   * 判据**真抓到东西**（不是为过门禁而补登记）：落盘当版 B1 立刻报
     *   「新增未登记的模块·模块逐字副本：fnv1a#f112a31e（成员 cache-safe-injection-segments.js,frozen-archive-blocks.js）」。
     *   为什么留两份：与既有 fnv1a#3b85b86c 同族 —— 同一族 B「哈希原语」。两模块都是零依赖 IIFE
     *   （前缀缓存分段要算 orderHash、冻结分块要算 blockId，各自要一份定序指纹），
     *   收拢会把「本模块自足」换成「依赖兄弟模块先挂载」，即本仓反过的跨模块静默读旧值形态。 */
    /* ── [v3.421.0] 补登：以下 15 簇是 v3.361.0–v3.421.0 连续十余批新内核累积出来的，
     *   台账长期没跟上（B1 一直在报）。体 md5 与成员集合全部由盘上实测枚举得出。
     *   共同理由与既有各条同族：零依赖 IIFE 自持通用原语，收拢即让「本模块自足」
     *   变成「依赖兄弟模块先挂载」—— 那正是本仓反过的跨模块静默读旧值形态。 */
    ['fnv1a', ['model-response.js', 'stale-guard.js', 'turn-reconciler.js'], '3b85b86c',
        'FNV-1a（另一套：Math.imul 演进式常数），三个 SSE/陈旧守卫模块各一份'],
    ['textOf', ['branch-guard.js', 'floor-ledger.js', 'summary-provenance.js'], 'ca3a5c55',
        '取该楼当前显示页正文（swipe_id 决定页）；注释自称「与 index.js msgTextOf 同口径」'],
    ['stableStringify', ['stale-guard.js', 'turn-reconciler.js'], '91fe5f73',
        '稳定序列化（bigint / 键排序），两个守卫模块各一份'],
    ['toSet', ['dependency-closure.js', 'stale-guard.js'], '80015455',
        '字符串集合构造（trim + 去空），两个模块各一份'],
    ['fpOf', ['floor-ledger.js', 'summary-provenance.js'], '603ed1a3',
        '楼层指纹（is_user/swipe_id 派生），两模块各一份'],
    ['normTime', ['recall-artifact.js', 'task-inbox.js'], '3f9d48b6',
        '时间戳归一（有限且非负取整，否则回落），两模块各一份'],
    ['openCount', ['parallel-ledger.js', 'secret-ledger.js'], 'b0721608',
        '未了结计数 state.items.filter((item) => OPEN[item.status]).length；两账共用同一个 OPEN 形状'
        + '（seed-ledger 的计数判据是 item.status === \'open\' || \'advancing\'，故不在此簇）'],
    ['remove', ['parallel-ledger.js', 'secret-ledger.js'], '92e9360b',
        '按 ref 删除一条（normalize → find → splice → record 事件），两账各一份'],
    ['numOf', ['branch-semantics.js', 'volume-continuation.js'], 'e96e56ef',
        '取整有限数（未给给 null，不拿 0 冒充「就是 0」）。X6/X7 各自持一份是**声明过的**：\n'
        + 'volume-continuation.js 档头逐字写明「本模块自持一份，不引 X6 的常量 —— 跨模块引用\n'
        + '常量会把两处的抬版变成一处悄悄读旧值的静默错（v3.292 三份副本漂移那一族的同形风险）」'],
    /* ── [v3.487.0] 补登五簇：v3.478~v3.482 呈现层（ui-kit-core / ui-summary-tree / ui-floor-panel /
     *   ui-table / ui-json-tree / ui-form-controls / ui-data-panels / ui-settings-panel / ui-mem-workbench /
     *   ui-panel-seam）与 R24 的 window-plan / maintenance-schedule 留下的**取口原语**副本。
     *   这五簇由对应版本落盘时引入，当版**漏了同步本台账** —— B1 从 v3.478.0 起一直报「新增未登记的
     *   模块·模块逐字副本」，判据按设计生效，不是误报。体 md5 与成员集合全部由 B1 从盘上实测枚举得出，
     *   非手抄（本行 md5 就是 B1 报出来的五个）。
     *   为什么留多份：这五个都是**取口原语**（不是业务逻辑），每份 UI 模块都是零依赖 IIFE ——
     *   要能被单独 require、也要能在 CDN 装载面独立工作。把取口收拢成「引兄弟模块的一个函数」，
     *   等于给呈现件加了一条「对方先挂载」的隐式前置 —— 正是本仓反过的跨模块静默读旧值形态。
     *   与既有 `numOf` / `text` / `strOf` 簇是同一族理由，故按同族登记而不是收拢。 */
    ['keyOf', ['branch-canon.js', 'branch-semantics.js', 'fated-recall.js', 'lore-import.js', 'memory-package.js', 'story-annual.js', 'volume-continuation.js'], 'cb4883eb',
        '名字/键归一（去首尾空白；非串给空串）。同上：刻意各持一份，收拢会引入跨模块静默读旧值。\n'
        + '* **第三次补登（v3.313.0 轮）**：成员加 memory-package.js —— M-X8 自持一份（档头声明\n'
        + '与 X6/X7 同形同值），与「依赖模块先挂载」的静默读旧值形态同族，故不合并；体 md5 未变。'],
    /* [v3.472.0 · L22/R22 批] **第三个** numOrNull 簇：第二十二期十八件纯函数内核里，有七件各自持一份
     *   「数值归一」原语（future-letter / memory-archive-pack / memory-capsule / memory-checkup /
     *   memory-timeline / relation-milestone / sleep-consolidation），体 md5 28e37536 与上面两簇**都不同源**
     *   （那两簇的形态各自带不同的取值分支），故是**独立簇**而不是既有一簇加成员。
     *   七件都是零依赖 IIFE：档头声明不引兄弟模块的常量 —— 收拢会把「本模块自足」换成「依赖另一块
     *   先挂载」，即本仓反过的跨模块静默读旧值形态（与 v3.292 三份副本漂移同族风险）。
     *   体 md5 由 v3281 B1 从盘上实测枚举得出，不是手抄。
     *   * [v3.474.0] 七 -> 十二：v3.473.0 的 L23-X 五件内核（commitment-followthrough /
     *   cross-session-continuation / forgetting-explanation / memory-capacity-watermark /
     *   recall-ranking-explain）各自持**同一形态**的数值归一，体 md5 仍是 28e37536（与本簇同源，
     *   与另两簇不同源）—— 故按其自足纪律并入本簇，而不是给它们单开一条。
     *   这次是 B2 的「成员集合变了」当场点名的（登记七、实测十二），不是人去看盘。 */
    /* [v3.355.0 · M6-O1/M6-O5] 新增两个内核模块各持一份「数值归一」与「字符串列表归一」原语。
     *   两模块都是**零依赖纯函数 IIFE**（档头声明不引兄弟模块的常量，理由与 PRECHECK/PREVIEW、
     *   keyOf/strOf、numOrNull 既有簇同族）—— 跨模块引用常量会把两处的抬版变成一处悄悄读旧值的
     *   静默错（v3.292 三份副本漂移那一族的同形风险），故各持一份、不合并。
     *   * 判据真抓到东西（不是为过门禁而补登记）：这两簇由 v3.355.0 的两个新模块引入，
     *   抬版当时未同步本台账，B1 当场报「新增未登记的模块·模块逐字副本」。 */
    ['numOrNull', ['evidence-query.js', 'evidence-solver.js', 'fact-lifecycle.js', 'memory-center.js', 'memory-package.js', 'memory-tools-api.js', 'qa-thread.js', 'repair-settle.js', 'resolution-ladder.js', 'scene-orchestrator.js'], 'fe297bb9',
        '数值归一（没给 -> null；布尔/对象/函数 -> null，不拿 0 冒充「就是 0」）。\n'
        + '**为什么留两份**：与 text 簇同族 —— 它是**通用数值原语**，不是账本条目结构的取值代码。\n'
        + '两模块的装载时机与存活期互不包含（统一信封层可缺席而内核查询在，反之亦然），\n'
        + '收拢会把「本模块自足」换成「依赖另一个模块先挂载」，即本仓反过的「跨模块静默读旧值」形态。\n'
        + '* 本行是补登：该簇由 v3.305.0 的 memory-tools-api.js 引入，当时未同步本台账，\n'
        + 'v3.307.0 跑 v3281 时当场抓到（B1 新增未登记副本）——判据按设计生效，不是误报。\n'
        + '* **第二次补登（v3.312.0 轮）**：成员由两份涨到五份 —— v3.310.0 的 memory-center.js、\n'
        + 'v3.311.0 的 repair-settle.js、v3.312.0 的 fact-lifecycle.js 各持一份同形原语，\n'
        + '而 v3.310.0 / v3.311.0 两次抬版**漏了同步本台账**（本档自那时起恒红，\n'
        + '与「抬版牵连面必须逐项核」那条教训同族，见 CHANGELOG v3.311.0 三条连带）。\n'
        + '三份新的**为什么留**：三者与既有两模块的装载时机互不包含（统一信封层 / 落定面 /\n'
        + '生命周期面各自可缺席），且都是**通用数值 / 文本原语**而非账本条目结构取值代码 ——\n'
        + '收拢会把「本模块自足」换成「依赖另一个模块先挂载」。（体 md5 未变 -> 逐字同源仍在。）\n'
        + '* **第三次补登（v3.313.0 轮）**：成员加 memory-package.js —— M-X8 的数值原语自持一份，\n'
        + '理由同前（通用数值原语、装载时机互不包含）。'],
    /* [v3.355.0 · M6-O1/M6-O5] 新增两个内核模块各持一份「数值归一」与「字符串列表归一」原语。
     *   两模块都是**零依赖纯函数 IIFE**（档头声明不引兄弟模块的常量，理由与 PRECHECK/PREVIEW、
     *   keyOf/strOf、numOrNull 既有簇同族）—— 跨模块引用常量会把两处的抬版变成一处悄悄读旧值的
     *   静默错（v3.292 三份副本漂移那一族的同形风险），故各持一份、不合并。
     *   * 判据真抓到东西（不是为过门禁而补登记）：这两簇由 v3.355.0 的两个新模块引入，
     *   抬版当时未同步本台账，B1 当场报「新增未登记的模块↔模块逐字副本」。 */
    ['numOrNull', ['dual-time.js', 'experience-rebuild.js'], 'dbac9c0d',
     '数值归一（没给 -> null；布尔/对象/函数 -> null，不拿 0 冒充「就是 0」）。\n'
     + '* **第四次补登（v3.355.0 轮）**：成员加 dual-time.js 与 experience-rebuild.js —— M6-O5 双时间与\n'
     + 'M6-O1 连续经历两模块各自持一份（两模块零依赖 IIFE，装载时机与存活期互不包含）。\n'
     + '**为什么留多份**：与既有 numOrNull 簇同族 —— 它是**通用数值原语**，不是账本条目结构的取值代码；\n'
     + '收拢会把「本模块自足」换成「依赖另一个模块先挂载」，即本仓反过的「跨模块静默读旧值」形态。'],
    /* [v3.472.0 · L22/R22 批] **第三个** numOrNull 簇：第二十二期十八件纯函数内核里，有七件各自持一份
     *   「数值归一」原语（future-letter / memory-archive-pack / memory-capsule / memory-checkup /
     *   memory-timeline / relation-milestone / sleep-consolidation），体 md5 28e37536 与上面两簇**都不同源**
     *   （那两簇的形态各自带不同的取值分支），故是**独立簇**而不是既有一簇加成员。
     *   七件都是零依赖 IIFE：档头声明不引兄弟模块的常量 —— 收拢会把「本模块自足」换成「依赖另一块
     *   先挂载」，即本仓反过的跨模块静默读旧值形态（与 v3.292 三份副本漂移同族风险）。
     *   体 md5 由 v3281 B1 从盘上实测枚举得出，不是手抄。
     *   * [v3.474.0] 七 → 十二：v3.473.0 的 L23-X 五件内核（commitment-followthrough /
     *   cross-session-continuation / forgetting-explanation / memory-capacity-watermark /
     *   recall-ranking-explain）各自持**同一形态**的数值归一，体 md5 仍是 28e37536（与本簇同源，
     *   与另两簇不同源）—— 故按其自足纪律并入本簇，而不是给它们单开一条。
     *   这次是 B2 的「成员集合变了」当场点名的（登记七、实测十二），不是人去看盘。 */
    ['numOrNull', ['commitment-followthrough.js', 'cross-session-continuation.js', 'floor-scrubber-page.js',
            'forgetting-explanation.js', 'future-letter.js', 'memory-archive-pack.js',
            'memory-capacity-watermark.js', 'memory-capsule.js', 'memory-checkup.js',
            'memory-compaction.js', 'memory-timeline.js', 'recall-bench-page.js',
            'recall-ranking-explain.js', 'relation-milestone.js', 'sleep-consolidation.js'], '28e37536',
        '数值归一（没给 -> null；布尔/对象/函数 -> null，不拿 0 冒充「就是 0」）。\n'
        + '**为什么留十二份**：与上面两个 numOrNull 簇同族 —— 它是**通用数值原语**，不是账本条目结构的取值代码；\n'
        + '十二件内核的装载时机与存活期互不包含（任一件 callback 可缺席而其余在），\n'
        + '收拢会把「本模块自足」换成「依赖另一块先挂载」。\n'
        + '* **当版自报（v3.474.0 轮）**：L23-X 五件与本簇同源并入；抬版时未同步本台账则 B2 当场点名。'],
    /* [v3.439.0 · L13 期内] **第二个** strList 簇：evidence-solver.js 与 scene-orchestrator.js
     *   各持一份「字符串列表归一」，体与上面 dual-time/experience-rebuild 那一簇**不同源**
     *   （那一簇带 `cap` 上限截断，这一簇不吃 cap），故是**独立簇**而不是既有一簇加成员。
     *   两者同为**零依赖 IIFE**，档头声明不引兄弟模块的原语 —— 收拢会把「本模块自足」换成
     *   「依赖另一块先挂载」，即本仓反过的跨模块静默读旧值形态。
     *   * 判据真抓到东西：本簇由既有两模块（非本期新增代码）构成，此前未登记，B1 当场点名。 */
    ['strList', ['evidence-solver.js', 'scene-orchestrator.js'], 'aaeaf29c',
     '字符串列表归一（逐项文本化 + 去重；非数组 -> 空列表）。\n'
     + '**为什么留两份**：与 numOrNull / strOf 同族 —— 通用取值原语，两模块装载时机互不包含\n'
     + '（命题裁决面可缺席而场景编排在，反之亦然），收拢即引入跨模块静默读旧值。\n'
     + '* 与上面 dual-time/experience-rebuild 的 strList **不是同一体**（那一版带上限截断），已实测分开登记。'],
    ['strList', ['dual-time.js', 'experience-rebuild.js'], 'f811248b',
     '字符串列表归一（逐项文本化 + 去重 + 上限截断；非数组 -> 空列表）。\n'
     + '* **当版新登（v3.355.0 轮）**：由 M6-O1/M6-O5 两个新内核引入，此前全仓无同体副本，\n'
     + '故是**新簇**（不是既有簇加成员）。两模块各持一份的理由同上：零依赖 IIFE 不引兄弟模块常量，\n'
     + '收拢即引入跨模块静默读旧值。判据真抓到东西（B1 当场报「新增未登记」）。'],
    ['strOf', ['branch-canon.js', 'fated-recall.js', 'lore-import.js', 'memory-package.js', 'story-annual.js', 'volume-continuation.js'], 'c43bf88e',
        '文本化（缺省空串）。\n'
        + '**为什么留两份**：与 keyOf/numOrNull 同族 —— 通用文本原语，两模块装载时机互不包含\n'
        + '（X8 包面可缺席而 X7 卷接续在，反之亦然），收拢会引入跨模块静默读旧值。\n'
        + '* 本行是**当版自报**：v3.313.0 · M-X8 与簇同批落盘、同批登记。（注：volume-continuation 的 strOf\n'
        + '与 recall-explain 的不同体，故与 keyOf/strOf 别名簇是两簇。）'],
    ['text', ['evidence-query.js', 'evidence-workbench.js', 'memory-center.js', 'repair-settle.js'], 'fb00e488',
        '空白归一 + 可选截断的文本原语（v3.296.0 X1 的结构化查询与 v3.214.0 工作台各持一份）。\n'
        + '**为什么留两份**：它是**通用文本原语**，不是账本条目结构的取值代码 —— evidence-query 档头\n'
        + '声明「条目结构不在这里再声明一遍」指的是**哪本账取哪个字段**（那部分走 opts.ledgers 复用\n'
        + '工作台的 LEDGERS 表），而 text() 只吃一个值、不认识任何账本字段。两模块的装载时机与\n'
        + '存活期互不包含（工作台可缺席而查询在），把查询面改成从工作台取这个原语，会把\n'
        + '「本模块自足」换成「依赖另一个模块先挂载」——那正是本仓反过的「跨模块静默读旧值」形态。\n'
        + '* **补登（v3.312.0 轮）**：成员加 memory-center.js（v3.310.0）与 repair-settle.js\n'
        + '（v3.311.0）—— 两次抬版漏同步本台账；两份新的同属「通用文本原语、装载时机互不包含」，\n'
        + '留多份的理由与上句同。体 md5 未变 -> 逐字同源仍在。'],
    ['maskSecretBody', ['branch-semantics.js', 'volume-continuation.js'], '2fc2b5d4',
        '剥掉一个值顶层的秘密正文键（`secret` / `secretText` / `secretBody` -> 站位串\n'
        + '`SECRET_MASK`），只读不改调用方的对象（含正文时才浅拷贝）。\n'
        + '**为什么留两份**：与 `numOf` / `keyOf` 簇**同族**（同样是 X6 / X7 两模块各持一份）——\n'
        + '它是**通用对象原语**（按键名机械剥），不是「账本条目结构长什么样」那类取值代码；\n'
        + '而两模块的装载时机与存活期互不包含（X6 缺席而 X7 在，反之亦然），把 X5 改成从 X6 取\n'
        + '这个原语，会把「本模块自足」换成「依赖另一个模块先挂载」——那正是本仓反过的\n'
        + '「跨模块静默读旧值」形态（volume-continuation.js 档头对 `numOf` 逐字声明过同一理由）。\n'
        + '* 本行是**当版自报**（不是事后补登）：v3.308.0 · M-O8 第三刀同时给两模块加的这一份，\n'
        + '与簇同批落盘、同批登记。**两份的站位串必须是同一句**（`SECRET_MASK` 走公共面），\n'
        + '由 v3308 H1 把守（下游不必认两句）。'],
    ['_t', ['extract-feedback.js', 'knowledge-preview.js'], 'bc94705d',
        '控制字符剥离（C0 控制符 + DEL）+ trim + 可选截断的文本原语。\n'
        + '**为什么留两份**：与 text / numOrNull 族同形 —— 它是**通用文本原语**，只吃一个值、\n'
        + '不认识任何账本字段；两模块装载时机互不包含（预览面可缺席而反馈面在，反之亦然），\n'
        + '收拢会把「本模块自足」换成「依赖另一个模块先挂载」（本仓反过的跨模块静默读旧值）。\n'
        + '* **补登（v3.317.0 轮）**：该簇由 v3.316.0 · M-X7 引入（extract-feedback.js 自持一份），\n'
        + '当次抬版**漏了同步本台账** —— 在干净基线 3d54b62 上单跑本档同样翻红（取证：非本刀引入），\n'
        + '与 numOrNull / text 两次补登是同一族教训（抬版牵连面必须逐项核）。体 md5 与磁盘同源。'],
    ['_floorOf', ['extract-feedback.js', 'knowledge-preview.js'], '6fe7a611',
        '数值归一（number 或非空整数字串 -> trunc；其余如实 null，**不编 0**）。\n'
        + '**为什么留两份**：与 numOf / numOrNull 族同形 —— 通用数值原语；两模块装载时机互不包含。\n'
        + '* **补登（v3.317.0 轮）**：与 _t 同批同源（v3.316.0 · M-X7 抬版漏同步，基线即红）。'],
    ['surfaceDigest', ['extract-feedback.js', 'knowledge-preview.js', 'project-registry.js'], '445c2513',
        '导出面指纹（导出名排序 + 值级形态 -> FNV-1a 32 位摘要，返回 {names, count, digest}）。\n'
        + '**为什么留三份**：导出面指纹是**模块自证**用的原语（每模块对自己的 api 算一遍），\n'
        + '天然随模块走 —— 收拢成一份等于让「每个模块自证」变成「所有模块共用一个自证器」，\n'
        + '那会把「指纹反映本模块导出面」这件事抹掉。三模块装载时机互不包含，同族理由同上。\n'
        + '* **补登（v3.317.0 轮）**：本刀 M-X3 给 project-registry.js 加第三份（同形同值），\n'
        + '与簇同批落盘、同批登记（前两份为 v3.315.0 / v3.316.0 遗留，基线即红）。'],
    /* [v3.347.0 · M4-X9] 内核 `lore-crosscheck.js`(资料与剧情分区的联合查证)自持的
     *   **逐字符版**单行化原语 `oneLine`(体 md5 与 `material-pack.js` 逐字同源;
     *   与既有正则版 `e41493e8` 簇**体不同,不并入那簇**)。
     *   **为什么留两份**:本面与 X8 同为**零依赖 IIFE**,按仓内先例自持通用原语
     *   (不引兄弟模块 —— 跨模块引用会把两处抬版变成一处悄悄读旧值);
     *   两模块装载时机与存活期互不包含(材料包面可缺席而资料对照面在,反之亦然)。
     *   * 本簇是**当版自报**(与簇同批落盘、同批登记),体 md5 由 v3281 B1 从盘上实测枚举得出。 */
    ['oneLine', ['causal-chain.js', 'correction-plan.js', 'extraction-driver.js', 'narrative-layer.js', 'perspective-card.js', 'relation-history.js', 'relation-mutual.js', 'testimony-board.js'], 'e41493e8',
        '单行化文本原语(空白折叠 + trim)。' +
        '**为什么留六份**:与 text / numOrNull / _t 簇**同族** —— 它是**通用文本原语**,只吃一个值、' +
        '不认识任何账本字段;六模块的装载时机与存活期互不包含(关系史 / 因果链 / 视角卡 / 校正方案 /' +
        '抽取驱动 / 双向对账各自可缺席),收拢会把「本模块自足」换成「依赖另一个模块先挂载」' +
        '(本仓反过的跨模块静默读旧值)。' +
        '* **补登(v3.326.0 轮)**:该簇由 v3.323.0(C 包三模块)+ v3.324.0(D 包两模块)+ 更早的' +
        'relation-mutual.js 共同累积而成,**前两次抬版都漏了同步本台账**(与 numOrNull / text /' +
        '_t 三次补登同族)。本行在干净基线 afb6071 上单跑本档同样翻红(取证:非本刀引入)。体 md5 与磁盘同源。'],
    ['floorOrNull', ['causal-chain.js', 'correction-plan.js', 'extraction-driver.js', 'perspective-card.js', 'relation-history.js', 'testimony-board.js'], '245e905a',
        '楼层归一原语(数字 / 非空数字串 -> 截断;布尔 / 对象 / 空串 / 负数 -> null,不拿 0 冒充「就是 0」' +
        '—— 0 在本插件是合法楼层,与本仓 floorOrNull 既有口径逐字同源)。' +
        '**为什么留五份**:与 numOrNull / numOf / _floorOf 簇同族 —— 通用数值原语,五模块装载时机互不包含。' +
        '* **补登(v3.326.0 轮)**:与 oneLine 同批同源(前两次抬版漏同步,基线即红)。'],
    ['clip', ['causal-chain.js', 'material-pack.js', 'narrative-layer.js', 'perspective-card.js', 'return-gate.js', 'testimony-board.js'], '3a8dfbfa',
        '截断包装(先 oneLine 再按 n 截;n 假值即不截)。' +
        '**为什么留两份**:它**依赖同模块自持的 oneLine**,收拢成一份等于让两模块同时失去自足性。' +
        '两模块装载时机互不包含(因果链可缺席而视角卡在)。' +
        '* **补登(v3.326.0 轮)**:与 oneLine 同批同源(v3.324.0 落盘时漏同步本台账)。'],
    ['labelOf', ['relation-history.js', 'relation-mutual.js'], 'be116037',
        '关系边标签取值(oneLine(label | relation | type) 为空则回退「相关」)。' +
        '**为什么留两份**:与 oneLine 同族 —— 通用取值原语 + 依赖本模块自持的 oneLine;' +
        '两模块装载时机互不包含(关系变化史可缺席而双向对账在,反之亦然)。' +
        '* **补登(v3.326.0 轮)**:该簇由 v3.323.0 与 v3.219.0 两模块累积而成,前两次抬版漏同步本台账。'],
    ['clip', ['branch-canon.js', 'fated-recall.js', 'lore-import.js'], '7deb1a40',
        '按上限截断并接省略号。三模块装载时机互不包含;两副本的体逐字相同(7deb1a40)。'
        + '* 本行是当版自报:v3.328.0 · F 包两模块与 lore-import 同形同源,同批登记。'],
    ['maskSecretBody', ['branch-canon.js', 'fated-recall.js'], 'bb59e1c2',
        '剥掉一个值顶层的秘密正文键(只读、不改调用方对象)。与 branch-semantics / volume-continuation'
        + '那一份**同族**(通用对象原语 + 按模块自持),但体不同(本两份是多取 keys 参数的变体)。'
        + '* 本行是当版自报:v3.328.0 · F 包两模块同批引入并同批登记。'],
    ['hash32', ['branch-canon.js', 'fated-recall.js', 'lore-import.js', 'story-annual.js'], '7a914ed7',
        'FNV-1a 32 位(体长 173;与既有三份的 187 体不同,不并入那簇)。两模块零依赖自持一份,理由见上方注释。'],
    ['arrOf', ['branch-canon.js', 'fated-recall.js', 'lore-import.js', 'memory-package.js', 'story-annual.js'], '0c294a84',
        '数组归一(非数组 -> 空数组)。通用容器原语;三模块装载时机互不包含(memory-package 早于本两模块存在)。'
        + '* 本行是当版自报:v3.327.0 · E 包两模块与 memory-package 同形同值,第三次成员由本刀引入并同批登记。'],

    ['normOf', ['narrative-layer.js', 'testimony-board.js'], '6b485d94',
        '事实取值归一的「取数口」(缺省回落自持口径,不引兄弟模块)。'
        + '**为什么留两份**:与 oneLine / clip / numOrNull 同族 —— 通用取值原语;'
        + '两模块装载时机与存活期互不包含(叙事层判定面可缺席而证词面在,反之亦然),'
        + '收拢会把「本模块自足」换成「依赖另一个模块先挂载」(本仓反过的跨模块静默读旧值)。'
        + '* 本行是**当版自报**(与簇同批落盘、同批登记):v3.344.0 · M4-X6 的'
        + 'narrative-layer.js 按仓内先例自持一份同形同值原语,体 md5 与磁盘同源。'],
    ['hasPercentKey', ['lore-crosscheck.js', 'material-pack.js', 'narrative-layer.js', 'return-gate.js', 'testimony-board.js'], '680c21ac',
        '自证用的「不许出现百分比键」递归探针(纯只读,不改调用方对象)。'
        + '**为什么留两份**:它是**自检原语** —— 每个模块对**自己的**导出面各算一遍'
        + '「有没有百分比读数」,收拢成一份等于让两个模块的自证变成一次共用判断;'
        + '两模块装载时机互不包含。'
        + '* 本行是**当版自报**(与簇同批落盘、同批登记),体 md5 与磁盘同源。'],
    /* [v3.346.0 · M4-X8] 内核 `material-pack.js`(按下一幕任务组织的材料包面)自持的**通用原语族**,
     *   与 `return-gate.js` 逐字同源(体 md5 由 v3281 B1 从盘上实测枚举得出)。
     *   **为什么留两份**:本面与 X7 同为**零依赖 IIFE**,按仓内先例自持通用原语
     *   (不引兄弟模块 —— 跨模块引用会把两处抬版变成一处悄悄读旧值);
     *   两模块装载时机与存活期互不包含(控频闸面可缺席而材料包面在,反之亦然)。
     *   * 本批五簇是**当版自报**(与簇同批落盘、同批登记)。 */
    ['numOr', ['lore-crosscheck.js', 'material-pack.js', 'return-gate.js'], '2c5e5673',
        '数值归一(没给 / 布尔 / 对象 / 函数 -> 缺省值,**不拿 0 冒充「就是 0」**)。同族理由见上。'],
    ['hash32', ['lore-crosscheck.js', 'material-pack.js', 'return-gate.js'], 'f809e7a3',
        'FNV-1a 32 位(与既有 hash32 三簇**体不同**,不并入那几簇)。同族理由见上。'],
    /* ── [v3.439.0] 补登一簇：本版新内核 `pov-projection.js` 与 `knowledge-trace.js` 逐字同源。
     *   * 判据**真抓到东西**（不是为过门禁而补登记）：v3439 落盘当版 B1 立刻报
     *   「新增未登记的模块·模块逐字副本：floorOf#6fe7a611（成员 knowledge-trace.js,pov-projection.js）」，
     *   同时 D1「原版上同判据必须真成立」也跟着红 —— 两条判据从两侧同时点名，属按设计生效。
     *   为什么留两份：pov-projection 是**零依赖 IIFE**（要能被单独 require、也要能在 CDN 加载面同形），
     *   它的时点过滤要在「楼层读不到 -> return null」上与 knowledge-trace 走同一口径
     *   （本仓 §取数门：`Number.isFinite` / 数字串才认，其余如实 null，**绝不编 0** ——
     *   0 是「第 0 楼」这个真实读数）。收拢成跨模块引用会让「投影面自足」变成
     *   「依赖知识轨迹先挂载」，正是本仓反过的跨模块静默读旧值形态。
     *   体 md5 由 v3281 B1 从盘上实测枚举得出，非手抄。 */
    ['floorOf', ['lore-crosscheck.js', 'material-pack.js', 'return-gate.js'], '4ae433b8',
        '楼层归一(数字 / 非空整数串 -> 截断;其余如实 null,**不编 0** —— 0 是合法楼层)。同族理由见上。'],
    ['sameValue', ['lore-crosscheck.js', 'material-pack.js', 'return-gate.js'], '353f1dc1',
        '同值判定(原始值直接比;对象按稳定序列化比)。同族理由见上。'],
    ['safe', ['lore-crosscheck.js', 'material-pack.js', 'return-gate.js'], 'ba830733',
        '试算(绝不外抛:坏实现一律回落 fallback)。同族理由见上。'],

    /* [v3.347.0 · M4-X9] 内核 `lore-crosscheck.js`(资料与剧情分区的联合查证)自持的
     *   **逐字符版**单行化原语 `oneLine`(体 md5 与 `material-pack.js` 逐字同源;
     *   与既有正则版 `e41493e8` 簇**体不同,不并入那簇**)。
     *   **为什么留两份**:本面与 X8 同为**零依赖 IIFE**,按仓内先例自持通用原语
     *   (不引兄弟模块 —— 跨模块引用会把两处抬版变成一处悄悄读旧值);
     *   两模块装载时机与存活期互不包含(材料包面可缺席而资料对照面在,反之亦然)。
     *   * 本簇是**当版自报**(与簇同批落盘、同批登记),体 md5 由 v3281 B1 从盘上实测枚举得出。 */
    ['oneLine', ['lore-crosscheck.js', 'material-pack.js'], '7bceeae5',
        '单行化文本原语(**逐字符版**,非正则:零反斜杠构造)。同族理由见上。'],
    ['text', ['hypothesis-workspace.js', 'impact-preview.js', 'research-collection.js'], '6eaf8246',
        '空白归一 + 可选截断的文本原语(**逐字符版**,与 text#fb00e488 正则版不同源)。\\n'
        + '**为什么留三份**：与 text / oneLine / numOrNull 族同形 —— 通用文本原语,\\n'
        + '三模块装载时机互不包含(假设工作集可缺席而影响预览在,反之亦然)。\\n'
        + '* **当版自报(v3.353.0 轮)**:三新模块同批落盘、同批登记,体 md5 由 v3281 B1 从盘上实测枚举得出。'],
    /* ── [v3.421.0] 补登：以下 15 簇是 v3.361.0–v3.421.0 连续十余批新内核累积出来的，
     *   台账长期没跟上（B1 一直在报）。体 md5 与成员集合全部由盘上实测枚举得出。
     *   共同理由与既有各条同族：零依赖 IIFE 自持通用原语，收拢即让「本模块自足」
     *   变成「依赖兄弟模块先挂载」—— 那正是本仓反过的跨模块静默读旧值形态。 */
    /* ── [v3.488.0] 补登一簇：本版新模块 `frozen-archive-blocks.js` 与 `cache-safe-injection-segments.js` 逐字同源。
     *   * 判据**真抓到东西**（不是为过门禁而补登记）：落盘当版 B1 立刻报
     *   「新增未登记的模块↔模块逐字副本：fnv1a#f112a31e（成员 cache-safe-injection-segments.js,frozen-archive-blocks.js）」。
     *   为什么留两份：与既有 fnv1a#3b85b86c 同族 —— 同一族 B「哈希原语」。两模块都是零依赖 IIFE
     *   （前缀缓存分段要算 orderHash、冻结分块要算 blockId，各自要一份定序指纹），
     *   收拢会把「本模块自足」换成「依赖兄弟模块先挂载」，即本仓反过的跨模块静默读旧值形态。 */
    ['fnv1a', ['cache-safe-injection-segments.js', 'frozen-archive-blocks.js', 'memory-portability.js'], 'f112a31e',
        'FNV-1a 32 位定序指纹原语：前缀缓存分段的 orderHash 与冻结分块的 blockId 各自要一份。\n'
        + '**为什么留两份**：零依赖 IIFE 自持通用哈希原语，装载时机互不包含（注入分段层可缺席而冻结档在，反之亦然）。\n'
        + '* 本行是补登：该簇由 v3.488.0 的 frozen-archive-blocks.js 引入，落盘当版 v3281 B1 当场报出。'],
    ['_clone', ['conditional-consequence.js', 'continuous-research.js', 'institutional-memory.js'], '66b1b557', '深拷贝原语（JSON 往返 + 类型兜底）。三人格剧场面各自零依赖自持一份。'],
    ['_evidenceQueryLib', ['engine-qa-tools.js', 'engine-repair-ops.js'], '808771e0', '取库口（证据查询面）。与 engine-repair-ops 同批外提，各自自持一份取库口。'],
    ['_moduleLib', ['engine-qa-tools.js', 'engine-repair-ops.js'], '7d15b80f', '**外提批次的基础设施桩**：同批被拆出的 engine-*.js 各自要一份 `_moduleLib` 才能取库，而模块面拿不到宿主闭包 -> 按先例自持。收拢会让每个 engine 模块都依赖某个兄弟模块先挂载。'],
    ['_moduleLib', ['engine-execution-pipeline.js', 'engine-persistence-ops.js'], '827094c0', '**外提批次的基础设施桩**：同批被拆出的 engine-*.js 各自要一份 `_moduleLib` 才能取库，而模块面拿不到宿主闭包 -> 按先例自持。收拢会让每个 engine 模块都依赖某个兄弟模块先挂载。'],
    ['_s', ['recall-reinterpretation.js', 'symbolic-evolution.js'], 'f1010b60', '文本化原语（缺省空串）。召回重释面与符号演化面各自自持。'],
    ['bindDeps', ['engine-execution-pipeline.js', 'engine-persistence-ops.js'], '83cac060', '同上的依赖绑定桩（`_moduleLib` 的成对件，绑 errLog/log/PLUGIN_NAME）。同族理由见上。'],
    ['bindDeps', ['engine-qa-tools.js', 'engine-repair-ops.js', 'engine-story-annual.js'], 'ae725efd', '同上的依赖绑定桩（`_moduleLib` 的成对件，绑 errLog/log/PLUGIN_NAME）。同族理由见上。'],
    ['clampStrength', ['strength-policy.js', 'strength-proposal.js'], '0c506089', '强度裁剪原语（夹在 0..1 并保底）。策略面与提案面同批落盘、各自自持。'],
    ['cloneDeep', ['curated-exhibition-bench.js', 'memory-inspiration-desk.js', 'playable-archive-engine.js'], '42973229', '深拷贝原语（递归 + 环检测）。三人格剧场面装载时机互不包含，收拢即跨模块读旧值。'],
    ['governanceOf', ['strength-policy.js', 'strength-proposal.js'], '73c714bf', '治理态取值口（按档位与读数给出治理结论）。与 clampStrength 同批同族。'],
    ['normalizeCharName', ['engine-recall.js', 'memory-core.js'], '352d4488', '角色名归一（召回面要对角色名做与状态层同一套归一）。模块侧自足，不引兄弟模块。'],
    ['safeNum', ['generation-fact-receipt.js', 'generation-memory-plan.js', 'memory-inbox.js', 'memory-weather.js', 'temporal-validity-workflow.js'], '35412d94', '数值兜底原语（非法 -> 缺省，不拿 0 冒充「就是 0」；0 是合法楼层）。同族理由见上。'],
    ['safeNum', ['lineage-heritage-tree.js', 'memory-maintenance-session.js', 'memory-migration-boundary.js', 'profile-dossier-view.js'], 'd8bcc558', '数值兜底原语（非法 -> 缺省，不拿 0 冒充「就是 0」；0 是合法楼层）。同族理由见上。'],
    ['safeStr', ['bounded-interview.js', 'collective-memory-deliberation.js', 'curated-exhibition-bench.js', 'lineage-heritage-tree.js', 'memory-inspiration-desk.js', 'oral-history-archive.js', 'playable-archive-engine.js', 'relationship-repair-theater.js', 'unfinished-pledge-theater.js'], '4a8e210d', '文本兜底原语（非串 -> 空串）。第九批三人格剧场族九模块同批落盘、各自自持。'],
    /* ── [v3.439.0] 补登一簇：本版新内核 `pov-projection.js` 与 `knowledge-trace.js` 逐字同源。
     *   * 判据**真抓到东西**（不是为过门禁而补登记）：v3439 落盘当版 B1 立刻报
     *   「新增未登记的模块↔模块逐字副本：floorOf#6fe7a611（成员 knowledge-trace.js,pov-projection.js）」，
     *   同时 D1「原版上同判据必须真成立」也跟着红 —— 两条判据从两侧同时点名，属按设计生效。
     *   为什么留两份：pov-projection 是**零依赖 IIFE**（要能被单独 require、也要能在 CDN 加载面同形），
     *   它的时点过滤要在「楼层读不到 -> return null」上与 knowledge-trace 走同一口径
     *   （本仓 §取数门：`Number.isFinite` / 数字串才认，其余如实 null，**绝不编 0** ——
     *   0 是「第 0 楼」这个真实读数）。收拢成跨模块引用会让「投影面自足」变成
     *   「依赖知识轨迹先挂载」，正是本仓反过的跨模块静默读旧值形态。
     *   体 md5 由 v3281 B1 从盘上实测枚举得出，非手抄。 */
    ['floorOf', ['knowledge-trace.js', 'pov-projection.js'], '6fe7a611',
        '楼层取数原语：只认 number 与非空数字串，其余如实 null（不拿 0 冒充「就是 0」）。同族理由见上。'],
    /* [v4.158.0 · R24] 召回内核与视图层各自持自足原语：三簇体逐字相同而模块零依赖运行（不引兄弟模块常量）。
     *   体长/md5 均由盘上实测得出（tests/_tmp_calc3281 口径与 buildClusters 同源），不是手抄。 */
    ['tokenize', ['recall-inverted-index.js', 'tiered-memory-plane.js'], '17298e00', '文本分词原语；倒排索引与分层平面各自持有以保持单文件自足（收拢即引入跨模块静默读旧值）'],
    ['isCjk', ['memory-views.js', 'recall-inverted-index.js', 'tiered-memory-plane.js'], '14e0e664', 'CJK 字符判定门；三模块独立运行、不共享全局工具'],
    ['tsOf', ['memory-views.js', 'privacy-forgetting-proof.js'], '0fe306bb', '时间戳归一原语；视图投影与遗忘回执各自自足'],
    /* ── [v3.487.0] 补登五簇：v3.478~v3.482 呈现层（ui-kit-core / ui-summary-tree / ui-floor-panel /
     *   ui-table / ui-json-tree / ui-form-controls / ui-data-panels / ui-settings-panel / ui-mem-workbench /
     *   ui-panel-seam）与 R24 的 window-plan / maintenance-schedule 留下的**取口原语**副本。
     *   这五簇由对应版本落盘时引入，当版**漏了同步本台账** —— B1 从 v3.478.0 起一直报「新增未登记的
     *   模块↔模块逐字副本」，判据按设计生效，不是误报。体 md5 与成员集合全部由 B1 从盘上实测枚举得出，
     *   非手抄（本行 md5 就是 B1 报出来的五个）。
     *   为什么留多份：这五个都是**取口原语**（不是业务逻辑），每份 UI 模块都是零依赖 IIFE ——
     *   要能被单独 require、也要能在 CDN 装载面独立工作。把取口收拢成「引兄弟模块的一个函数」，
     *   等于给呈现件加了一条「对方先挂载」的隐式前置 —— 正是本仓反过的跨模块静默读旧值形态。
     *   与既有 `numOf` / `text` / `strOf` 簇是同一族理由，故按同族登记而不是收拢。 */
    ['keyOf', ['maintenance-schedule.js', 'window-plan.js'], 'eb63faff',
        '消息 key 合成：有真 key 用真 key，否则用 `#序号:角色` 兜底（对账要稳定且不与真 key 撞）。\n'
        + '* 与 `keyOf#cb4883eb`（名字/键归一去首尾空白、非串给空串）**同名不同体** —— 按本档纪律\n'
        + '「同名不同体必须分开成簇」分列，合并会把「合成一个稳定键」与「归一一个已有键」两种语义抹平。\n'
        + '两模块都是零依赖 IIFE（R24 的窗口维护计划与排期各持一份），装载时机互不包含。'],
    ['kit', ['ui-form-controls.js', 'ui-json-tree.js', 'ui-table.js'], '7c8cb348',
        '取 ui-kit-core 的取口（先 `require`，失败回落全局，再失败如实 null）。\n'
        + '三份呈现件各持一份：呈现件要能被单独装载（面板按需加载、CDN 面可缺），\n'
        + '收拢会让「本件自足」变成「ui-kit-core 必须先挂载」。取口与业务逻辑无关，属同族通用原语。'],
    ['engine', ['ui-data-panels.js', 'ui-floor-panel.js'], 'e37196c6',
        '取宿主引擎实例的取口（`p && p.engine`，缺则如实 null）。\n'
        + '两份数据呈现件各持一份，理由同 `kit`：呈现件零依赖、可单独装载，\n'
        + '取口收拢会把「没引擎 -> 报 absent」这条降级路径绑到另一个模块的装载顺序上。'],
    ['formLib', ['ui-data-panels.js', 'ui-settings-panel.js'], '54bb834b',
        '取表单控件库（ui-form-controls.js）的取口。\n'
        + '数据页与设置页各持一份：两页都要能独立出现（设置页可缺席而数据页在，反之亦然），\n'
        + '且缺库时必须各自降级成「没有控件」而不是抛错 —— 降级路径不能依赖兄弟模块在场。'],
    ['doc', ['ui-json-tree.js', 'ui-mem-workbench.js', 'ui-panel-seam.js', 'ui-table.js'], '0a6c4d2e',
        '取 `document` 的取口（非浏览器环境如实 null，调用方据此报 absent 而不是崩）。\n'
        + '四份呈现件各持一份：这是**环境取口**，不是业务原语 —— 每份件都要能在 jsdom / 真浏览器 /\n'
        + '无 DOM 三种环境各自判定，收拢等于让「环境探测」依赖另一个模块先被装载。'],
    /* [v3.490.0 · O17] 设置面拆分带出的两个**玩家面取口原语**副本（判据当版点名，非手抄）：
     *   B1 实测报「stateOf#78882dca」（四份 player-pages-*）与「asText#31188d5a」
     *   （player-page-kit.js / recall-console.js）。玩家面是**逐页独立的零依赖 IIFE**：
     *   每页都要能被单独挂载（玩家关掉某页/面板按需渲染），且宿主状态读法必须四页同口径
     *   （`plugin.engine[key]` 与 `extensionSettings[key]` 的两级回落，缺失如实 null）。
     *   收拢成「引 player-page-kit 的一份」等于给玩家面加一条「对方先挂载」的隐式前置 ——
     *   正是本仓反过的跨模块静默读旧值形态，故按同族登记而不是合并。 */
    ['stateOf', [
        'player-pages-a.js', 'player-pages-c.js', 'player-pages-quality.js', 'player-pages-super.js',
        'player-pages-x.js', 'player-pages-x2.js'
    ], 'ed3abb5c',
        '宿主状态取值口：plugin.engine[key] -> plugin.extensionSettings[key] -> null（两级回落），'
        + '并在最前认 env.project(key) 的投影口（MemoryGraph 的 nodes/edges 是 Map，'
        + '玩家页 kit.asList() 只认数组 -> 不认投影口就永远报 empty）。\n'
        + '**为什么留六份**：玩家面是逐页零依赖 IIFE，装载时机互不包含（关一页不影响其他页），\n'
        + '且「读不到 => 如实 null」这条降级路径不能依赖兄弟页在场。\n'
        + '* v3.490.0 合并口径：此前 x/x2 认投影口、a/c/quality 三页不认 —— 同一份读数六页两套读法，\n'
        + '  本批把六页统一成同一个体（B1 因此从两簇合成一簇，不是为过门禁新登记副本）。'],
    ['absent', ['player-pages-quality.js', 'player-pages-super.js'], '22c049c3',
        '「内核缺席」页构造：点名缺哪个文件，绝不冒充 empty；两册各持一份，理由同上：absent 与 empty 必须不同形，且这层判定不能被兄弟册的装载顺序绑架。'],
    /* [L29] 成员从两册扩到十三件：BA/EA 的玩家页也要取存档口（没有它就只能报 absent），
     * 各自持一份的理由与两册相同：装载时机互不包含，且玩家页可单独缺席。 */
    ['storeOf', ['accessibility-page.js', 'archive-deletion-page.js', 'archive-isolation-page.js',
            'export-migration-page.js', 'forgetting-right-page.js', 'i18n-runtime-page.js',
            'import-adjudication-page.js', 'import-pipeline-page.js', 'injection-explain-page.js',
            'page-governance-page.js', 'player-pages-quality.js', 'player-pages-super.js',
            'recall-quality-loop.js'], 'ce743fe6',
        '存档写入口取口（LonShaPlayerFacesStore）。十三件各持一份，装载时机互不包含。'],
    ['storeOf', [
        'aging-curve-page.js', 'archive-sync-page.js', 'budget-autopilot-page.js', 'chapter-arc-page.js',
        'chatlog-import-page.js', 'compaction-page.js', 'config-effect-page.js', 'dead-method-page.js',
        'first-run-tour-page.js', 'floor-scrubber-page.js', 'gameplay-preset-page.js',
        'graph-diffusion-page.js', 'long-term-digest-page.js', 'memory-mode-page.js', 'memory-safety-page.js',
        'module-registry-page.js', 'persona-knowledge-page.js', 'prompt-budget-plan-page.js',
        'recall-bench-page.js', 'recall-citation-page.js', 'redaction-presets-page.js',
        'search-facets-page.js', 'season-export-page.js', 'session-replay-page.js', 'snapshot-diff-page.js',
        'story-consistency-page.js', 'ui-seam-page.js', 'world-clock-page.js', 'world-ledger-page.js'
    ], 'ef66d316',
        '存档写入口取口（try 包一层、globalThis 优先）。九页各持一份，装载时机互不包含；与 window 优先版是两种语义。'],
    /* [L30-CA5/CA6] cfgOf：宿主配置口取值（read/write 两个函数都在才可用）。两页各持一份。 */
    ['cfgOf', ['gameplay-preset-page.js', 'memory-mode-page.js'], 'cebdf933',
        '宿主配置口取值（read/write 都是函数才算可用）；预设页与模式页各持一份，装载时机互不包含。'],
    /* [L30-CA2/CA3] winOf：世界窗口读数口。时钟页与账簿页各持一份。 */
    ['winOf', ['world-clock-page.js', 'world-ledger-page.js'], 'd2c3d28d',
        '世界窗口读数口（世界时钟与世界账簿同一形状）；两页各持一份，可单独缺席。'],
    ['readPage', ['player-pages-quality.js', 'player-pages-super.js'], '18936c7b',
        '单页状态读取（store.read(plugin, id)）。两册各持一份，理由同 storeOf。'],
    ['asText', ['player-page-kit.js', 'recall-console.js'], '31188d5a',
        '文本兜底原语（null/undefined => 空串，其余 String()）。\n'
        + '**为什么留两份**：player-page-kit 是玩家面公共件、recall-console 是开发者面独立面，\n'
        + '两者装载时机互不包含（召回控制台可缺席而玩家面在）—— 同族理由见上。\n'
        + '* 本簇由 O17 拆分当版 B1 当场点名（此前未登记）。'],
    /* [L29 超更新] BA1~BA18 / EA1~EA18 的 36 个玩家页各持一套**自足原语**。
     *   为什么留多份：extra_js 逐条 script 装载，模块之间没有 import —— 收拢成一份就等于
     *   「依赖另一块先挂载」，那正是本仓反过的跨模块静默读旧值形态；而每个页要能单独缺席。
     *   登记面本身由 B1 从盘上实测枚举得出（簇名/成员/体 md5 三者同源），不是手抄清单。 */
    ['objOf', [
        'aging-curve-page.js', 'aging-curve.js', 'archive-overview-page.js', 'archive-sync-page.js',
        'archive-sync.js', 'budget-autopilot-page.js', 'budget-autopilot.js', 'budget-slider-page.js',
        'chapter-arc-page.js', 'chatlog-import-page.js', 'chatlog-import.js', 'chronicle-page.js',
        'cognitive-dual-time-page.js', 'compaction-page.js', 'config-effect-page.js',
        'conflict-mediation-page.js', 'correction-entry-page.js', 'credibility-page.js',
        'cross-archive-copy-page.js', 'dead-method-page.js', 'dossier-visibility-page.js',
        'first-run-tour-page.js', 'first-run-tour.js', 'floor-scrubber-page.js', 'floor-scrubber.js',
        'gameplay-preset-page.js', 'graph-diffusion-page.js', 'graph-explore-page.js',
        'injection-transparency-page.js', 'legacy-entry-closeout-page.js', 'long-term-digest-page.js',
        'long-term-digest.js', 'memory-card-page.js', 'memory-compaction.js', 'memory-health-check-page.js',
        'memory-mode-page.js', 'memory-safety-gate.js', 'memory-safety-page.js', 'memory-share-page.js',
        'migration-wizard-page.js', 'module-registry-page.js', 'param-calibration-page.js',
        'perf-baseline-page.js', 'persona-knowledge-ledger.js', 'persona-knowledge-page.js',
        'player-continuity-page.js', 'prompt-budget-plan-page.js', 'prompt-budget-plan.js',
        'query-syntax-page.js', 'query-workbench-page.js', 'recall-bench-page.js', 'recall-citation-page.js',
        'recall-citation.js', 'redaction-presets-page.js', 'redaction-presets.js',
        'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js', 'search-facets-page.js',
        'search-facets.js', 'season-export-page.js', 'session-replay-page.js', 'session-replay.js',
        'snapshot-diff-page.js', 'snapshot-row-diff.js', 'story-consistency-audit.js',
        'story-consistency-page.js', 'time-capsule-page.js', 'ui-seam-page.js', 'world-clock-page.js',
        'world-ledger-page.js', 'worldline-readability-page.js'
    ], 'c4925fcd',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['numOf', [
        'accessibility-page.js', 'archive-deletion-page.js', 'archive-isolation-page.js', 'archive-overview-page.js', 'budget-autopilot.js', 'budget-slider-page.js', 'chronicle-page.js', 'conflict-mediation-page.js', 'correction-entry-page.js', 'credibility-page.js', 'dossier-visibility-page.js', 'export-migration-page.js', 'forgetting-right-page.js', 'graph-explore-page.js', 'injection-explain-page.js', 'injection-transparency-page.js', 'legacy-entry-closeout-page.js', 'memory-card-page.js', 'memory-health-check-page.js', 'page-governance-page.js', 'param-calibration-page.js', 'perf-baseline-page.js', 'query-syntax-page.js', 'recall-quality-loop.js', 'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js', 'session-replay.js', 'time-capsule-page.js', 'worldline-readability-page.js',
    ], '28e37536',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['a11yOf', ['accessibility-page.js', 'player-pages-quality.js'], 'fe28e85f',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['a11yOf', ['dossier-visibility-page.js', 'worldline-readability-page.js'], '233ced8e',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['cascadeOf', ['archive-deletion-page.js', 'forgetting-right-page.js'], '4334a620',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['proofOf', ['archive-deletion-page.js', 'forgetting-right-page.js'], 'a91fab8b',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['clip', ['archive-overview-page.js', 'budget-slider-page.js', 'chronicle-page.js', 'conflict-mediation-page.js', 'credibility-page.js', 'cross-archive-copy-page.js', 'injection-transparency-page.js', 'memory-card-page.js', 'memory-health-check-page.js', 'memory-share-page.js', 'migration-wizard-page.js', 'query-workbench-page.js'], '83d4d17c',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['globalOf', ['archive-overview-page.js', 'budget-slider-page.js', 'chronicle-page.js', 'cognitive-dual-time-page.js', 'conflict-mediation-page.js', 'correction-entry-page.js',
            'credibility-page.js', 'cross-archive-copy-page.js', 'dossier-visibility-page.js', 'graph-explore-page.js', 'injection-transparency-page.js', 'legacy-entry-closeout-page.js',
            'memory-card-page.js', 'memory-health-check-page.js', 'memory-share-page.js', 'migration-wizard-page.js', 'param-calibration-page.js', 'perf-baseline-page.js',
            'player-continuity-page.js', 'query-syntax-page.js', 'query-workbench-page.js', 'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js',
            'time-capsule-page.js', 'world-clock-page.js', 'worldline-readability-page.js'], '185be839',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['kernelOf', ['replay-bookmarks-page.js', 'replay-page.js', 'time-capsule-page.js'], '620a2c34',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['atText', ['archive-overview-page.js', 'budget-slider-page.js', 'credibility-page.js', 'memory-health-check-page.js'], '36b2c1a2',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['absentView', ['archive-overview-page.js', 'budget-slider-page.js', 'chronicle-page.js', 'conflict-mediation-page.js', 'credibility-page.js', 'graph-explore-page.js', 'injection-transparency-page.js', 'memory-card-page.js', 'memory-health-check-page.js', 'migration-wizard-page.js', 'relation-temperature-page.js', 'replay-bookmarks-page.js', 'replay-page.js', 'time-capsule-page.js'], '6e11d533',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['absentView', ['cognitive-dual-time-page.js', 'cross-archive-copy-page.js', 'memory-share-page.js', 'query-workbench-page.js'], '903cc951',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['ownersOf', ['replay-bookmarks-page.js', 'replay-page.js', 'time-capsule-page.js'], '678ff5f3',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['find', ['graph-explore-page.js', 'graph-view-model.js'], 'ba17f1f5',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['portabilityOf', ['export-migration-page.js', 'import-pipeline-page.js', 'player-pages-quality.js'], '74d95120',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['migratePackOf', ['export-migration-page.js', 'import-adjudication-page.js', 'import-pipeline-page.js'], '73d95bfc',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    ['callReplay', ['replay-bookmarks-page.js', 'replay-page.js'], 'eafae815',
        '[L29] 36 个玩家页（BA/EA 各一页）自持同一套取值/判形小工具：extra_js 逐条装载、模块间只能走 window 全局，收拢成一份等于「依赖另一块先挂载」（本仓反复整治的跨模块静默读旧值）。'+ ' 本簇由超更新 B1 从盘上实测点名登记（md5 与成员集合同源，非手抄）。'],
    /* [v3.421.2 · L30-FA3] 第四种「状态克隆」形态：物业级深拷贝原语。
     *   floor-scrubber.js 与 memory-compaction.js 都是零依赖 IIFE（extra_js 逐条装载，模块间只能走 window 全局），
     *   收拢会把「本模块自足」换成「依赖另一块先挂载」——即本仓反复整治的跨模块静默读旧值形态。
     *   * 判据真抓到东西：本簇由 L30-FA3 的 floor-scrubber.js 引入，抬版时台账未同步，B1 当场报「新增未登记的模块↔模块逐字副本」。 */
    ['clone', ['archive-sync.js', 'floor-scrubber.js', 'memory-compaction.js'], '25518e26',
        '深拷贝原语（只认本面真会出现的形状：null/非对象原样、数组 map、对象自有键递归）；两内核各持一份，装载时机与存活期互不包含。'],
    /* [L30-FA4] 两个玩家页各自持一份极小的 store 读入口：页面是零依赖 IIFE（extra_js 逐条装载，
     *   模块间只能走 window 全局），收拢成一份等于「依赖 store 模块先挂载」——store 缺席时
     *   页面必须能自己说「没落盘」，而不是读空。本簇由 L30-FA4 的 archive-sync-page.js 引入，
     *   B1 当场点名（不是为过门禁而补登）。 */
    ['pagePayload', ['archive-sync-page.js', 'floor-scrubber-page.js', 'memory-safety-page.js'], '22294510',
        '页面负载读取（store.read(plugin, PAGE_ID) 包一层 try）：两个页面各自持一份，store 可缺席。'],
    /* [L30-FA8] 回执读取的第二版（注入优先 + 落盘回退的形状不同）：story-consistency-page 与
     *   persona-knowledge-page 逐字同形，与上面 lastReceiptOf#91b550aa 不是同一份体。本簇由 L30-FA8 引入，B1 当场点名。 */
    ['lastReceiptOf', ['archive-sync-page.js', 'floor-scrubber-page.js', 'memory-safety-page.js'], '91b550aa',
        '回执读取（显式注入优先，其次落盘负载）：注入面与落盘面同形，两页各持一份避免跨页耦合。'],
    /* [L30-FA6] 两个玩家页各自持一份 persistResult（store.write 可能是 Promise，必须 Promise.resolve）：
     *   页面是零依赖 IIFE，收拢成一份等于「依赖另一块先挂载」。本簇由 L30-FA6 的 recall-citation-page.js 引入，B1 当场点名。 */
    ['persistResult', [
        'aging-curve-page.js', 'budget-autopilot-page.js', 'chatlog-import-page.js', 'long-term-digest-page.js', 'memory-safety-page.js', 'persona-knowledge-page.js', 'prompt-budget-plan-page.js', 'recall-citation-page.js', 'redaction-presets-page.js', 'search-facets-page.js', 'session-replay-page.js', 'snapshot-diff-page.js', 'story-consistency-page.js',
    ], 'a23c76bf',
        '回执落盘（store 缺席 / 抛错 / 拒绝三态都如实回）：两页各持一份，装载时机互不包含。'],
    /* [L30-FA7] 回执落盘的一层包装（actSaveReceipt）：两页各持一份，
     *   页面是零依赖 IIFE，收拢即「依赖另一块先挂载」。本簇由 L30-FA7 的 persona-knowledge-page.js 引入，B1 当场点名。 */
    ['actSaveReceipt', [
        'aging-curve-page.js', 'budget-autopilot-page.js', 'chatlog-import-page.js', 'long-term-digest-page.js', 'persona-knowledge-page.js', 'prompt-budget-plan-page.js', 'recall-citation-page.js', 'redaction-presets-page.js', 'search-facets-page.js', 'session-replay-page.js', 'snapshot-diff-page.js', 'story-consistency-page.js',
    ], 'e45c8b08',
        '动作层的落盘包装（取读数 + 写回执 + 如实返回）：两页各持一份。'],
    /* [L30-FA8] 回执读取的第二版（注入优先 + 落盘回退的形状不同）：story-consistency-page 与
     *   persona-knowledge-page 逐字同形，与上面 lastReceiptOf#91b550aa 不是同一份体。本簇由 L30-FA8 引入，B1 当场点名。 */
    ['lastReceiptOf', [
        'aging-curve-page.js', 'budget-autopilot-page.js', 'chatlog-import-page.js', 'first-run-tour-page.js',
        'long-term-digest-page.js', 'persona-knowledge-page.js', 'prompt-budget-plan-page.js',
        'redaction-presets-page.js', 'search-facets-page.js', 'session-replay-page.js',
        'snapshot-diff-page.js', 'story-consistency-page.js'
    ], '98b85f84',
        '回执读取（注入优先、其次落盘负载）：与 91b550aa 版体不同，两页各持一份。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['reportText', [
        'budget-autopilot-page.js', 'chatlog-import-page.js', 'story-consistency-page.js',
    ], '745a5530',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['clip', [
        'aging-curve-page.js', 'first-run-tour-page.js', 'long-term-digest-page.js',
        'prompt-budget-plan-page.js', 'redaction-presets-page.js', 'search-facets-page.js',
        'snapshot-diff-page.js'
    ], '0a624b4d',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['actExport', [
        'aging-curve-page.js', 'long-term-digest-page.js', 'prompt-budget-plan-page.js', 'redaction-presets-page.js', 'search-facets-page.js', 'snapshot-diff-page.js',
    ], '9d2c0d92',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['rowsOf', [
        'aging-curve-page.js', 'search-facets-page.js',
    ], '264e2ffc',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['fieldOf', [
        'first-run-tour-page.js', 'long-term-digest-page.js', 'prompt-budget-plan-page.js',
        'redaction-presets-page.js'
    ], '8d6ee4a3',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],    /* [L30-FA9] 本簇由 L30-FA9 引入，B1 当场点名（不是为过门禁而补登）。 */
    ['exportSection', [
        'long-term-digest-page.js', 'redaction-presets-page.js',
    ], 'a67a8c0a',
        '逐字同构（L30-FA9 新增两页带出的同形原语）：各自自持，收拢即引入装载顺序依赖。'],
];

/* ---- 破坏锚点（逐条取自真源，禁改；本档须逐字持有） ---- */
const A_C1 = '  function openCount(state) {\n    return state.items.filter((item) => OPEN[item.status]).length;';
const A_C2 = "    let h = 0x811c9dc5;\n    const s = String(str || '');";
const A_B2 = 'return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;';
const A_SELF_LEN = 'assert.ok(selfLen > 6000';
const A_SELF_LEDGER = 'const LEDGER = [';
const A_LIB_IMPORT = "from './_audit_lib.mjs'";

/* 模块面（与 scan_wiring 的根级模块口径同形：根目录 .js，排除 .bak 与宿主 index.js） */
const MODULES = fs.readdirSync(ROOT)
    .filter((f) => f.endsWith('.js') && !f.endsWith('.bak') && f !== 'index.js')
    /* [v3.474.0] 抽取库不是**模块面**：index-helpers.js 是宿主入口的搬运结果（L22-O1），
     *   它和 engine-recall / memory-core / memory-organs 之间的逐字相同，是「宿主 vs 模块」那条
     *   口径（v3280 逐对登记），不是模块↔模块自足副本。两档都算就会把同一对副本登记两次，
     *   且 hash32 / normalizeCharName 等簇的成员集合会凭空多出一个宿主侧成员。 */
    .filter((f) => f !== 'index-helpers.js')
    .sort();

/* ══════════════ 判据体（纯函数：吃模块源码表，返回问题列表） ══════════════ */

/** 归一化：剥注释（唯一真源）→ 折叠空白 → trim。两侧同款，比较才有意义。 */
function norm(body) {
    return stripComments(String(body)).replace(/\s+/g, ' ').trim();
}

/**
 * 从 `{` 起用**跳过引号与注释**的配平取块。
 * 为什么不能裸数花括号：函数体里的正则字面量/模板串都可能含 `{`（如 `/\\s{2,}/`），
 * 裸计数会提前收口 —— 那样两侧即使真漂移也可能「同样地被截断」而看起来相等。
 */
function blockFrom(src, startBrace) {
    let depth = 0, i = startBrace;
    const n = src.length;
    let quote = null;
    while (i < n) {
        const c = src[i];
        if (quote) {
            if (c === '\\') { i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
        if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i); i = e < 0 ? n : e + 2; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return src.slice(startBrace + 1, i); }
        i++;
    }
    return null;
}

/** 跳过参数表（配平到配对的 `)`），返回紧跟其后的 `{` 下标；取不到返回 -1。 */
function braceAfterParams(src, openParen) {
    let depth = 0, i = openParen;
    const n = src.length;
    let quote = null;
    while (i < n) {
        const c = src[i];
        if (quote) {
            if (c === '\\') { i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
        if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i); i = e < 0 ? n : e + 2; continue; }
        if (c === '(') depth++;
        else if (c === ')') { depth--; if (depth === 0) break; }
        i++;
    }
    let k = i + 1;
    while (k < n && /\s/.test(src[k])) k++;
    return src[k] === '{' ? k : -1;
}

/** 枚举某源码里所有 function 声明 → { 名字: [归一化体, ...] }（取不到配平块的跳过）。 */
function funcs(src) {
    const out = new Map();
    const RE = /(?:^|\n)[ \t]*(?:async[ \t]+)?function[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\(/g;
    let m;
    while ((m = RE.exec(src)) !== null) {
        const openParen = m.index + m[0].length - 1;
        const brace = braceAfterParams(src, openParen);
        if (brace < 0) continue;
        const body = blockFrom(src, brace);
        if (body === null) continue;
        const nm = m[1];
        if (!out.has(nm)) out.set(nm, []);
        out.get(nm).push(norm(body));
    }
    return out;
}

/**
 * 横向聚类：模块 ↔ 模块的逐字副本。
 * @returns {Map<string, Map<string, Array<string>>>} 名字 → 体 md5 → 成员模块（已排序、去重）
 */
function buildClusters(modSrc) {
    const per = new Map();      // 名字 -> 体 -> 成员集
    for (const [f, src] of Object.entries(modSrc)) {
        for (const [nm, bodies] of funcs(src)) {
            if (!per.has(nm)) per.set(nm, new Map());
            const byBody = per.get(nm);
            for (const b of bodies) {
                if (b.length < MIN_BODY) continue;
                if (!byBody.has(b)) byBody.set(b, new Set());
                byBody.get(b).add(f);
            }
        }
    }
    const out = new Map();      // 名字 -> md5 -> 成员
    for (const [nm, byBody] of per) {
        for (const [b, mods] of byBody) {
            if (mods.size < 2) continue;
            if (!out.has(nm)) out.set(nm, new Map());
            out.get(nm).set(md5(b), [...mods].sort());
        }
    }
    return out;
}

/** 把簇集合压成可比对的登记形态：['名字#md5', 成员数组]。 */
function clusterList(cl) {
    const rows = [];
    for (const [nm, byHash] of cl) {
        for (const [h, mods] of byHash) rows.push([nm + '#' + h, mods.slice()]);
    }
    return rows;
}

/**
 * 真判据体：给定「模块源码表」，返回问题列表；空数组 = 卫生。
 * 双向：磁盘上有的簇必须在登记表里；登记表里的簇必须在磁盘上（且成员集合一致）。
 * @param {Object<string,string>} modSrc { 模块文件名: 源码 }
 * @param {Array} ledger 登记表（[name, mods, hash, why]）
 */
function judge(modSrc, ledger) {
    const P = [];
    const mods = Object.keys(modSrc);
    /* A. 枚举面：模块面必须真的被横向比较（否则「0 簇」是空对空） */
    if (mods.length < MIN_MODULES) P.push('A 枚举面失效：模块面只有 ' + mods.length + ' 个文件（下限 ' + MIN_MODULES + '）');
    const cl = buildClusters(modSrc);
    const rows = clusterList(cl);
    if (rows.length < MIN_CLUSTERS) P.push('A 枚举面失效：只枚举出 ' + rows.length + ' 个模块↔模块副本簇（下限 ' + MIN_CLUSTERS + '）');

    const disk = new Map(rows.map(([k, m]) => [k, m.join(',')]));
    const decl = new Map(ledger.map(([nm, m, h]) => [nm + '#' + h, m.slice().sort().join(',')]));

    for (const [k, mem] of disk) {
        if (!decl.has(k)) P.push('B1 新增未登记的模块↔模块逐字副本：' + k + '（成员 ' + mem + '）');
    }
    for (const [k, mem] of decl) {
        if (!disk.has(k)) P.push('B2 登记在案的副本已不再逐字相同（漂移）或已消失：' + k + '（登记成员 [' + mem + ']）');
        else if (disk.get(k) !== mem) P.push('B2 ' + k + ' 成员集合变了：登记 [' + mem + '] / 实测 [' + disk.get(k) + ']');
    }
    /* B3 归因：同名但簇集合对不上的，说出差在哪（不是「有一簇不一样」） */
    const diskNames = new Set(rows.map(([k]) => k.split('#')[0]));
    const declNames = new Set(ledger.map(([nm]) => nm));
    for (const nm of declNames) {
        if (!diskNames.has(nm)) P.push('B3 登记的名字在盘上已枚举不出任何簇：' + nm + '（体已改掉或函数被删）');
    }
    return P;
}

/** 读全量模块面（判据用；只读本档关心的那些会漏掉新增副本）。 */
function readAllModules() {
    const out = {};
    for (const f of MODULES) {
        try { out[f] = read(f); } catch (_e) { /* 读不到即缺席，由判据按成员集合判 */ }
    }
    return out;
}

/** 自防护锚点用的「本档源码」读取（路径只此一处）。 */
const SELF_REL = path.join('tests', 'v3281_o7_module_copy_ledger.test.mjs');

/* ══════════════ A. 结构面 ══════════════ */
test('v3281 A1. ★* 枚举面与登记表都在场（枚举失效时「0 漂移」是空对空）', () => {
    assert.ok(MODULES.length >= MIN_MODULES, '模块面须 >= ' + MIN_MODULES + ' 个文件（实 ' + MODULES.length + '）');
    const total = MODULES.reduce((a, f) => a + funcs(read(f)).size, 0);
    assert.ok(total >= 400, '模块面 function 枚举须非空（全体实 ' + total + '，下限 400）');
    assert.ok(LEDGER.length >= MIN_CLUSTERS, '登记表不得被清空（实 ' + LEDGER.length + ' 簇）');
    const seen = new Set();
    for (const [nm, m, h, why] of LEDGER) {
        assert.ok(typeof nm === 'string' && nm.length > 0, '登记项须有函数名');
        assert.ok(Array.isArray(m) && m.length >= 2, '登记项须 >= 2 个成员模块：' + nm);
        for (const f of m) assert.ok(MODULES.includes(f), '登记成员须是真模块：' + f + '（在 ' + nm + ' 里）');
        assert.ok(/^[0-9a-f]{8}$/.test(h), '登记项须带体 md5(8)：' + nm);
        assert.ok(typeof why === 'string' && why.length >= 10, '登记项须写清「这一簇是什么 / 为什么留多份」：' + nm);
        assert.ok(!seen.has(nm + '#' + h), '同一簇不得重复登记：' + nm);
        seen.add(nm + '#' + h);
    }
    ok('模块面 ' + MODULES.length + ' 个文件；登记表 ' + LEDGER.length + ' 簇，成员与体 md5 格式全过');
});

/* ══════════════ B. 读盘实测 ══════════════ */
test('v3281 B1. ★★* 登记簇逐字副本与登记表双向一致（少一个成员即漂移）', () => {
    const problems = judge(readAllModules(), LEDGER);
    assert.deepEqual(problems, [], '盘上真源必须卫生：' + problems.join(' | '));
    ok('簇级双向一致；无新增未登记簇，无成员漂移');
});

test('v3281 B2. ★* 漂移可归因（成员缩水会点名，不是「有一簇不一样」）', () => {
    const mods = readAllModules();
    const broken = Object.assign({}, mods);
    /* 在 task-inbox.js 的 normTime 里改一个字符 —— 该模块必须从这一簇的成员里掉出去 */
    broken['task-inbox.js'] = breakSource(mods['task-inbox.js'], A_B2,
        'return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallbackX;', 'v3281_b2');
    const problems = judge(broken, LEDGER);
    assert.ok(problems.some((p) => p.includes('normTime')), '必须点名 normTime：' + problems.join(' | '));
    assert.ok(problems.some((p) => p.includes('task-inbox.js')), '归因必须点名掉出去的成员：' + problems.join(' | '));
    ok('改 task-inbox.js 的 normTime 一个字符 -> judge 点名该簇成员集合变化');
});

/* ══════════════ C. 真源码破坏（三向） ══════════════ */
test('v3281 C1. ★* 改族 A 成员（parallel-ledger.js 的 openCount）-> 同一条 judge 翻红', () => {
    /* 替换文本刻意**不包含** A_C1 作为前缀：A_C1 无右边界，若写成 `A_C1 + 后缀`，
     *   `!includes(A_C1)` 恒假（原串仍在新串里），可观察性断言会自相矛盾。 */
    const broken = breakSource(read('parallel-ledger.js'), A_C1,
        '  function openCount(state) {\n    return state.items.filter((item) => OPEN[item.statX]).length;', 'v3281_c1');
    assert.ok(broken.includes('OPEN[item.statX]'), '破坏必须可观察（替换文本进场）');
    assert.equal(broken.includes(A_C1), false, '破坏必须可观察（原锚点退出）');
    const mods = readAllModules();
    mods['parallel-ledger.js'] = broken;
    const problems = judge(mods, LEDGER);
    assert.ok(problems.some((p) => p.includes('openCount')), '必须点名 openCount：' + problems.join(' | '));
    ok('改 parallel-ledger.js 的 openCount -> judge 翻红（该簇成员缩水）');
});

test('v3281 C2. ★* 改族 B 成员（floor-ledger.js 的 hash32）-> 同一条 judge 翻红', () => {
    const broken = breakSource(read('floor-ledger.js'), A_C2,
        "    let h = 0x811c9dc5;\n    const s = String(str || 'x');", 'v3281_c2');
    assert.ok(broken.includes("String(str || 'x')"), '破坏必须可观察（替换文本进场）');
    assert.equal(broken.includes(A_C2), false, '破坏必须可观察（原锚点退出）');
    const mods = readAllModules();
    mods['floor-ledger.js'] = broken;
    const problems = judge(mods, LEDGER);
    assert.ok(problems.some((p) => p.includes('hash32')), '必须点名 hash32：' + problems.join(' | '));
    ok('改 floor-ledger.js 的 hash32 -> judge 翻红（该簇成员缩水）');
});

test('v3281 C3. ★* 凭空抄一份到本无该函数的模块 -> judge 点名「新增未登记」', () => {
    const mods = readAllModules();
    const broken = Object.assign({}, mods);
    /* 要触发 **B1「新增未登记」**（而不是 B2「成员集合变了」），注入的 (名字, 体) 组合
     *   必须是登记表里**没有**的 —— 把同一个新函数抄进两个本来都没有它的模块即成立。
     *   （若只往已有簇里加一个成员，judge 会走 B2「成员集合变了」那条路：那也是红，
     *   但那测的是「成员漂移」，不是本段要测的「凭空多出一簇」。） */
    const INJ = '\nfunction probeTwinFn(state) { return state.items.filter((it) => it && typeof it.id === "string").slice(0, 8).length + 100; }\n';
    for (const t of ['age-anchor.js', 'crosslink.js']) {
        assert.ok(!funcs(mods[t]).has('probeTwinFn'), t + ' 原本不得有 probeTwinFn（否则不是「新增」）');
        broken[t] = mods[t] + INJ;
    }
    const problems = judge(broken, LEDGER);
    assert.ok(problems.some((p) => p.includes('新增未登记的模块↔模块逐字副本')),
        '必须点名新增未登记：' + problems.join(' | '));
    assert.ok(problems.some((p) => p.includes('probeTwinFn')), '必须点名新增的函数名：' + problems.join(' | '));
    assert.ok(problems.some((p) => p.includes('age-anchor.js') && p.includes('crosslink.js')),
        '必须点名两个注入的模块：' + problems.join(' | '));
    ok('凭空抄一份 probeTwinFn 进 age-anchor.js + crosslink.js -> judge 点名「新增未登记」');
});

/* ══════════════ D. 工具两向自证 ══════════════ */
test('v3281 D1. ★★* 工具两向自证：锚点 0 次/不唯一/同值替换必抛；原版判据真、破坏副本真红', () => {
    const src = read('parallel-ledger.js');
    assert.throws(() => assertSingleHit(src, 'const 绝不存在的锚点 = 1;', 'v3281_n0'), /锚点/, '锚点不存在必须抛');
    assert.throws(() => assertSingleHit(src, 'function ', 'v3281_nmany'), /锚点/, '锚点不唯一必须抛');
    assert.throws(() => breakSource(src, A_C1, A_C1, 'v3281_same'), /改变|替换/, '同值替换必须抛');
    const broken = breakSource(src, A_C1,
        '  function openCount(state) {\n    return state.items.filter((item) => OPEN[item.statZ]).length;', 'v3281_db');
    assert.notEqual(src, broken, '破坏须真的改变源码');
    assert.deepEqual(judge(readAllModules(), LEDGER), [], '原版上同判据必须真成立');
    const mods = readAllModules();
    mods['parallel-ledger.js'] = broken;
    assert.notDeepEqual(judge(mods, LEDGER), [], '破坏副本上同判据必须真翻红');
    ok('两向自证通过；原版判据真、破坏副本真红');
});

/* ══════════════ E. 判据纯度（H5） ══════════════ */
test('v3281 E1. ★* 判据纯度：破坏锚点字面量在本档各只声明一次，且真源上各恰中一次', () => {
    const self = read(SELF_REL);
    /* 计数必须用**转义形态**：多行锚点在本档源码里是 `\n` 两字符（不是真换行），
     *   直接用真换行去 split 会得 0 —— 那样「各只声明一次」就变成**空转**（恒 0 恒绿）。
     *   先断言「真换行形态与转义形态不同」，就是为了钉住「本档确有多行锚点」这件事：
     *   将来锚点若被改成单行，这条断言会先红，提醒计数口径要重判。 */
    const esc = (a) => a.replace(/\n/g, '\\n');
    assert.notEqual(esc(A_C1), A_C1, 'C1 须是多行锚点（计数口径依赖此事实）');
    assert.notEqual(esc(A_C2), A_C2, 'C2 须是多行锚点（计数口径依赖此事实）');
    for (const [label, a] of [['C1', A_C1], ['C2', A_C2], ['B2', A_B2]]) {
        const n = self.split(esc(a)).length - 1;
        assert.equal(n, 1, label + ' 锚点字面量在本档须恰好出现 1 次（实 ' + n + '）');
    }
    /* 另外钉住「坐标在各被破坏文件里唯一」——E1 与 C1/C2/D1 用的是同一个常量，
     *   所以下面这四条同时是那三段的定点证明。 */
    assertSingleHit(read('parallel-ledger.js'), A_C1, 'v3281_h1');
    assertSingleHit(read('summary-provenance.js'), A_C2, 'v3281_h2');
    assertSingleHit(read('floor-ledger.js'), A_C2, 'v3281_h3');
    assertSingleHit(read('task-inbox.js'), A_B2, 'v3281_h4');
    ok('3 个破坏锚点字面量各只声明一次；4 个坐标在真源上各恰中一次');
});

/* ══════════════ F. 自防护 + 三源 + 当版锚点 ══════════════ */
test('v3281 F1. * 自防护：登记表与判据自身不得被摘掉；O7 既有真源特征仍在场', () => {
    assert.ok(__hostSurface().includes('const VERSION = '), 'index.js 版本常量在场');
    assert.ok(__hostSurface().includes('rebindModuleDeps'), 'O7 第一批真源特征仍在场');
    assert.ok(read('ledger-entity.js').includes('账本实体契约'), '族 A 的现成载体（契约模块）仍在场');
    const self = read(SELF_REL);
    const selfLen = self.length;
    assert.ok(selfLen > 6000, '本档自身不得被清空（实 ' + selfLen + ' 字符）');
    assert.ok(self.includes(A_SELF_LEDGER), '本档须逐字持有登记表锚点');
    assert.ok(self.includes(A_SELF_LEN), '本档须持有自防护锚点');
    assert.ok(self.includes(A_LIB_IMPORT), '剥注释须从唯一真源进口（不得本地重写助手）');
    ok('真源特征 / 契约模块 / 登记表 / 本档自身均在位（' + selfLen + ' 字符）');
});

test('v3281 F2. * 三源同源，且本档恰锚当版（供版本守卫 V4 计数）', () => {
    const pkg = JSON.parse(read('package.json')).version;
    const man = JSON.parse(read('manifest.json')).version;
    const SQ = String.fromCharCode(39);
    const vnum = (s) => String(s).split('.').map((x) => Number(x)).join('.');
    assert.equal(pkg, man, 'package.json 与 manifest.json 版本一致');
    assert.ok(__hostSurface().includes('const VERSION = ' + SQ + pkg + SQ + ';'), 'index.js 版本常量与 package.json 一致');
    /* [v3.282.0 交棒] 本档写于 3.281.0；转下限锚：后续版本须 >= 它，不得把历史档锁成恰好等于当版。 */
    assert.ok(vnum(pkg) >= vnum('3.281.0'), '本档版本下界 3.281.0 不得被绕过（实 ' + pkg + '）');
    ok('三源同源；本档锚 v3.281.0');
});
