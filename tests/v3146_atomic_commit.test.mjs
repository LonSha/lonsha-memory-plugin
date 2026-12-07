// tests/v3146_atomic_commit.test.mjs
// [v3.146] CP 原子提交边界：恢复部分失败自动回滚到恢复前快照（不留半套状态）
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
const src = __hostSurface() + String.fromCharCode(10) + readFileSync(new URL('../memory-config.js', import.meta.url), 'utf8');
const ui = __lsUI(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
/* [v3.264.0 A1 第五刀] storage.load 已随 StorageManager 外移 memory-organs.js：
 *   凡「从 index.js 抽 StorageManager 方法」的抽取面改读该模块（语义一字不改）。 */
const orgSrc = readFileSync(new URL('../memory-organs.js', import.meta.url), 'utf8');
function extractBraced(marker) {
    const start = src.indexOf(marker);
    assert.ok(start >= 0, `${marker} 存在`);
    let depth = 0, i = src.indexOf('{', start + marker.length - 1);
    const open = i;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(open + 1, i);
}
const KEYS = ['version', 'graph', 'summaries', 'clock', 'schemaVersion', 'producerVersion', 'extensions', 'exportedAt', 'lastSave'];
// 构造真实可运行的 restoreFromPayload（含 self 递归），clock 导入故意抛错
function mk({ atomic = true } = {}) {
    const calls = [];
    const body = extractBraced('restoreFromPayload(data) {');
    const fn = new Function('errLog', 'ARCHIVE_SCHEMA_VERSION', 'ARCHIVE_TOP_LEVEL_KEY_SET', 'PLUGIN_NAME', 'archiveOriginVerdictOf', 'ARCHIVE_ORIGIN_KEY',
        `return function (data) { ${body} }`)(() => {}, 1, new Set(KEYS), 'TEST', ...ARCHIVE_ORIGIN_DEPS);
    const eng = {
        storage: { _confirmed: { chatId: 'c', revision: 7 } },
        config: { config: { atomicRestoreEnabled: atomic } },
        _archiveExtensions: {}, _mutationEpoch: 0,
        _bumpEpoch() { this._mutationEpoch++; },
        graph: { import: (d) => calls.push('graph=' + (d?.v || '?')) },
        summary: { import: () => calls.push('summary'), lockedFacts: [] },
        clock: { import: (d) => { calls.push('clock=' + (d?.v || '?')); if (d?.boom) throw new Error('clock boom'); } },
        collectExport: () => ({ graph: { v: 'OLD' }, clock: { v: 'OLD' }, summaries: [], schemaVersion: 1, producerVersion: '3.146.0' }),
    };
    eng.restoreFromPayload = function (data, opts) { return fn.call(this, data, opts); };
    return { eng, fn, calls };
}
const BAD = { graph: { v: 'NEW' }, clock: { v: 'NEW', boom: true }, summaries: [], schemaVersion: 1 };
test('v3.146 部分失败 + snapshot → 自动回滚到恢复前快照（旧值重新装入）', () => {
    const { eng, calls } = mk();
    const r = eng.restoreFromPayload(BAD, { source: 'file-import', snapshot: true });
    assert.equal(r.ok, false, '仍如实报告失败');
    assert.equal(r.rolledBack, true, '标记已回滚');
    assert.ok(r.rollback.restored >= 2, `回滚恢复了字段（${JSON.stringify(r.rollback)}）`);
    assert.deepEqual(calls, ['graph=NEW', 'summary', 'clock=NEW', 'graph=OLD', 'summary', 'clock=OLD'], '失败后旧快照被重新装入（非半套）');
    assert.equal(r.loadedProducer, null, '回滚不得把快照的 producerVersion(3.146.0) 写进本次结果（外层字段不被递归污染）');
    assert.equal(eng._lastRestore, r, '面板记录的是原始失败+回滚结果（不被回滚自身覆盖）');
});
test('v3.146 未请求 snapshot 时不抓快照也不回滚（storage.load 语义保持）', () => {
    const { eng, calls } = mk();
    const r = eng.restoreFromPayload(BAD, { source: 'storage-load' });
    assert.equal(r.ok, false);
    assert.equal(r.rolledBack, undefined, '无 snapshot 请求 → 不回滚不标记');
    assert.deepEqual(calls, ['graph=NEW', 'summary', 'clock=NEW'], '不得把旧档装回（防跨聊污染）');
});
test('v3.146 开关关闭退回 v3.145 前行为（可回退）', () => {
    const { eng, calls } = mk({ atomic: false });
    const r = eng.restoreFromPayload(BAD, { source: 'file-import', snapshot: true });
    assert.equal(r.ok, false);
    assert.equal(r.rolledBack, undefined, '开关关闭→不回滚');
    assert.deepEqual(calls, ['graph=NEW', 'summary', 'clock=NEW']);
});
test('v3.146 dryRun 预检不抓快照、不回滚、零副作用', () => {
    const { eng, calls } = mk();
    const r = eng.restoreFromPayload(BAD, { source: 'precheck', dryRun: true, snapshot: true });
    assert.equal(r.dryRun, true);
    assert.equal(r.rolledBack, undefined);
    assert.equal(calls.length, 0, '预检不执行任何 import');
    assert.equal(eng.storage._confirmed.revision, 7, '预检不清确认');
    assert.equal(eng._mutationEpoch, 0, '预检不推栅栏');
});
test('v3.146 全成功路径不触发回滚，快照分支无额外开销泄漏', () => {
    const { eng, calls } = mk();
    const r = eng.restoreFromPayload({ graph: { v: 'NEW' }, clock: { v: 'NEW' }, summaries: [], schemaVersion: 1 }, { source: 'file-import', snapshot: true });
    assert.equal(r.ok, true);
    assert.equal(r.rolledBack, undefined, '成功不回滚');
    assert.deepEqual(calls, ['graph=NEW', 'summary', 'clock=NEW']);
});
test('v3.146 UI 两处用户发起的恢复已请求 snapshot，storage.load 刻意不请求', () => {
    assert.equal((ui.match(/snapshot: true/g) || []).length, 2, '导入 + 嵌入恢复两处抓快照');
    /* [v3.264.0 A1 第五刀] storage.load 已随 StorageManager 外移 memory-organs.js。 */
    assert.match(orgSrc, /restoreFromPayload\(data, \{ source: 'storage-load' \}\)/, 'load 不抓快照');
    assert.match(src, /atomicRestoreEnabled: true/, '配置默认开启');
    assert.match(src, /source: 'auto-rollback:' \+ res\.source/, '回滚来源可追溯');
    assert.match(src, /回滚目标是「上一聊天/, 'load 不抓快照的跨档污染理由已注释在案');
    assert.match(ui, /ck\('atomicRestoreEnabled', '恢复原子提交'/, '开关已进面板（v3113 配置覆盖守卫要求）');
});
test('v3.146 面板可见性：回滚成功/失败未回滚/回滚未见效三态都可查（不留静默）', () => {
    assert.match(ui, /已自动回滚原状态/, '回滚成功可见');
    assert.match(ui, /未回滚（保留半套，可紧急备份恢复）/, '失败但未回滚可见');
    assert.match(ui, /r\.rollbackWarning/, '回滚未见效告警可见');
    /* [v3.236.0] R4-B 交棒：本行原断言「面板段该文案只出现一次」——它锚的是**注入次数**，
     *   而真正要守的是**可见性**（失败面必须能被用户看见）。本版快照恢复面板新增了
     *   「预检 N 面 / 实恢复 M 面」的读数行，行数增加与「重复注入」无关。
     *   细判据已交棒给 tests/v3236_snapshot_restore_and_clear.test.mjs 的 A3（只准一处 + 态来自单真源返回）。 */
    assert.ok(/已自动回滚原状态/.test(ui), '回滚成功态仍须可见');
    assert.match(ui, /ck\('atomicRestoreEnabled', '恢复原子提交'/, '开关已进面板（v3113 配置覆盖守卫要求）');
});
