/* ============================================================
 * v3.152.0 — ANIMA 词典线闭环（术语词典 + BM25 双端归一 + 持久化契约 + 感知配额）
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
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
const ROOT = REPO_ROOT;
const src = __hostSurface() + String.fromCharCode(10) + readFileSync(new URL('../memory-config.js', import.meta.url), 'utf8');
/* [v3.264.0 A1 第五刀] EntityLexicon 已外移到 memory-organs.js。
 *   凡「从 index.js 抽这些类」的抽取面都改读该模块；语义一字不改，只换被读的文件。 */
const orgSrc = readFileSync(path.join(ROOT, 'memory-organs.js'), 'utf-8');
const bkSrc = readFileSync(path.join(ROOT, 'memory-books.js'), 'utf-8');  // [v3.259.0 A1 第四刀] BM25 外迁后真源
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));

/* [v3.279.0 O7] 抽取面改为**真模块装载**：修前本档从源码抠 `class EntityLexicon` 类体与 index.js 的
 *   `numOr` 内核，再用 new Function 重放并注入 —— 那是与真类并行的第二实现（类体修了、夹具里的
 *   副本不会跟）。现在直接 require 真模块拿真类，零注入。为兼防「模块内 numOr 与宿主漂移」，
 *   下面断两面的 numOr 实现逐字一致（漂移就红，而不是静默用副本）。 */
const require_ = createRequire(import.meta.url);
const MO = require_(new URL('../memory-organs.js', import.meta.url).pathname);
const _numOrOf = (text) => {
    const at = text.indexOf('function numOr(');
    if (at < 0) return null;
    let depth = 0, started = false;
    for (let i = at; i < text.length; i++) {
        const ch = text[i];
        if (ch === '{') { depth++; started = true; }
        else if (ch === '}') { depth--; if (started && depth === 0) return text.slice(at, i + 1); }
    }
    return null;
};
assert.strictEqual(_numOrOf(orgSrc), _numOrOf(src), '模块内 numOr 与宿主实现逐字一致（零值内核不漂移）');

function vnum(s) {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(s || '').trim());
    return m ? Number(m[1]) * 1000000 + Number(m[2] || 0) * 1000 + Number(m[3] || 0) : NaN;
}

// ================= 1. 结构接线 =================
test('【1】结构接线：词典类/双端归一/持久化/感知配额', () => {
    assert.ok(src.includes('window.LonShaEntityLexicon'), 'A1 词典库挂载点（兼容挂载点仍在宿主）');
    assert.ok(orgSrc.includes('class EntityLexicon'), 'A1 词典类在 memory-organs.js（[v3.264.0] A1 第五刀外移）');
    assert.ok(bkSrc.includes('this._lexNormalize('), 'A2 BM25 文档端归一（[v3.259.0] 随 BM25 外迁）');
    assert.ok(bkSrc.includes('normalizeQueryByLexicon('), 'A2 查询端归一（[v3.259.0] 随 BM25 外迁）');
    assert.ok(src.includes('termLexiconEnabled'), 'A1 开关');
    assert.ok(src.includes('bm25LexiconNormalizeEnabled'), 'A2 开关');
    assert.ok(src.includes('statusAwareQuotaEnabled'), 'B1 开关');
    assert.ok(src.includes('computeRecallQuota()'), 'B1 配额计算器');
    assert.ok(src.includes("lexicon: this.lexicon.export(),"), 'P1 collectExport');
    assert.ok(src.includes("_imp('lexicon'"), 'P2 restoreFromPayload');
});

// ================= 2. EntityLexicon 纯类行为 =================
test('【2】EntityLexicon：resolve 匹配/词边界/NFKC/条数上限/超限淘汰', () => {
    // [v3.157] EntityLexicon 构造器取值已走零值安全内核 numOr（实体类不再自包含取值逻辑）。
    //   载体随源迁移：内核从源码里提取后注入，而不是本地复制一份（防语义漂移）。
    /* [v3.279.0 O7] 真模块类（原为抠类体 + new Function 注入 numOr 重放） */
    const Lex = MO.EntityLexicon;
    const lx = new Lex();
    // 构造期不依赖宿主
    assert.ok(lx && typeof lx.resolve === 'function', '构造零依赖');
    assert.deepStrictEqual(lx.export(), [], '空导出');

    const r1 = lx.resolve('默默', 12);
    assert.ok(r1 && r1.terms.includes('默默'), 'resolve 登记首见术语');
    assert.strictEqual(lx.export().length, 1, '登记后 1 条');
    // 同对话同一 surface 重复命中 → 次数累积，floor 取更大
    lx.resolve('默默', 20);
    let e = lx.export()[0];
    assert.strictEqual(e.count, 2, 'count 累积');
    assert.strictEqual(e.lastFloor, 20, 'lastFloor 前进');

    // NFKC 等价：全角拉丁归一
    lx.resolve('ＢＬＡＤＥ', 30);   // 全角
    lx.resolve('BLADE', 31);       // 半角
    e = lx.export().find(x => x.canon === 'blade');
    assert.ok(e, 'NFKC 归一合并');
    assert.strictEqual(e.count, 2, '归一后同条累积');

    // 词边界：拉丁 3+ 字表面不 substring 命中（BLADE 不命中 BLADEWORKS 内部）
    const lx2 = new Lex();
    lx2.resolve('BLADE', 1);
    assert.strictEqual(lx2.match('BLADEWORKS').length, 0, '拉丁 3+ 字不子串命中');
    assert.strictEqual(lx2.match('the BLADE is sharp').length, 1, '独立词可命中');
    // 单字拒绝（bigram 已天然覆盖，无需入典）
    assert.strictEqual(lx2.resolve('盾', 40), null, '单字不入典');
    assert.strictEqual(lx2.resolve('12', 41), null, '纯数字不入典');

    // 上限与超限淘汰：MAX 40，测试里只灌同一条递增
    const lx3 = new Lex();
    lx3.resolve('测试术语甲', 1);
    for (let i = 2; i <= 60; i++) lx3.resolve(`第${i}号条目`, i);
    const list = lx3.export();
    assert.ok(list.length <= 40, '条数上限 40');
    assert.ok(!list.some(x => x.canon === '测试术语甲'), '低频旧条目被淘汰');
    assert.ok(list.some(x => x.canon === '第60号条目'), '新条目存活');
    // 导入对称
    const lx4 = new Lex();
    lx4.import(list);
    assert.strictEqual(lx4.export().length, list.length, '导入对称');
});

// ================= 3. 词典持久化契约 =================
test('【3】词典随存档持久化（collectExport/restore 对称 + 契约登记）', () => {
    // ARCHIVE_TOP_LEVEL_KEYS 登记在 collectExport 之前
    const keysDecl = src.indexOf('const ARCHIVE_TOP_LEVEL_KEYS = Object.freeze([');
    const lexKey = src.indexOf("'lexicon',", keysDecl);
    assert.ok(lexKey > 0, "契约清单含 'lexicon'");
    // collectExport 在契约清单之后且含 lexicon 导出
    const ce = src.indexOf('collectExport() {');
    assert.ok(ce > keysDecl, 'collectExport 在契约声明之后');
    /* [v3.465.1 · 判据窗口从「6000 字符」改成「到下一个顶层方法为止」]
     * 原判据用 `src.slice(ce, ce + 6000)` 当 collectExport 的函数体窗口。这个数是个
     * 与实现无关的魔数：v3.465.1 在 collectExport 之前插了写入侧摊平的注释与函数，
     * 函数体本身没动一个字，`lexicon: this.lexicon.export(),` 却整体被挤出窗口 ——
     * 判据假红，而「collectExport 必须导出 lexicon」这条实质没变。
     * 改判**自然边界**：collectExport 的体必然整体落在它自己与 restoreFromPayload 之间，
     * 这两个顶层方法是源码里既定的先后关系（rf > ce 单独断言）。不再依赖任何字符数，
     * 以后往 collectExport 里加多少行都不会再假红。 */
    const rf = src.indexOf('restoreFromPayload(data) {');
    assert.ok(rf > 0, 'restoreFromPayload 存在');
    assert.ok(rf > ce, 'restoreFromPayload 在 collectExport 之后（窗口的自然右界）');
    assert.ok(src.slice(ce, rf).includes('lexicon: this.lexicon.export(),'), 'collectExport 导出 lexicon');
    // restore 分派
    const lexImp = src.indexOf("_imp('lexicon'", rf);
    assert.ok(lexImp > rf, "restore 分派 _imp('lexicon')");
    // 契约清单内的 'lexicon' 必须是独立一行（不被前缀串味）
    assert.ok(/\n\s*'lexicon',\n/.test(src.slice(keysDecl, src.indexOf(']);', keysDecl))), '契约清单 lexicon 独立成行');
});

// ================= 4. BM25 双端归一接线 =================
test('【4】BM25 词典归一（文档端 + 查询端 + 归一指纹参与语料重建）', () => {
    // 文档端：BM25 内联方法，接在 rebuild 的 docTerms 构建内（开关门控）
    /* [v3.259.0 A1 第四刀] BM25 类体（含 rebuild / searchBranches / _lexFp）已外迁 memory-books.js：
     *   本段的七条锚点随之换源（只换被读的文件，语义一字不改）；
     *   只有最后一条 **宿主侧**（_invalidateBm25Corpus 的置空通路）仍读 index.js。 */
    /* [v3.459.0 · 判据重述为两跳不变式] 原文要求在 rebuild 的**前 2000 字符内**直接看到
     *   _lexNormalize(d.text)。BM25 类体重构后，文档端归一被收进 _termsForDoc（rebuild 只调它），
     *   归一调用点于是搬出 rebuild 窗口 —— 判据假红，而「文档端必须过词典归一」这条实质没变。
     *   改判**可达性**：① rebuild 必须用 _termsForDoc 构建 docTerms；② _termsForDoc 必须调
     *   _lexNormalize（且喂的是 doc 的正文）；③ _lexNormalize 必须仍走 _lexExpand。
     *   三段串起来才成立，比原来「字面量落在某窗口里」更强（任一环断开都翻红）。 */
    const rb = bkSrc.indexOf('rebuild(docs, lexicon = null) {');
    assert.ok(rb > 0, 'rebuild 存在');
    const rbBody = bkSrc.slice(rb, rb + 2000);
    assert.ok(/\.map\(\s*(?:\(?d\)?|doc)\s*=>\s*this\._termsForDoc\(/.test(rbBody),
        'rebuild 用 _termsForDoc 构建 docTerms（文档端入口）');
    const tfd = bkSrc.indexOf('_termsForDoc(doc) {');
    assert.ok(tfd > 0, '_termsForDoc 存在');
    const tfdBody = bkSrc.slice(tfd, tfd + 600);
    assert.ok(/_lexNormalize\(\s*doc\??\.text\s*\)/.test(tfdBody),
        '文档端归一在 _termsForDoc 内（_lexNormalize(doc.text)）');
    const ln = bkSrc.indexOf('_lexNormalize(text) {');
    assert.ok(ln > 0 && /_lexExpand\(/.test(bkSrc.slice(ln, ln + 300)),
        '_lexNormalize 必须仍走 _lexExpand（不得另写一套归一）');
    assert.ok(bkSrc.includes('normalizeQueryByLexicon(text, lx) { return this._lexExpand(text, lx, true); }'), 'BM25.normalizeQueryByLexicon 方法存在');
    // 查询端：searchBranches 的 active 分支构建处经 _expandAliases 链
    const sb = bkSrc.indexOf('searchBranches(branches, topK = 5, opts = {}) {');
    const qNorm = bkSrc.indexOf('this._expandAliases(', sb);
    const qLex = bkSrc.indexOf('normalizeQueryByLexicon(', sb);
    assert.ok(sb > 0 && qNorm > sb && qNorm < sb + 1200, '查询端 _expandAliases 在 searchBranches 内');
    assert.ok(qLex > 0 && qLex < sb + 1200, '查询端词典归一在 searchBranches 内');
    // 归一指纹独立于 _corpusFp（v3148 硬约束：词典状态不入 _corpusFp，走失效-重建通路）
    assert.ok(bkSrc.includes('this._lexFp ='), '归一指纹字段 _lexFp');
    const rbfp = bkSrc.indexOf('this._lexFp =', rb);
    assert.ok(rbfp > rb && rbfp < rb + 900, 'rebuild 内计算 _lexFp');
    assert.ok(src.includes("if (this.bm25) this.bm25._corpusFp = '';"), '_invalidateBm25Corpus 走置空通路（宿主侧）');
});

// ================= 5. 感知配额 =================
test('【5】感知配额：computeRecallQuota 接线与数据源', () => {
    const q = src.indexOf('computeRecallQuota() {');
    assert.ok(q > 0, 'computeRecallQuota 方法存在');
    // 数据源引用（outline stage tempo / 冲突账本 / 悬念簿）
    const seg = src.slice(q, q + 2400);
    assert.ok(seg.includes('outline?.stage?.tempo'), 'tempo 臂');
    assert.ok(seg.includes('conflicts?.conflicts'), '冲突臂');
    assert.ok(seg.includes('suspense?.openItems'), '悬念臂');
    // 消费端：bm25 检索 topK 与 vector 检索 topK 均经配额
    /* [v3.421.0] bm25/vector 消费端已随方法外提到 engine-recall.js，持有者由 `this` 变 `engine` —— 改形态判据，两侧都认。 */
    const bm = src.search(/const bmTopK = Math\.round\(\((?:this|engine)\.config\.config\.bm25TopK \|\| 5\) \* (?:this|engine)\.computeRecallQuota\(\)\)/);
    assert.ok(bm > 0, 'bm25 topK 经配额行存在');
    assert.ok(src.slice(bm, bm + 400).includes('computeRecallQuota()'), 'bm25 topK 经配额');
    const vs = src.search(/await (?:this|engine)\.vector\.search\(query\.text,/);
    assert.ok(vs > 0, 'vector 检索行');
    assert.ok(src.slice(vs - 700, vs + 300).includes('computeRecallQuota()'), 'vector topK 经配额');
});

// ================= 6. 提取管线登记到词典（查询端数据来源） =================
test('【6】提取产物登记词典（surface 化，查询端单真源）', () => {
    /* [v3.472.0 重锤·窗口改真方法体] 修前用固定窗口 src.slice(ex, ex + 8000)。
     *   这个窗口已三次被真实增长顶破（6400 → 8000 → 本轮实测真方法体 8053 字符），
     *   而超窗口不是「文本变了」而是「判据看不到」—— 断言会以『图节点别名集合』翻红，
     *   信息量却是错的（锚确实在场，在窗口外）。固定窗口这种形态本身就是本仓治过的
     *   「判据面比真源短」的病。故改为取**真方法体**：从签名起到花括号配平为止，
     *   之后不再随方法变长而假红。这比原窗口更强（不再漏掉方法尾部的任何一行）。 */
    const ex = src.indexOf('async extractMemoryWithLLM(message) {');
    assert.ok(ex > 0, '提取方法存在');
    const _open = src.indexOf('{', ex);
    let _d = 0, _end = -1;
    for (let i = _open; i < src.length; i++) {
        if (src[i] === '{') _d++;
        else if (src[i] === '}') { _d--; if (_d === 0) { _end = i; break; } }
    }
    assert.ok(_end > _open, '提取方法的花括号必须配平（配不平则判据无法定位真方法体）');
    const seg = src.slice(ex, _end + 1);
    assert.ok(seg.includes('this.lexicon.resolve('), '提取产物 resolve 登记');
    // 别名通道同步喂图（省一轮 LLM）
    assert.ok(seg.includes('const node = [...this.graph.nodes.values()].find'), '别名喂图按节点查找');
    /* [v3.472.0 重锤·锚随真源搬家] 修前锤 `(node.data?.aliases || [])` 这个裸表达式。
     *   真源现在是 `const cur = new Set(node.data?.aliases || []); if (!cur.has(alias)) {…}`
     *   （去重后再写回，上限 8）—— 别名仍从**图节点**取、仍写回同一节点，语义没变；
     *   故锚点改为能同时被两种写法命中的「从节点读 aliases」形态，判据不删不弱：
     *   既要求 node.data?.aliases 在场，也要求写回落到 node.data。 */
    assert.ok(/node\.data\??\.aliases/.test(seg), '图节点别名集合（从节点读 aliases）');
    assert.ok(/node\.data = \{/.test(seg), '别名必须写回同一图节点（不是只读不写）');
    // [v3.184] 占位符填充改走 fuzzy-patch：{{LORE}}/{{ROLE_COUNT}} 必须经 patchTokens 落
    //   （字面 replace 在占位符被写成全角/带空格形态时零命中，且无日志）。
    assert.ok(seg.includes('patchTokens'), '占位符经宽容匹配填充');
});

// ================= 7. 开关登记 settings-ui + 配置白名单消解 =================
test('【7】settings-ui 登记 + v3113 白名单消解', () => {
    const sui = __lsUI(f => readFileSync(path.join(ROOT, f), 'utf-8'));
    for (const k of ['termLexiconEnabled', 'bm25LexiconNormalizeEnabled', 'statusAwareQuotaEnabled']) {
        assert.ok(sui.includes(`ck('${k}'`), `ck() 登记: ${k}`);
    }
    assert.ok(sui.includes('termLexiconMax'), '数值键 UI 可编辑');
    // v3113【6】白名单（tests/v3113_config_coverage.test.mjs）登记新键豁免
    const t3113 = readFileSync(path.join(ROOT, 'tests/v3113_config_coverage.test.mjs'), 'utf-8');
    const wl = t3113.indexOf("const allowed = new Set([");
    assert.ok(wl > 0, 'v3113 白名单存在');
    const wlSeg = t3113.slice(wl, wl + 1200);
    assert.ok(wlSeg.includes('termLexiconEnabled'), '白名单豁免 termLexiconEnabled');
    assert.ok(wlSeg.includes('bm25LexiconNormalizeEnabled'), '白名单豁免 bm25LexiconNormalizeEnabled（随主开关，无独立 UI）');
});

// ================= 8. 版本下限（当版独占的 CHANGELOG/旧锚点断言交后续版本测试接管）=================
test('【8】版本下限 >= 3.152.0', () => {
    const v = /const VERSION = '([0-9.]+)'/.exec(src)[1];
    assert.ok(vnum(v) >= vnum('3.152.0'), `index.js 版本 ${v} >= 3.152.0`);
    assert.ok(vnum(manifest.version) >= vnum('3.152.0'), 'manifest 版本');
    assert.ok(vnum(pkg.version) >= vnum('3.152.0'), 'package 版本');
});

// ================= 9. 语法护栏（词典类花括号配平） =================
test('【9】词典类方法面齐备（防提取错类）', () => {
    /* [v3.279.0 O7] 原为「抠类体后查子串」：类边界靠手写配平，抠错类也会绿；
     *   现在改查**真类原型面** —— 方法在不在原型上是运行时事实，不由文本切片推断。 */
    assert.ok(orgSrc.includes('class EntityLexicon'), '类声明仍在 memory-organs.js');
    const P = MO.EntityLexicon.prototype;
    for (const m of ['export', 'import', 'resolve', 'normalizeText', 'promptRules', 'match']) {
        assert.ok(typeof P[m] === 'function', '真类原型含 ' + m + ' 方法');
    }
    assert.ok(P._lexExpand === undefined, '词典类不包含 BM25 归一方（职责分离）');
});
