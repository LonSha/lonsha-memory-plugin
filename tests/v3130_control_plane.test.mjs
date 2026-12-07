// tests/v3130_control_plane.test.mjs
// [v3.130] stbme 控制平面分离（持久化单真源）+ baibai 正文时间标签协议闭环
// 验证：① OMR 主保存走 collectExport 单真源（手写清单废除）
//      ② collectExport 补齐漂移键、load 补齐恢复面（存↔读对称）
//      ③ extractDualTimeTags 解析诊断 + 时钟校准接线 + 协议健康统计
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const srcRaw = __hostSurface();
/* [v3.266.0 A1 第六刀] MemoryGraph / SummarySystem / GameClock / CharacterState 已外移
 *   memory-core.js：本文件的类抽取面与静态面改读「入口 + 该模块」合看（语义一字不改，
 *   只换被读的文件面；不放宽：每一条仍须在场）。 */
const src = srcRaw + String.fromCharCode(10) + readFileSync(new URL('../memory-core.js', import.meta.url), 'utf8');
const ui = __lsUI(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
/* [v3.259.0 A1 第四刀] RelativeTimeHelper 已外迁 memory-books.js：本档③（extractDualTimeTags 解析诊断）
 *   的真源随之搬走。口径同仓内既有范式：语义一字不改，只换被读的文件。 */
const bkSrc = readFileSync(new URL('../memory-books.js', import.meta.url), 'utf8');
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
const require_ = createRequire(import.meta.url);
const MB = require_(new URL('../memory-books.js', import.meta.url).pathname);
/* [v3.279.0 O7] 真模块装载：下面③的解析诊断直接跑 memory-books.js 的真 RelativeTimeHelper
 *   （原为「从模块源码抠方法体 + 函数串重放」，那是第二个实现）。 */

function vnum(s) {
    const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)/.exec(String(s || '').trim());
    return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN;
}

/** 花括号配平取整类（返回类声明本身）。 */
function sliceClass(source, name) {
    const at = source.indexOf('class ' + name + ' {');
    assert.ok(at > 0, `找到 class ${name}`);
    let depth = 0, end = -1;
    for (let i = source.indexOf('{', at); i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    assert.ok(end > 0, `class ${name} 花括号闭合`);
    return source.slice(at, end);
}
function extractBraced(marker, from = src) {
    const start = from.indexOf(marker);
    assert.ok(start >= 0, `${marker} 存在`);
    // marker 以 `{` 结尾时末字符即方法开括号（其内部可能含 `opts = {}` 字面量，不能 indexOf 跳过）；
    // 否则从 marker 结束后找第一个开括号
    const trimmed = marker.trimEnd();
    const open = trimmed.endsWith('{') ? start + trimmed.length - 1 : from.indexOf('{', start + marker.length);
    let depth = 0, i = open;
    for (; i < from.length; i++) {
        if (from[i] === '{') depth++;
        else if (from[i] === '}') { depth--; if (depth === 0) break; }
    }
    return from.slice(open + 1, i);
}

test('v3.130 OMR 主保存统一走 collectExport 单真源', () => {
    // [v3.138] CP-L2: 主保存先收集 payload，经持久化确认状态机校验后写入
    assert.match(src, /const _omrPayload = await this\.collectExport\(\)/, 'OMR 主保存调用 collectExport');
    assert.match(src, /await this\.storage\.save\(chatId, _omrPayload\)/, 'OMR 保存 payload');
    // 手写清单废除：`summaries: this.summary.export()` 此前出现 2 次（collectExport + OMR 各一），现应只剩 1
    const n = [...src.matchAll(/summaries: this\.summary\.export\(\)/g)].length;
    assert.equal(n, 1, `手写保存清单应已废除（现出现 ${n} 次）`);
    // 保存地面真源在 OMR 路径登记
    assert.match(src, /this\.recordSaveSource\('realtime', message\.index/);   // [v3.131] 保存来源登记方法化
});

test('v3.130 collectExport 补齐漂移键，load 补齐恢复面', () => {
    const ce = extractBraced('collectExport() {');
    for (const k of ['deltaBook:', 'cse:', 'pulse:', 'outline:', 'pairMem:', 'lockedFacts:', 'recallSourceStats:', 'timelineCursorChatId:', 'timelineCursorFingerprint:', 'lastSave:']) {
        assert.ok(ce.includes(k), `collectExport 应含 ${k}`);
    }
    const ld = extractBraced('restoreFromPayload(data) {');   // [v3.138] CP-L2: 恢复面单真源
    for (const k of ['deltaBook', 'cse', 'pulse', 'outline', 'pairMem', 'moneyLedger', 'cards', 'conflicts', 'lockedFacts', 'recallSourceStats', 'lastSave']) {
        assert.ok(ld.includes(`data.${k}`), `load 应恢复 data.${k}`);
    }
    // 游标身份随存档走
    assert.match(src, /timelineCursorChatId: this\._timelineCursorChatId/);
});

test('v3.130 extractDualTimeTags 解析诊断（成对/半对/坏标签）', () => {
    /* [v3.259.0 A1 第四刀] 真源已搬到 memory-books.js（宿主不再内联这个类） */
    /* [v3.279.0 O7] 真类实例：直接调真 extractDualTimeTags（原为抠方法体 + new Function 重放） */
    const rth = new MB.RelativeTimeHelper();
    const fn = (text) => rth.extractDualTimeTags(text);
    const ok = fn('<bbs_start>2026/9/15 21:30</bbs_start>正文<bbs_end>2026/9/15 21:45</bbs_end>');
    assert.equal(ok.hasDual, true);
    assert.equal(ok.parseError, null, '数字日期成对无 parseError');
    assert.equal(ok.durationMinutes, 15);
    const half = fn('<bbs_start>2026/9/15 21:30</bbs_start>只有一半');
    assert.equal(half.hasDual, false);
    assert.equal(half.parseError, 'half-pair', '半对应标 half-pair');
    const bad = fn('<bbs_start>某天</bbs_start>x<bbs_end>次日</bbs_end>');
    assert.equal(bad.hasDual, true);
    assert.match(bad.parseError, /unparseable|empty/, '无法定位的模糊说法应标 unparseable');
});

test('v3.130 时间标签→时钟校准接线与协议健康统计', () => {
    // 校准调用存在且用 end 的日期部分
    assert.match(src, /正文时间标签校准时钟/);
    assert.match(src, /this\.clock\.setTime\(\{ date: _endD/);
    // GameClock 构造器/getSnapshot/import 三处都有 timeTagStats
    const ctor = src.slice(src.indexOf('class GameClock'), src.indexOf('setTime(opts'));
    assert.match(ctor, /timeTagStats = \{ total: 0, paired: 0, unparseable: 0, calibrated: 0 \}/);
    /* [v3.266.0 A1 第六刀] 「取真源份」：退路类 CoreFallback 也有同名 getSnapshot()（退路必须与真实现同形），
     *   故合看面上第一个命中会落在退路上—— 本条改指 memory-core.js 真源。 */
    const CORE_REL = readFileSync(new URL('../memory-core.js', import.meta.url), 'utf8');
    const snap = extractBraced('getSnapshot() {', CORE_REL);
    assert.match(snap, /timeTagStats/);
    // [v3.259.0 A1 第四刀] PlotTimeline 已外迁，不能再当 GameClock 的切片边界；
    //   改用花括号配平（边界由代码结构决定，不由「下一个类的名字」决定）。
    const gcls = sliceClass(src, 'GameClock');
    const gImp = gcls.slice(gcls.indexOf('import(data) {'));
    assert.match(gImp, /data\.timeTagStats/, 'GameClock.import 应恢复 timeTagStats');
    // OMR 里的统计入口
    assert.match(src, /this\.clock\.timeTagStats \|\| \(this\.clock\.timeTagStats = /);
    // 诊断面板展示
    assert.match(ui, /时间标签协议/);
});

test('v3.136 设置面板导出/导入收口单真源', () => {
    const ui = __lsUI(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
    assert.match(ui, /const data = await this\.engine\.collectExport\(\)/, '导出走 collectExport');
    assert.ok(!ui.includes('summaries: this.engine.summary.export()'), '手写导出清单已废除');
    // [v3.138] CP-L2: UI 导入收编 restoreFromPayload 单真源（键覆盖由单真源保证）
    assert.match(ui, /this\.engine\.restoreFromPayload\(data[,)]/, 'UI 导入走单真源');
    const rps = extractBraced('restoreFromPayload(data) {');
    for (const k of ['deltaBook', 'cse', 'pulse', 'outline', 'pairMem', 'moneyLedger', 'cards', 'conflicts', 'opLog', 'clock']) {
        assert.ok(rps.includes(`data.${k}`), `恢复单真源含 ${k}`);
    }
});

test('v3.130 版本三处同步', () => {
    // [v3.203.0] 硬等号交本版接管。此处只守三源互等 + 不低于本测试所属版本。
    const m = /const VERSION = '([^']+)'/.exec(src);
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(m[1], manifest.version);
    assert.equal(manifest.version, pkg.version);
    assert.ok(vnum(m[1]) >= vnum('3.130.0'), 'index.js 版本 ' + m[1] + ' >= 3.130.0');
});
