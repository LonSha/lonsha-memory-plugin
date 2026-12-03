// tests/v362_locked_facts.test.mjs
// LonSha 记忆引擎 v3.62.0 dsh-nexttavern 记忆方式缝入测试
// 锁定事实（lockedFacts）+ 增量卷摘要 + 楼层溯源 + 矛盾证据链 + 详细保留哲学
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
/* [v3.421.0] 宿主面合并读：index.js 的方法已大批外提到 engine-*.js / memory-core.js，
 *   入口只剩一行委派。只读入口的测试因此两重受害 ——
 *   ① 方法体根本不在入口里（断言找不到）；
 *   ② 抠出来的片段没有闭包作用域（_moduleLib / errLog …）→ ReferenceError。
 *   改读 hostSurface 的合并面（v3160/v3161/v3163 同一机制）。变量名与下游断言一字不改。
 *   顺序：入口在前、模块在后 —— 版本常量这类「以入口为准」的断言必须先命中入口；
 *   而入口里的单行委派体一律先剥掉，否则抽取助手取首次命中会抠到委派（只剩一句委托）。 */
import { hostSurface as __hostSurfaceRaw, bodyOf as __bodyOf } from './_audit_lib.mjs';
import __hostPath from 'node:path';
import { fileURLToPath as __hostFu } from 'node:url';
/* 写成函数声明而不是 const 箭头：读取语句常落在文件前几行，而 import 段可能在它下面。
 *   声明提升是唯一与语句顺序无关的写法（const 会撞 TDZ，实测 4 档因此新红）。 */
function __hostSurface() {
    const __root = __hostFu(new URL('..', import.meta.url));
    const __face = __hostSurfaceRaw(__root, {
        fs: { readFileSync: readFileSync, existsSync: () => true },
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

/* [v3.204.0] 路径去绝对化：原「本机绝对路径」字面量只在开发机上成立，
 *   任何其他 checkout 位置都必红。「仓库根」按本文件位置推导（tests/ 的上一级）。 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

const srcRaw = __hostSurface() + String.fromCharCode(10) + readFileSync(new URL('../memory-config.js', import.meta.url), 'utf8');
/* [v3.266.0 A1 第六刀] MemoryGraph / SummarySystem / GameClock / CharacterState 已外移
 *   memory-core.js：本文件的类抽取面与静态面改读「入口 + 该模块」合看（语义一字不改，
 *   只换被读的文件面；不放宽：每一条仍须在场）。 */
const src = srcRaw + String.fromCharCode(10) + readFileSync(new URL('../memory-core.js', import.meta.url), 'utf8');

/* [v3.279.0 O7] 抽取面改为**真模块装载**：修前本档从源码抠 SummarySystem 类体 + new Function 重放，
 *   那是与 memory-core.js 真类**并行的第二实现**（类外符号靠注入，漂移了本档绿着而真类已坏）。
 *   现在直接 require 真模块拿真类 —— 语义一字不改，只换「被跑的对象」；
 *   静态面（类内文本扫描）也改读真模块源，不另抄一份。 */
const require_ = createRequire(import.meta.url);
const MC = require_(new URL('../memory-core.js', import.meta.url).pathname);
const MC_SRC = readFileSync(new URL('../memory-core.js', import.meta.url), 'utf8');


test('=== 1. 静态关键字检查 ===', () => {
    // A1 配置声明
    assert.ok(src.includes('lockedFactsEnabled'), '配置 lockedFactsEnabled');
    assert.ok(src.includes('lockedFactMaxChars'), '配置 lockedFactMaxChars');
    // A2 SummarySystem 方法
    assert.ok(src.includes('addLockedFact'), 'addLockedFact');
    assert.ok(src.includes('removeLockedFact'), 'removeLockedFact');
    assert.ok(src.includes('getLockedFacts'), 'getLockedFacts');
    assert.ok(src.includes('lockedFactsForPrompt'), 'lockedFactsForPrompt');
    // A3 prompt 接入
    assert.ok(src.includes('{{LOCKED_FACTS}}'), 'prompt 占位符');
    // A4 默认 prompt 锁定段
    assert.ok(src.includes('【用户锁定事实】'), '默认 prompt 锁定段');
    assert.ok(src.includes('一字不差'), '逐字保留要求');
    // A5 校验器
    assert.ok(src.includes('_lockedRetryDone'), '校验重试标志');
    assert.ok(src.includes('摘要遗漏锁定事实'), '遗漏警告');
    // B 增量卷摘要
    assert.ok(src.includes('【既有卷摘要基线】'), '增量基线');
    assert.ok(src.includes('不要删除、概括或重新抄写基线中已记录的事件'), '增量不重抄');
    // D 楼层溯源
    assert.ok(src.includes('（第N楼）指针'), '卷摘要指针要求');
    // E 史记详细哲学
    assert.ok(src.includes('宁可详细，不可精简'), '详细保留哲学');
    assert.ok(src.includes('已兑现与未兑现的约定'), '史记伏笔保留');
    // D2 矛盾证据链
    assert.ok(src.includes('"severity"'), 'severity 字段');
    // F 注入流
    assert.ok(src.includes('[用户锁定剧情事实]'), '注入区块标题');
    // G 持久化
    assert.ok(src.includes('lockedFacts: this.summary.getLockedFacts?.() || []'), '快照持久化（v3.130 单真源安全可选调用）');
    assert.ok(src.includes('lockedFacts: this.lockedFacts || []'), 'export 对称');
    assert.ok(src.includes('this.lockedFacts = Array.isArray(data.lockedFacts) ? data.lockedFacts : [];'), 'import 对称');
});

test('=== 2. SummarySystem 类提取与锁定事实方法功能测试 ===', () => {
    // [v3.279.0 O7] 真模块装载（修前是抠类体 + new Function 重放）
    const s = new MC.SummarySystem();
    // addLockedFact
    const id1 = s.addLockedFact('林一在聚贤庄留下解药', 42);
    assert.ok(id1 && id1.startsWith('lf_'), 'id 前缀 lf_');
    const id2 = s.addLockedFact('沈青梧的玉佩是信物', 43);
    assert.ok(id2 !== id1, 'id 唯一');
    assert.strictEqual(s.getLockedFacts().length, 2, '存储 2 条');
    assert.strictEqual(s.getLockedFacts()[0].floor, 42, 'floor 记录');
    // lockedFactsForPrompt 逐字 + 楼层标注
    const prompt = s.lockedFactsForPrompt();
    assert.ok(prompt.includes('林一在聚贤庄留下解药（第42楼锁定）'), '逐字 + 楼层标注');
    // removeLockedFact
    assert.strictEqual(s.removeLockedFact(id1), true, '删除成功');
    assert.strictEqual(s.removeLockedFact('lf_none'), false, '删除不存在返回 false');
    assert.strictEqual(s.getLockedFacts().length, 1, '剩余 1 条');
    // 空文本防护
    assert.strictEqual(s.addLockedFact('  ', 1), null, '空文本拒绝');
    assert.strictEqual(s.addLockedFact(null, 1), null, 'null 拒绝');
});

test('=== 3. export/import 对称测试 ===', () => {
    // [v3.279.0 O7] 真模块装载（修前是抠类体 + new Function 重放）
    const SummarySystem = MC.SummarySystem;
    // export 带 lockedFacts
    const s1 = new SummarySystem();
    s1.addLockedFact('测试事实A', 10);
    const exported = s1.export();
    assert.ok(Array.isArray(exported.lockedFacts), 'export 含 lockedFacts');
    assert.strictEqual(exported.lockedFacts.length, 1, 'export 1 条');
    // import 对称
    const s2 = new SummarySystem();
    s2.import(exported);
    assert.strictEqual(s2.getLockedFacts().length, 1, 'import 恢复 1 条');
    assert.strictEqual(s2.getLockedFacts()[0].text, '测试事实A', 'text 一致');
    // 旧格式兼容（无 lockedFacts 字段的旧快照）
    const s3 = new SummarySystem();
    s3.import({ summaries: [], volumes: [], historical: [] });
    assert.deepStrictEqual(s3.getLockedFacts(), [], '旧快照兼容为空数组');
    // 数组旧格式
    const s4 = new SummarySystem();
    s4.import([{ text: 'x', floor: 1 }]);
    assert.strictEqual(s4.summaries.length, 1, '数组旧格式 summaries 恢复');
});

test('=== 4. 校验器逻辑单元测试（模拟遗漏检测与重试判定） ===', () => {
    // 模拟 lockedText 结构
    const lockedText = '- 林一在聚贤庄留下解药（第42楼锁定）\n- 沈青梧的玉佩是信物（第43楼锁定）';
    // 复刻校验器的 factItems 解析逻辑
    const factItems = lockedText.split('\n').map(l => l.replace(/^- /, '').replace(/（第\d+楼锁定）$/, '').trim()).filter(Boolean);
    assert.deepStrictEqual(factItems, ['林一在聚贤庄留下解药', '沈青梧的玉佩是信物'], 'factItems 提取正确');
    // 模拟 summary 缺失检测（summaryMiss 未逐字包含任何一条锁定事实 → 遗漏 2 条）
    const summaryMiss = '林一去了聚贤庄，但没提解药。';
    const missing = factItems.filter(f => !summaryMiss.includes(f));
    assert.strictEqual(missing.length, 2, '逐字匹配下 2 条全遗漏（聚贤庄句非逐字）');
    // 模拟 summary 部分保留（聚贤庄句逐字，玉佩句缺失 → 遗漏 1 条）
    const summaryPart = '林一在聚贤庄留下解药。';
    const missingPart = factItems.filter(f => !summaryPart.includes(f));
    assert.strictEqual(missingPart.length, 1, '检测到 1 条遗漏');
    assert.strictEqual(missingPart[0], '沈青梧的玉佩是信物', '遗漏的是玉佩条');
    // 模拟 summary 完整
    const summaryFull = '林一在聚贤庄留下解药。沈青梧的玉佩是信物。';
    assert.strictEqual(factItems.filter(f => !summaryFull.includes(f)).length, 0, '完整 summary 零遗漏');
});

test('=== 5. 增量卷摘要 prompt 结构检查 ===', () => {
    /* [v3.279.0 O7] 类内文本扫描改读真模块源（不再从入口抠类体） */
    const cls = MC_SRC;
    // maybeFold 存在增量逻辑
    const idx = cls.indexOf('async maybeFold');
    assert.ok(idx > 0, 'maybeFold 存在');
    const maybeFoldSrc = cls.slice(idx, idx + 2500);
    assert.ok(maybeFoldSrc.includes('prevVol'), 'prevVol 基线变量');
    assert.ok(maybeFoldSrc.includes('【既有卷摘要基线】'), '基线段落');
    // 楼层指针注入列表
    assert.ok(maybeFoldSrc.includes("'- [第' + s.floor + '楼] ' + s.text"), '列表带楼层指针');
});

test('=== 6. 注入流锁定区块位置正确（静态锚定区，Prompt Cache A区） ===', () => {
    // 锁定事实注入应在 buildInjection 内且在主角档案之前（静态区靠前，字典序稳定）
    /* [v3.459.0 · 判据重述] 原写「取 buildInjection(recalled) 起 12000 字符窗口」。
     *   v3.361~v3.370 十批剥离把 buildInjection 搬进 engine-injection-pipeline.js 并持续增厚，
     *   方法体早已超过 12000 字符：实测 [用户锁定剧情事实] 在 +11968（窗口内）、
     *   protagonistTracking !== false 在 +12348（超窗 348）⇒ protIdx > 0 恒假。
     *   这是「窗口宽度硬编码」造成的假红 —— 判据本意是「两个标记都在 buildInjection 体内、
     *   且锁定块在前」，与窗口宽度无关。改为按花括号配对取**真方法体**（bodyOf），
     *   语义一字不改且覆盖面更严：方法体外的同名串不再能被误命中。 */
    const injBody = __bodyOf(src, 'buildInjection(recalled, turnSpeaker)');
    assert.ok(injBody && injBody.length > 1000, 'buildInjection 方法体可定位');
    const lfIdx = injBody.indexOf('[用户锁定剧情事实]');
    const protIdx = injBody.indexOf('protagonistTracking !== false');
    assert.ok(lfIdx > 0, '注入块在 buildInjection 内');
    assert.ok(protIdx > 0, '主角档案块在 buildInjection 内');
    assert.ok(lfIdx < protIdx, '在主角档案（静态锚定区）之前');
});

test('=== 7. 配置默认值与守卫检查 ===', () => {
    assert.ok(src.includes('lockedFactsEnabled: true'), '默认开启');
    assert.ok(src.includes('lockedFactMaxChars: 4000'), '预算 4000');
    // 守卫模式统一（!== false 与 === false 两种均可，但必须存在守卫）
    assert.ok(src.includes('lockedFactsEnabled !== false'), '注入守卫');
    // extractMemoryWithLLM 的锁定文本守卫
    const emIdx = src.indexOf('async extractMemoryWithLLM');
    // [v3.184] 窗口由 2500 提到 3600：占位符填充改走 fuzzy-patch（多了取库、token 表与读数落点）；
    //   {{LOCKED_FACTS}} 实测落在方法起始 +3351 处（此前紧邻起点）。
    // [v3.490.0] 窗口 3600 -> 4600：新增 {{DOSSIER_SPEC}} 占位符与 token 填充后，
    //   {{LOCKED_FACTS}} 实测落在方法起始 +4061 处（修前 +3351），仍在窗口内可断言。
    const emSrc = src.slice(emIdx, emIdx + 4600);
    assert.ok(emSrc.includes('lockedFactsForPrompt'), '提取管线接锁定事实');
    assert.ok(emSrc.includes("{{LOCKED_FACTS}}"), '提取 prompt 占位符');
    // 占位符名必须仍是 LOCKED_FACTS（换填充机制不得顺手改键名——那会静默废掉用户的模板）
    assert.ok(emSrc.includes('LOCKED_FACTS:'), 'token 表键名保真');
});
