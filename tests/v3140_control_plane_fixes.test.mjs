// tests/v3140_control_plane_fixes.test.mjs
// [v3.140] P0 控制平面正确性复核：确认时机 / 版本判旧 / 结构化恢复结果
import { test } from 'node:test';
import assert from 'node:assert/strict';
/* [v3.487.0] `restoreFromPayload` 的方法体新增了两个闭包依赖（`archiveOriginVerdictOf` /
 *   `ARCHIVE_ORIGIN_KEY`，串档闸）。抠方法体的夹具必须把新依赖一并注入 —— 与历次新增依赖同法
 *   （ARCHIVE_SCHEMA_VERSION / ARCHIVE_TOP_LEVEL_KEY_SET / PLUGIN_NAME 都是这么加进来的）。
 *   传的是**真实现**，不是桩：夹具若拿桩顶替，串档闸就永远测不到。 */
import { createRequire as __createRequire } from 'node:module';
const __POPS = __createRequire(import.meta.url)('../engine-persistence-ops.js');
const ARCHIVE_ORIGIN_DEPS = [__POPS.archiveOriginVerdictOf, __POPS.ARCHIVE_ORIGIN_KEY];
import { readFileSync } from 'node:fs';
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
const src = __hostSurface();
/* [v3.264.0 A1 第五刀] StorageManager 已外移 memory-organs.js：「从 index.js 抽 save 方法」的抽取面改读该模块（语义一字不改）。
 *   一个文件里只能有一个真源：凡「从 index.js 抽 StorageManager 方法」的抽取点均改读 memory-organs.js。 */
const orgSrc = readFileSync(new URL('../memory-organs.js', import.meta.url), 'utf8');
/* 真源选择：StorageManager 的方法已不在 index.js，因此用「能在真 index.js 找到就用它、否则用模块」的取源器——而不是把整个抽取器改成只读模块（那会把本文件其余面的真源也换掉）。 */
/* [v3.473.0 · L22-O1 后果修正] compareVersion 等纯函数已外移到 index-helpers.js：
 *   取源器必须认第三个真源，否则「函数搬了家」会被报成「函数不存在」（实测本文件 3 条假红）。
 *   口径不变：**在哪个文件里真存在就读哪个**，不是放宽断言。 */
const helperSrc = readFileSync(new URL('../index-helpers.js', import.meta.url), 'utf8');
const pickSrc = (marker) => (src.includes(marker) ? src : (orgSrc.includes(marker) ? orgSrc : helperSrc));
const ui = __lsUI(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
function extractBraced(marker) {
    const hj = pickSrc(marker);
    const start = hj.indexOf(marker);
    assert.ok(start >= 0, `${marker} 存在`);
    const trimmed = marker.trimEnd();
    const open = trimmed.endsWith('{') ? start + trimmed.length - 1 : hj.indexOf('{', start + marker.length);
    let depth = 0, i = open;
    for (; i < hj.length; i++) {
        if (hj[i] === '{') depth++;
        else if (hj[i] === '}') { depth--; if (depth === 0) break; }
    }
    return hj.slice(open + 1, i);
}
test('v3.140 compareVersion 分段数值比较（修 parseFloat 语义颠倒）', () => {
    const fn = new Function(`return function (a, b) { ${extractBraced('function compareVersion(a, b) {')} }`)();
    assert.equal(fn('3.9', '3.10'), -1, 'parseFloat 口径下 3.9>3.1 是错的，必须 -1');
    assert.equal(fn('3.10', '3.9'), 1);
    assert.equal(fn('3.10.0', '3.10'), 0, '缺失段视为 0');
    assert.equal(fn('3.140.0', '3.140.0'), 0);
    assert.equal(fn('3.140.1', '3.140.0'), 1);
    assert.equal(fn(null, '0'), 0, '空值不炸');
});
test('v3.140 storage.save 仅真实落盘后推进确认（行为级）', async () => {
    const body = extractBraced('async save(chatId, data) {');
    const mk = (saveChat) => {
        const data = { graph: {}, summaries: [], schemaVersion: 1 };
        const stubConsole = { warn() {}, error() {}, log() {} };
        const win = { SillyTavern: { getContext: () => ({ chatMetadata: { extensions: {} }, saveChat }) } };
        const st = { STORAGE_KEY: 'lonsha_memory', _isWriting: false, _pendingWrite: null, _revision: 0, _confirmed: null, _lastWrite: null };
        const fn = new Function('window', 'console', 'errLog', 'ARCHIVE_TOP_LEVEL_KEY_SET', 'STORAGE_FP_FIELDS', 'VERSION', 'PLUGIN_NAME',
            `return async function (chatId, data) { ${body} }`)(win, stubConsole, () => {}, new Set(Object.keys(data)), ['graph'], '3.140.0', 'T');
        return { st, fn, data };
    };
    const a = mk(async () => {});
    assert.equal(await a.fn.call(a.st, 'c1', a.data), true, '落盘成功返回 true');
    assert.equal(a.st._confirmed?.revision, 1, '确认随真实写入推进');
    assert.equal(a.st._lastWrite.status, 'confirmed');
    const b = mk(async () => { throw new Error('disk full'); });
    assert.equal(await b.fn.call(b.st, 'c1', b.data), false, '写失败必须返回 false（旧实现恒 true）');
    assert.equal(b.st._confirmed, null, '写失败不得推进确认');
    assert.equal(b.st._lastWrite.status, 'failed');
    assert.match(b.st._lastWrite.error, /disk full/);
    const c2 = new Function('window', 'console', 'errLog', 'ARCHIVE_TOP_LEVEL_KEY_SET', 'STORAGE_FP_FIELDS', 'VERSION', 'PLUGIN_NAME',
        `return async function (chatId, data) { ${body} }`)(
        { SillyTavern: { getContext: () => ({ chatMetadata: null }) } }, { warn() {}, error() {}, log() {} }, () => {}, new Set(['graph']), ['graph'], '3.140.0', 'T');
    const stC = { STORAGE_KEY: 'k', _isWriting: false, _pendingWrite: null, _revision: 0, _confirmed: null, _lastWrite: null };
    assert.equal(await c2.call(stC, 'c1', { graph: {} }), false, '宿主无 chatMetadata → 未落地 → false');
    assert.equal(stC._confirmed, null, '无落盘证据不得推进确认');
    assert.equal(stC._lastWrite.status, 'failed');
});
test('v3.140 restoreFromPayload 返回结构化结果，单字段失败不吞后续（行为级）', () => {
    const body = extractBraced('restoreFromPayload(data) {');
    const mkEngine = () => {
        const calls = [];
        const eng = {
            storage: { _confirmed: { chatId: 'x', revision: 3 } },
            _loadedChatId: null,
            _bumpEpoch() {},   // [v3.145] CP-L6: 恢复推进变更栅栏（mock 无需真计数）
            graph: { import: (d) => { calls.push('graph'); if (d?.boom) throw new Error('graph import exploded'); } },
            summary: { import: () => calls.push('summary'), lockedFacts: [] },
            clock: { import: () => calls.push('clock') },
            timeline: { import: () => calls.push('timeline') },
            status: { import: () => calls.push('status') },
            opLog: { import: () => calls.push('opLog') },
        };
        const fn = new Function('errLog', 'ARCHIVE_SCHEMA_VERSION', 'ARCHIVE_TOP_LEVEL_KEY_SET', 'archiveOriginVerdictOf', 'ARCHIVE_ORIGIN_KEY', `return function (data) { ${body} }`)(() => {}, 1, new Set(['version', 'graph', 'summaries', 'clock', 'schemaVersion', 'producerVersion', 'extensions', 'exportedAt']), ...ARCHIVE_ORIGIN_DEPS);
        return { eng, fn, calls };
    };
    const ok = mkEngine();
    const r1 = ok.fn.call(ok.eng, { graph: {}, summaries: [], clock: {}, schemaVersion: 1, producerVersion: '3.139.0' }, { source: 'test' });
    assert.equal(r1.ok, true, '全成功 ok=true');
    assert.equal(r1.count, 3);
    assert.deepEqual(r1.restored.sort(), ['clock', 'graph', 'summaries']);
    assert.ok(r1.skipped.includes('timeline'), '缺字段进 skipped');
    assert.equal(r1.source, 'test');
    assert.equal(ok.eng.storage._confirmed, null, '恢复清空确认（等真实落盘重新推进）');
    assert.equal(r1.loadedProducer, '3.139.0', '装载来源版本随结果上报');
    const boom = mkEngine();
    const r2 = boom.fn.call(boom.eng, { graph: { boom: true }, summaries: [], clock: {} });
    assert.equal(r2.ok, false, '单字段失败 ok=false');
    assert.equal(r2.failed[0].key, 'graph');
    assert.match(r2.failed[0].error, /exploded/, '失败原因可定位');
    assert.deepEqual(boom.calls, ['graph', 'summary', 'clock'], '失败后其余字段仍继续恢复');
    assert.equal(r2.count, 2, '计数只算成功项');
    const bad = mkEngine();
    const r3 = bad.fn.call(bad.eng, null);
    assert.equal(r3.ok, false, '非法 payload 明确失败');
    assert.equal(r3.count, 0);
});
test('v3.140 契约三方一致性：collectExport 键 == ARCHIVE_TOP_LEVEL_KEYS == restoreFromPayload 可恢复键', () => {
    const ce = extractBraced('collectExport() {');
    const exported = new Set([...ce.matchAll(/^\s{16}(\w+):/gm)].map(m => m[1]));
    const contract = new Set([.../Object\.freeze\(\[([\s\S]*?)\]\);/.exec(src)[1].matchAll(/'(\w+)'/g)].map(m => m[1]));
    const rp = extractBraced('restoreFromPayload(data) {');
    const restorable = new Set([...rp.matchAll(/_imp\('(\w+)'/g)].map(m => m[1]));
    for (const k of exported) assert.ok(contract.has(k), `契约缺导出键 ${k}`);
    for (const k of contract) assert.ok(exported.has(k), `契约多出不存在键 ${k}`);
    assert.equal(contract.size, exported.size, '契约与导出键数一致');
    for (const k of exported) {
        if (restorable.has(k)) continue;
        assert.ok(['version', 'schemaVersion', 'producerVersion', 'packedAt'].includes(k) || rp.includes(`data.${k}`), `导出键 ${k} 既不可恢复也非版本元数据（A8 单真源破口）`);
    }
    assert.ok(restorable.has('schemaVersion') || rp.includes('Number(data.schemaVersion)'), 'schemaVersion 参与恢复期判读');
});
test('v3.140 判旧用 schemaVersion + compareVersion（不再 Number(插件版本) / parseFloat）', () => {
    const cem = extractBraced('checkEmbeddedMigration() {');
    assert.ok(!/Number\(this\._dataVersion\)/.test(cem), '禁用 Number(版本字符串)');
    assert.ok(!/parseFloat\(emb/.test(cem), '禁用 parseFloat 比较版本');
    assert.match(cem, /Number\(emb\.schemaVersion\)/);
    assert.match(cem, /compareVersion\(VERSION, embProducer\)/);
    assert.match(cem, /localHasData && localNotOlder/, '无本地数据时不得判为“本地更新”而清理');
    /* [v3.264.0 A1 第五刀] 装载身份登记在 storage.load 里，已随 StorageManager 外移。 */
    assert.match(orgSrc, /_loadedChatId = chatId/, 'storage.load 登记装载身份');
    assert.match(src, /this\._loadedChatId === chatId/, 'OMR 护栏用装载身份判定');
    assert.match(src, /_saveDeniedCount < 5/, '连续拒绝有上限（防永久卡死写入）');
});
test('v3.140 嵌入存档用真 STORAGE_KEY（收编 extensions[\'undefined\'] 历史残留）', () => {
    assert.match(src, /const _sk = this\.storage\.STORAGE_KEY;/);
    assert.match(src, /meta\?\.extensions\?\.undefined\?\.embeddedVault/, '读取兼容旧键');
    assert.match(src, /delete meta\.extensions\.undefined\.embeddedVault/, '清理旧键残留');
    assert.ok(!ui.includes('eng.STORAGE_KEY'), 'settings-ui 不再读 engine 上不存在的 STORAGE_KEY');
});
test('v3.140 UI 恢复播报结构化（部分失败不再报成功，空恢复不清副本）', () => {
    assert.match(ui, /_rr\.count\) \{ toast\('.*保持原状/);
    assert.match(ui, /部分恢复|部分导入/);
    assert.match(ui, /_rn\.failed\.length/, '文件导入也播报失败字段');
});
