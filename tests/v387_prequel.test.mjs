// tests/v387_prequel.test.mjs
// v3.87 吸收 MyriadKnots recall-prequel：前情导入与边界加权切片注入
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { test } from 'node:test';
import assert from 'node:assert';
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
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = __hostSurface();
const idxSrc = src;   // [v3.236.0] 同源别名：本套件的 src 即 index.js
/* [v3.259.0 A1 第四刀] IncrementBookmark / EchoPool / SuspenseBook / PrequelSystem /
 *   RelativeTimeHelper / PlotTimeline / BM25 七个类已外迁到 memory-books.js。
 *   凡是「从 index.js 抽这些类」的抽取面都改读该模块；语义一字不改，只换被读的文件。 */
const bkSrc = fs.readFileSync(path.join(__dirname, '../memory-books.js'), 'utf-8');

// 版本断言
const vMatch = src.match(/const VERSION = '([^']+)'/);
assert.ok(vMatch, 'VERSION 未找到');
// [v3.92] 版本断言改为跨源自洽：不再硬编码具体版本号（原实现每次发布都要手改，改漏即红）
assert.match(vMatch[1], /^\d+\.\d+\.\d+$/, `VERSION 应为合法 semver，实际 ${vMatch[1]}`);

// 抽取 PrequelSystem 类（依赖 BM25 类）
/** 花括号配平取类的收口位置（返回右花括号之后一位）。 */
function braceEndOf(source, at) {
    let depth = 0;
    for (let i = source.indexOf('{', at); i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') { depth--; if (depth === 0) return i + 1; }
    }
    return -1;
}
function extractClasses() {
    /* [v3.259.0 A1 第四刀] 两个类都在 memory-books.js（同刀同文件）；原写法以
     *   「class SummarySystem / class CharacterState 的位置」当终点，迁走后两者都不再是相邻类，
     *   改为花括号配平收口（仍只读真源，不复制类体）。 */
    const pqStart = bkSrc.indexOf('class PrequelSystem {');
    assert.ok(pqStart > 0, 'PrequelSystem 未找到');
    const pqEnd = braceEndOf(bkSrc, pqStart);
    assert.ok(pqEnd > pqStart, 'PrequelSystem 类终点未找到');
    let body = bkSrc.slice(pqStart, pqEnd);
    const bmStart = bkSrc.indexOf('class BM25 {');
    const bmEnd = braceEndOf(bkSrc, bmStart);
    assert.ok(bmEnd > bmStart, 'BM25 类终点未找到');
    const bmBody = bkSrc.slice(bmStart, bmEnd);
    // 去一层缩进（8 空格 → 2 空格）便于 eval
    const deindent = (s) => s.replace(/\n        /g, '\n  ');
    const BM25cls = new Function('return (' + deindent(bmBody) + ')')();
    // PrequelSystem 闭包内引用 BM25：作为参数注入其求值作用域
    const PQ = new Function('BM25', 'return (' + deindent(body) + ')')(BM25cls);
    return { BM25: BM25cls, PrequelSystem: PQ };
}

// ── 1. 边界加权切片 ──
test('=== 1. 边界加权切片（换行3/句号2/避免断句） ===', () => {
    const { PrequelSystem } = extractClasses();
    const pq = new PrequelSystem();
    // 560+ 字长文，含自然换行与句号
    const para = '第一章的剧情概要，主角来到了陌生的小镇，遇到一位神秘老人。老人交给他一把钥匙，说起了被封印的塔楼。'.repeat(20); // ~640字
    const text = para + '\n\n' + '第二章：主角登上了塔楼顶端，发现了前代勇者留下的日记，日记记载着魔王的真名。'.repeat(12);
    const frags = pq.splitFragments(text, 560);
    assert.ok(frags.length >= 2, `应切成多片，实际 ${frags.length}`);
    // 每片不超过上限
    for (const f of frags) assert.ok([...f.text].length <= 560, `切片超限: ${[...f.text].length}`);
    // 拼接还原无损
    assert.strictEqual(frags.map(f => f.text).join(''), text, '切片拼接应无损还原原文');
    // 边界应落在换行或句号处（检查每片结尾不是半个词）
    const midFrag = frags[0].text;
    assert.ok(/[\n。！？!?；;]$|[^，、]$/u.test(midFrag), '切片结尾应在合理边界');
    // 索引连续
    assert.strictEqual(frags[0].index, 1);
    assert.strictEqual(frags[1].index, 2);
});

// ── 2. 预算内全量注入 ──
test('=== 2. 预算内全量注入 ===', () => {
    const { PrequelSystem } = extractClasses();
    const pq = new PrequelSystem();
    pq.importPrequel('主角林远出身北境小城，三年前全家毁于一场大火，从此独自谋生。\n\n他随身带着半块玉佩，是母亲留下的唯一遗物。玉佩内侧刻着一个「渊」字，来历不明。');
    const out = pq.buildInjection(
        { text: '玉佩的来历', branches: [{ key: 'latestUser', text: '玉佩的来历', weight: 0.65 }] },
        { baseChars: 3000, tokenBase: 900, enabled: true }
    );
    assert.ok(out.includes('【用户导入的过去经历资料】'), '注入头存在');
    assert.ok(out.includes('仅用于理解前情'), '指令行存在');
    assert.ok(out.includes('【前情片段 1】'), '片段标记存在');
    assert.ok(out.includes('半块玉佩'), '内容完整注入（预算内全量）');
});

// ── 3. 超预算分支归一化选段 ──
test('=== 3. 超预算时按当前对话相关性选段 ===', () => {
    const { PrequelSystem } = extractClasses();
    const pq = new PrequelSystem();
    const segA = '魔物退潮期：王国历402年，北境出现持续半年的魔物退潮，边境村落一夜之间人去楼空，仅剩焦土与断壁。'.repeat(30);
    const segB = '王室血案：国王在祭典之夜暴毙，王后与首相失踪，三王子被软禁，边境军情处收到匿名密信。'.repeat(30);
    const segC = '商会崛起：自由港的香料商会垄断南海航线，压价倾销导致小商户纷纷破产，码头罢工持续月余。'.repeat(30);
    pq.importPrequel([segA, segB, segC].join('\n\n'));
    // 预算只够 1-2 片
    const out = pq.buildInjection(
        {
            text: '匿名密信是谁送出的',
            branches: [{ key: 'latestUser', text: '匿名密信 王室 血案 边境军情处', weight: 0.65 }]
        },
        { baseChars: 900, tokenBase: 400, enabled: true }
    );
    assert.ok(out, '应有注入');
    assert.ok(out.includes('【前情片段'), '片段标记');
    assert.ok(out.includes('密信') || out.includes('血案'), '应选中王室血案相关片段，实际: ' + out.slice(0, 200));
    assert.ok(!out.includes('香料商会'), '不应注入不相关的商会片段');
    // 预算约束
    const charBudget = Math.floor(Math.max(600, 900) * 0.3);
    const tokenBudget = Math.min(1200, Math.floor(Math.max(200, 400) * 0.3));
    assert.ok(out.length <= Math.min(charBudget, tokenBudget * 4), `超预算: ${out.length} > ${Math.min(charBudget, tokenBudget * 4)}`);
});

// ── 4. 无命中尾部兜底 ──
test('=== 4. 无命中时兜底注入尾部两段（fallbackToTail） ===', () => {
    const { PrequelSystem } = extractClasses();
    const pq = new PrequelSystem();
    const seg1 = '旧档案甲：山川河流地形志，东有沧海，西有流沙，北境多雪。'.repeat(40);
    const seg2 = '旧档案乙：历年税赋账目，麦三千石，绢八百匹，盐铁各五百斤。'.repeat(40);
    const seg3 = '旧档案丙：最新情报，公主已于上月初八离开王都，去向不明，护卫仅三人。'.repeat(40);
    pq.importPrequel([seg1, seg2, seg3].join('\n\n'));
    // 查询用完全不相干的词（与片段无 BM25 重叠）
    const out = pq.buildInjection(
        { text: '量子纠缠实验报告', branches: [{ key: 'latestUser', text: '量子纠缠实验超导粒子对撞', weight: 0.65 }] },
        { baseChars: 900, tokenBase: 400, enabled: true }
    );
    assert.ok(out, '无命中也应有兜底注入');
    assert.ok(out.includes('公主已于上月初八离开王都'), '兜底应取尾部（最新状态）片段');
});

// ── 5. 导入/导出/清除往返 ──
test('=== 5. importPrequel/export/import 往返 + 截断保护 ===', () => {
    const { PrequelSystem } = extractClasses();
    const pq = new PrequelSystem();
    const r = pq.importPrequel('前情文本内容。\r\n第二行。');
    assert.ok(r.ok, '导入成功');
    assert.strictEqual(pq.text, '前情文本内容。\n第二行。', 'CRLF 归一化');
    const snap = pq.export();
    const pq2 = new PrequelSystem();
    pq2.import(snap);
    assert.strictEqual(pq2.text, pq.text, '导出导入往返一致');
    assert.strictEqual(pq2.importedAt, pq.importedAt, 'importedAt 保持');
    // 空导入
    assert.strictEqual(pq.importPrequel('   ').ok, false, '空白导入拒绝');
    pq.clearPrequel();
    assert.strictEqual(pq.text, '', '清除');
    // 超长截断
    const big = new PrequelSystem();
    const rb = big.importPrequel('甲'.repeat(500000));
    assert.ok(rb.truncated && rb.chars <= big.MAX_SOURCE_CHARS, '超长截断保护');
});

// ── 6. 接线静态检查 ──
test('=== 6. 生成路径/持久化/导入/UI 接线静态检查 ===', () => {
    // 生成路径：inj2 追加前情
    assert.ok(src.includes('const prequelInj = this.buildPrequelInjection(query)'), 'recallMemory 生成路径接线');
    assert.ok(src.includes("if (prequelInj) inj2 = inj2 ? (inj2 + '\\n' + prequelInj) : prequelInj;"), 'inj2 合并前情');
    // 持久化
    assert.ok(src.includes('prequel: this.prequel ? this.prequel.export() : { text: \'\' }'), 'collectExport 持久化');
    assert.ok(src.includes('engine.prequel.import(data.prequel)'), 'storage.load 导入（v3.138 起在 restoreFromPayload 单真源内）');
    // 助手方法读取配置
    assert.ok(src.includes('enabled: this.config.config.prequelEnabled !== false'), 'prequelEnabled 门控');
    assert.ok(src.includes('baseChars: Number(this.config.config.injectionBudget) || 3000'), 'injectionBudget 联动');
    // UI 接线
    const ui = __lsUI(f => fs.readFileSync(path.join(__dirname, '../' + f), 'utf-8'));
    assert.ok(ui.includes("data-view=\"prequel\""), 'UI 状态卡片');
    assert.ok(ui.includes("viewType === 'prequel'"), 'UI prequel 视图');
    assert.ok(ui.includes("ls-pq-save"), 'UI 保存按钮绑定');
    assert.ok(ui.includes("ck('prequelEnabled'"), 'UI 设置开关');
    // [v3.138] CP-L2: UI 恢复收编 restoreFromPayload 单真源（内含 prequel 分支）+ 显式重建路径
    assert.ok(ui.includes('this.engine.restoreFromPayload(data'), 'UI 导入走单真源');
    /* [v3.236.0] R4-B：快照恢复面板的 14 行手抄 import 已收编（含 `engine.prequel.import(data.prequel)`）。
     *   原断言「UI 里必须有显式 prequel import」在收编后成了**过时判据**（它在保护手抄清单）。
     *   现在守两件更强的事：① 单真源内仍有 prequel 分支；② prequel 在**清空面**也被登记
     *   （修前它属于 16 个「从未被清空触达」的面之一）。 */
    assert.ok(idxSrc.includes('engine.prequel.import('), '单真源内仍须有 prequel 分支');
    const crBlock = idxSrc.slice(idxSrc.indexOf('clearRuntimeMemory() {'), idxSrc.indexOf('snapshotClearCoverage() {'));
    assert.ok(crBlock.includes("'prequel'"), '清空面必须登记 prequel（缺它 = 用户看到「已清空」而前情还在）');
    assert.ok(crBlock.includes('clearPrequel'), 'prequel 有语义精确的真清空入口（clearPrequel），不得用裸赋值代替');
    // manifest 版本
    const mani = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf-8'));
    // [v3.92] 真不变量是「index.js VERSION == manifest.version」，而非等于某个字面量
    assert.strictEqual(mani.version, vMatch[1], `manifest(${mani.version}) 与 index.js VERSION(${vMatch[1]}) 漂移`);
});