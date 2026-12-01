// tests/v366_delta_book.test.mjs
// LonSha 记忆引擎 v3.66.0 deltas 双通道（正史增量账本）测试
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'node:url';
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

const srcRaw = __hostSurface();
/* [v3.266.0 A1 第六刀] MemoryGraph / SummarySystem / GameClock / CharacterState 已外移
 *   memory-core.js：本文件的类抽取面与静态面改读「入口 + 该模块」合看（语义一字不改，
 *   只换被读的文件面；不放宽：每一条仍须在场）。 */
const src = srcRaw + String.fromCharCode(10) + readFileSync(new URL('../memory-core.js', import.meta.url), 'utf8');
/* [A1] 账本类已抽为 memory-ledgers.js（index.js 不再声明）。
 *   本套件原用 index.js 文本抽取实现；抽走后改为真加载模块。
 *   三个真实依赖零实现：norm / "+"。 */
const MLA = (await import('../memory-ledgers.js')).default;

/* [v3.279.0 O7] 抽取面改为**真模块装载**：修前本档把 `extractClass` 留在文件里（第 2 段早已改走 `MLA.DeltaBook`，该助手零调用）；现在删掉这段与 memory-ledgers.js 真类**并行的第二实现**，全档只跑真模块导出的类 —— 语义一字不改，只换「被跑的对象」。静态面仍读「入口 + 该模块」合看。 */

test('=== 1. 静态关键字检查 ===', () => {
    assert.ok(MLA.DeltaBook, 'memory-ledgers.js 导出 DeltaBook 类');
    assert.ok(!src.includes('class DeltaBook'), 'index.js 不再内联 DeltaBook（已抽为模块）');
    assert.ok(src.includes("this.deltaBook = _newMemoryLedger('DeltaBook');"), '实例化');
    assert.ok(src.includes('deltaBook: this.deltaBook.export()'), 'export 持久化');
    assert.ok(src.includes('this.deltaBook.import(pack.deltaBook)'), 'import 恢复');
    assert.ok(src.includes('this.deltaBook.toPrompt(ledgerContext)'), '注入流核验当前可公开的卷');
    assert.ok(src.includes('this.deltaBook.addFromList(deltasList'), 'maybeFold 消费');
    // 三合一 prompt
    assert.ok(src.includes('deltas 只列本次新增的重要事实'), 'deltas 纪律');
    assert.ok(src.includes('不把未知情况当冲突'), 'conflicts 纪律');
    assert.ok(src.includes('established或uncertain'), '状态枚举');
});

test('=== 2. DeltaBook 功能测试 ===', () => {
    const DeltaBook = MLA.DeltaBook;
    const db = new DeltaBook();
    // add：合法状态
    assert.strictEqual(db.add('林一获得解药', 'established', 42), true, 'established 登记');
    assert.strictEqual(db.deltas[0].status, 'established', '状态保存');
    // 非法状态兜底 uncertain
    assert.strictEqual(db.add('玉佩下落', 'maybe', 43), true, '非法状态兜底');
    assert.strictEqual(db.deltas[1].status, 'uncertain', '兜底为 uncertain');
    // 幂等：同 summary 同 floor 不重复
    assert.strictEqual(db.add('林一获得解药', 'established', 42), false, '重复拒绝');
    // 短文本拒绝
    assert.strictEqual(db.add('短', 'established', 44), false, '短文本拒绝');
    // addFromList
    const db2 = new DeltaBook();
    const n = db2.addFromList([
        { evidenceFloor: 10, summary: '事实AAA', status: 'established' },
        { evidenceFloor: 11, summary: '事实BBB', status: 'uncertain' },
        { evidenceFloor: 12, summary: '事实CCC' },
    ], 99);
    assert.strictEqual(n, 3, '3 条登记');
    assert.strictEqual(db2.deltas[2].status, 'uncertain', '缺省 uncertain');
    assert.strictEqual(db2.deltas[2].evidenceFloor, 12, 'evidenceFloor 透传');
});

test('=== 3. confirm 确证测试 ===', () => {
    const DeltaBook = MLA.DeltaBook;
    const db = new DeltaBook();
    db.add('林一在聚贤庄留下解药', 'uncertain', 42);
    db.add('沈青梧的玉佩是信物', 'uncertain', 43);
    const n = db.confirm('聚贤庄');
    assert.strictEqual(n, 1, '确证 1 条');
    assert.strictEqual(db.deltas[0].status, 'established', '聚贤庄条已确证');
    assert.strictEqual(db.deltas[1].status, 'uncertain', '玉佩条仍待定');
});

test('=== 4. toPrompt 分状态展示测试 ===', () => {
    const DeltaBook = MLA.DeltaBook;
    const db = new DeltaBook();
    db.add('已确证事实', 'established', 10);
    db.add('待定事实', 'uncertain', 11);
    const prompt = db.toPrompt();
    assert.ok(prompt.includes('[正史增量]'), '区块标题');
    assert.ok(prompt.includes('[已确证] 已确证事实'), 'established 标注');
    assert.ok(prompt.includes('[待定] 待定事实'), 'uncertain 标注');
    assert.ok(prompt.includes('可能佐证或推翻'), '待定说明');
    // 空账本返回空
    assert.strictEqual(new DeltaBook().toPrompt(), '', '空账本空串');
});

test('=== 5. removeByFloor 与 export/import 对称 ===', () => {
    const DeltaBook = MLA.DeltaBook;
    const db = new DeltaBook();
    db.add('事实AAA', 'established', 10);
    db.add('事实BBB', 'uncertain', 11);
    assert.strictEqual(db.removeByFloor(10), 1, '按楼层移除');
    assert.strictEqual(db.deltas.length, 1, '剩 1 条');
    // export/import 对称
    const exported = db.export();
    assert.ok(Array.isArray(exported.deltas), 'export 结构');
    const db2 = new DeltaBook();
    db2.import(exported);
    assert.strictEqual(db2.deltas.length, 1, 'import 恢复');
    assert.strictEqual(db2.deltas[0].summary, '事实BBB', '内容一致');
    // 旧格式兼容
    const db3 = new DeltaBook();
    db3.import({});
    assert.deepStrictEqual(db3.deltas, [], '旧快照兼容');
});

test('=== 6. 三合一解析逻辑复刻测试 ===', () => {
    // 模拟 LLM 返回 JSON 三通道
    const raw = '{"text":"这是更新后的卷摘要内容，包含关键剧情走向与转折（第42楼）。","deltas":[{"evidenceFloor":42,"summary":"林一获得解药","status":"established"}],"conflicts":[]}';
    const parsed = JSON.parse(raw);
    assert.ok(parsed.text.length >= 20, 'text 有效');
    assert.strictEqual(parsed.deltas.length, 1, 'deltas 1 条');
    assert.strictEqual(parsed.conflicts.length, 0, 'conflicts 空');
    // 模拟降级：纯文本（无 JSON）
    const raw2 = '这是纯文本卷摘要，没有 JSON 包装，长度也超过二十个字符的最低要求。';
    const m = raw2.match(/\{[\s\S]*\}/);
    assert.strictEqual(m, null, '纯文本无 JSON 匹配');
    // 降级路径：clean 取原文
    let clean = '';
    const jsonMatch2 = raw2.match(/\{[\s\S]*\}/);
    if (jsonMatch2) { /* 不会走 */ } else { clean = raw2.trim(); }
    assert.ok(clean.length >= 20, '降级路径 clean 有效');
});

test('=== 7. 冲突通道消费测试（conflictBook.add 签名对齐） ===', () => {
    // maybeFold 的 conflicts 消费调用签名：add(claim, canon, note, floor, '', severity)
    const ConflictBook = MLA.ConflictBook;
    const cb = new ConflictBook();
    // 模拟 maybeFold 中的调用形态
    const c = { claim: '灵石是甲给的', canon: '灵石是乙给的', severity: 'high' };
    cb.add(c?.claim, c?.canon, String(c?.claim || '').slice(0, 100), '摘要核对', 42, '', c?.severity);
    assert.strictEqual(cb.conflicts[0].subject, '灵石是甲给的', 'claim 为 subject');
    assert.strictEqual(cb.conflicts[0].versionA, '灵石是乙给的', 'canon 为 versionA');
    assert.strictEqual(cb.conflicts[0].severity, 'high', 'severity 透传');
});
