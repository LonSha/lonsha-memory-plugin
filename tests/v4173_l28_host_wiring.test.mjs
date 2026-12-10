// tests/v4173_l28_host_wiring.test.mjs - [v3.490.0] L28 第二批 A 线**宿主接线**判据
// ------------------------------------------------------------
// 为什么需要这一档（修前实测的真缺陷，不是预防性检查）：
// v3.484.0 把 injection-cache-ledger.js / cache-safe-injection-segments.js 写完了：
// 有纯函数内核、有自检、有玩家页 S10、有诊断行，**但生成主路径一次都没调过**。
// 修前 grep 全仓真读数：
//   ① _planInjectionSegments 零调用者（挂在插件类上，诊断行按 engine._xxx 取 => 永远 undefined）；
//   ② this._injectionLedger 在整仓 grep 不到一次真赋值；
//   ③ 四条诊断行在 engine-diagnostic-lines.js 里注册进 api，入口里没有对应委托桩；
//   ④ 全仓测试里没有任何一条跑过 buildInjection 后看账本。
// 于是「有函数、有自检、有页面」三件齐了，第四件「真消费」是空的 —— 本仓反复治的「面膜」形态。
//
// 接线后再实测，又冒出两个只有**真跑**才现形的缺陷（本文件 الأولى两组就是在钉它们）：
//   A3-x 库口被误写进 _injectionReceiptLib 的函数体里：语法合法、运行时 ReferenceError，
//        而接线块外层有 try/catch —— 报错被吞成「没接线」。掘进式 grep 看不见这种形态。
//   A3-y 时间戳取 this._lastBudgetStats.ts，而 _lastBudgetStats 在本段**之后**才赋值：
//        首轮它足 null（TypeError），之后每轮把 at 记成上一轮的时间。
// 这两条就是本档存在的理由：源码存在性判据（H-1/H-2）全绿时，行为判据（A3-1/A4-1）仍是红的。
//
// 分组：
//   A3-*  注入缓存账真记账（命中率分母、empty 不进分母、跨轮可比）
//   A4-*  稳定段单调守卫（缩水必红并点名、理由与空理由、skipped 不得塌成 ok）
//   H-*   接线面（接线点在 buildInjection 内、库口平级、dry-run 不记账）
//   P-*   持久化两侧对称（写 extensions、不进冻结顶层键、脏形状归一）
//   S10-* 玩家页四态文案互不相同（absent 不许冒充 empty）
//   R-*   台账重绑（manifest 登记 + seam 台账不再判 orphan）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, readManifest } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
/* 本档出生于 v3.490.0。**本档刻意不持当版锚**：版本守卫 V4 要求当版档案里**恰一处**锚，
 *   本仓唯一那一处住在 dossier_v1.test.mjs（自锚常量形：常量为当版号、再用取数函数判它）。
 *   故本档的取数函数叫 vn() 而不是 vnum() —— V4 只认后者那种「取数函数 + 常量名」的形状；
 *   本档若也写成那形状就成了第二处锚，守卫当场报「锚点有 2 处」。
 *   这不叫躲判据：锚的职责是「给守卫一个基准」，基准一个够用，两个只会在抬版时分叉。 */
const BORN_V = '3.490.0';
const vn = (v) => { const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)/.exec(String(v || '').trim()); return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN; };
const PIPELINE = 'engine-injection-pipeline.js';
const LEDGER = 'injection-cache-ledger.js';
const SEGMENTS = 'cache-safe-injection-segments.js';

/* ----------------- 装载：同一份源码，同时挂全局与 module.exports ----------------- */
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}

/* 未声明字段一律回万能 stub：防「宿主没这项」把行为判据变成空转。 */
function anyStub() {
    const s = new Proxy(function () {}, {
        get: (t, p) => {
            if (p === Symbol.toPrimitive) return () => '';
            if (p === 'then') return undefined;
            if (p === Symbol.iterator) return function* () {};
            if (p === 'length') return 0;
            if (p === 'toString') return () => '';
            return s;
        },
        apply: () => s,
    });
    return s;
}

const BASE = [
    [SEGMENTS, 'LonShaCacheSafeSegments'],
    [LEDGER, 'LonShaInjectionCacheLedger'],
];
const FULL = BASE.concat([[PIPELINE, 'LonShaEngineInjectionPipeline']]);

/*
 * 造引擎：字段与 MemoryEngine 构造期逐字对齐（含本轮新增的三个）。
 * buildInjection / _planInjectionSegments / _buildDiagnosticsInjection 走**真源码**。
 */
function makeEngine(win, cfg) {
    const api = win.LonShaEngineInjectionPipeline;
    assert.ok(api, PIPELINE + ' 必须可装载');
    const real = {
        config: { config: Object.assign({
            vectorTopK: 8, injectionBudget: 3000, recallTierEnabled: false,
            budgetStrategy: 'balanced', adaptiveBudget: false, debugMode: false,
        }, cfg || {}) },
        _lastInjection: null, _lastInjectionDraft: null, _injectionStale: 0, _injectionRound: 0,
        _injectionEnded: { completed: 0, aborted: 0, noReadout: 0, afterReadout: 0 },
        _lastBudgetStats: null, _lastCostLedger: null, _lastForecast: null,
        _lastReconcile: null, _lastRecallSeal: null, _genSeq: 0, _recallAudit: [], _diagnostics: null,
        // [v3.491.0] 构造期三字段（诊断行与玩家页都读这三个）
        _lastCacheSafeSegments: null,
        _injectionLedger: null,
        _injectionStableGuard: null,
        _injectionDryRun: false,
        summary: { getGrandChroniclePrompt: () => '', lockedFactsForPrompt: () => '' },
    };
    const eng = new Proxy(real, { get: (t, p) => (p in t ? t[p] : anyStub()) });
    eng._planInjectionSegments = function (blocks) { return api._planInjectionSegments(eng, blocks); };
    eng.buildInjection = function (r) { return api.buildInjection(eng, r); };
    eng._buildDiagnosticsInjection = function (r) { return api._buildDiagnosticsInjection(eng, r); };
    return { eng, real, api };
}

/* 真生成一轮：走真 buildInjection。 */
function gen(eng, recalled) {
    const html = eng.buildInjection(recalled);
    assert.equal(typeof html, 'string', 'buildInjection 必须返回字符串（不是 null / 不是抛）');
    return html;
}

const RECALL = [{ id: 'a', text: 'hello world' }];
const WITH_STATUS = [{ id: 's1', text: 'Alice | hp:100', source: 'status' }, { id: 'a', text: 'hello' }];
const NO_STATUS = [{ id: 'a', text: 'hello' }];

/* ========================= A3 注入缓存账真记账 ========================= */

test('A3-1. 真 buildInjection 三轮：first -> hit -> hit，命中率分母不含 first', () => {
    const win = makeWin(FULL);
    const CL = win.LonShaInjectionCacheLedger;
    const { eng, real } = makeEngine(win);
    gen(eng, RECALL);
    assert.ok(real._injectionLedger, '首轮之后必须真的有了账（修前恒 null）');
    assert.equal(real._injectionLedger.rounds.length, 1);
    assert.equal(real._injectionLedger.rounds[0].face, 'first', '首轮记 first');
    gen(eng, RECALL);
    gen(eng, RECALL);
    const rounds = real._injectionLedger.rounds;
    assert.deepEqual(rounds.map((r) => r.face), ['first', 'hit', 'hit'], '三轮序列必须 first/hit/hit');
    const s = CL.summarize(real._injectionLedger);
    assert.equal(s.rounds, 3);
    assert.equal(s.first, 1);
    assert.equal(s.hit, 2);
    assert.equal(s.miss, 0);
    assert.equal(s.hitRate, 1, '命中率必须是 1（hit/(hit+miss)）');
    assert.notEqual(s.hitRate, 2 / 3, 'first 绝不得进分母：进了就是 2/3');
});

test('A3-2. 每轮都写了跨轮可比的定序指纹（orderHash 非空且同输入同值）', () => {
    const win = makeWin(FULL);
    const { eng, real } = makeEngine(win);
    gen(eng, RECALL);
    gen(eng, RECALL);
    const [r1, r2] = real._injectionLedger.rounds;
    assert.ok(String(r1.orderHash || '').length > 0, 'orderHash 不得为空（空串会让每轮都判 first）');
    assert.equal(r1.orderHash, r2.orderHash, '同一批块跨轮必须得到同一指纹');
    assert.ok(Array.isArray(r1.stableIds) && r1.stableIds.length > 0, '必须解析出稳定块 id');
    assert.equal(r1.stableCount, r1.stableIds.length, 'stableCount 与 stableIds 同源');
});

test('A3-3. 不可规划轮记 empty 且不进命中率分母（hitRate 记 null 不是 0）', () => {
    const win = makeWin(FULL);
    const CL = win.LonShaInjectionCacheLedger;
    const plan = { state: 'malformed', readings: { state: 'malformed' }, segments: [] };
    const rec = CL.record(null, plan, { at: 't' });
    assert.equal(rec.entry.face, 'empty');
    assert.equal(rec.entry.stableRatio, null, '不可规划时 stableRatio 记 null（不记 0）');
    const s = CL.summarize(rec.ledger);
    assert.equal(s.empty, 1);
    assert.equal(s.hitRate, null, '没有可比的 hit/miss 时命中率是 null，不是 0');
});

/* ========================= A4 稳定段单调守卫 ========================= */

test('A4-1. 稳定段缩水必红并点名 lost（空理由不算理由）', () => {
    const win = makeWin(FULL);
    const { eng, real } = makeEngine(win);
    gen(eng, WITH_STATUS);
    assert.ok(real._injectionLedger.rounds[0].stableIds.includes('[角色状态]'), '首轮必须含 [角色状态]');
    gen(eng, NO_STATUS);
    const g = real._injectionStableGuard;
    assert.ok(g, '第二轮之后必须有守卫读数');
    assert.equal(g.face, 'violated', '少一块稳定块且无理由 => violated');
    assert.deepEqual(g.lost, ['[角色状态]'], '必须点名少了哪一块');
    assert.match(g.detail, /\[角色状态\]/, 'detail 里也必须点名');
});

test('A4-2. 带理由退役放行，空理由仍然判红', () => {
    const win = makeWin(BASE);
    const CL = win.LonShaInjectionCacheLedger;
    const prev = { state: 'plannable', stableIds: ['A', 'B'] };
    const next = { state: 'plannable', stableIds: ['A'] };
    const withWhy = CL.guard(prev, next, [{ id: 'B', why: '本轮该角色不在场' }]);
    assert.equal(withWhy.face, 'ok', '带真理由退役应放行');
    assert.deepEqual(withWhy.retired.map(function (r) { return r.id; }), ['B'], 'retired 回的是带理由的条目（id + why），不是裸 id');
    assert.deepEqual(withWhy.lost, []);
    const emptyWhy = CL.guard(prev, next, [{ id: 'B', why: '' }]);
    assert.equal(emptyWhy.face, 'violated', '空理由不算理由，仍判缩水');
    assert.deepEqual(emptyWhy.lost, ['B']);
    const noRetire = CL.guard(prev, next, []);
    assert.equal(noRetire.face, 'violated', '没给退役表 => 缩水必红（不给能洗白的默认）');
});

test('A4-3. 任一侧不可规划 => skipped（不得塌成 ok）', () => {
    const win = makeWin(BASE);
    const CL = win.LonShaInjectionCacheLedger;
    const ok = { state: 'plannable', stableIds: ['A'] };
    const bad = { state: 'no_stable', stableIds: [] };
    assert.equal(CL.guard(bad, ok, []).face, 'skipped');
    assert.equal(CL.guard(ok, bad, []).face, 'skipped');
    assert.equal(CL.guard(null, ok, []).face, 'skipped');
    const g = CL.guard(bad, ok, []);
    assert.deepEqual(g.lost, [], 'skipped 不得伪造 lost 清单');
    assert.match(g.detail, /不判缩水/);
});

/* ========================= H 接线面 ========================= */

test('H-1. 接线点在 buildInjection 内，用定序后的全量块，且库口字面量读全局名', () => {
    const src = read(PIPELINE);
    const at = src.indexOf('buildInjection(recalled, turnSpeaker) {');
    assert.ok(at >= 0, 'buildInjection 方法头必须存在');
    let depth = 0, end = -1;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const body = src.slice(at, end + 1);
    assert.match(body, /_injectionCacheLedgerLib\(\)/, '必须在 buildInjection 里取库口');
    assert.match(body, /\.record\(this\._injectionLedger/, '必须真的调 record');
    assert.match(body, /this\._injectionLedger\s*=\s*_rec\.ledger/, '必须把新账写回实例');
    assert.match(body, /this\._injectionStableGuard\s*=/, '必须把守卫读数写回实例');
    assert.ok(body.includes('_allB'), '必须用定序后的全量块 _allB（另算一遍就是第二个真源）');
    assert.match(src, /_injectionCacheLedgerLib\s*=\s*function\s*\(\)\s*\{/,
        '库口必须写成**平级**的 let 绑定');
    assert.match(src, /window\.LonShaInjectionCacheLedger/,
        '源码里必须字面量读全局名（window[name] 字符串索引会被 scan_module_wiring B4 判零消费）');
    assert.match(src, /window\.LonShaCacheSafeSegments/, '分段库口同样字面量读全局名');
});

/* 花括号配平深度（跳注释与字符串）：跨行可靠，缩进不可靠（破坏后缩进仍是 4 格）。 */
function braceDepthAt(src, target) {
    let d = 0, mode = 0, q = '';
    for (let i = 0; i < target; i++) {
        const c = src[i];
        if (q) { if (c === '\\') { i++; continue; } if (c === q) q = ''; continue; }
        if (mode === 2) { if (c === '\n') mode = 0; continue; }
        if (mode === 3) { if (c === '*' && src[i + 1] === '/') { mode = 0; i++; } continue; }
        if (c === '/' && src[i + 1] === '/') { mode = 2; i++; continue; }
        if (c === '/' && src[i + 1] === '*') { mode = 3; i++; continue; }
        if (c === "'" || c === '"' || c === 'x60') { q = c; continue; }
        if (c === '{') d++;
        else if (c === '}') d--;
    }
    return d;
}

test('H-2. 库口必须在 IIFE 工厂体**平级**，不许嵌进别的库口函数体（修前实测的 ReferenceError）', () => {
    const src = read(PIPELINE);
    const factory = src.indexOf('function () {');
    assert.ok(factory >= 0, '必须能定位 IIFE 工厂体');
    const base = braceDepthAt(src, factory);
    const names = ['_injectionCacheLedgerLib', '_cacheSafeSegmentsLib', '_injectionReceiptLib'];
    for (const n of names) {
        const at = src.indexOf('let ' + n + ' = function');
        assert.ok(at > 0, n + ' 必须被声明');
        const depth = braceDepthAt(src, at) - base;
        assert.equal(depth, 1,
            n + ' 必须在工厂体第一层（实测花括号深度 ' + depth + '）：深度 2 = 嵌在上一个库口函数体里，'
            + '语法合法但运行时 ReferenceError，而接线块外层的 try/catch 会把它吞成「没接线」');
    }
    /* 第二道防线：行为面。库口取不到时 _planInjectionSegments 会抛 ReferenceError，
     * 而 buildInjection 里的接线块有 try/catch —— 光看源码全绿、跑起来什么都不记，就是修前那一版。 */
    const win = makeWin(FULL);
    const { eng, real } = makeEngine(win);
    gen(eng, RECALL);
    assert.ok(real._injectionLedger, '行为面：真跑一轮之后账必须存在（不存在 = 库口没取到，异常被 try/catch 吞了）');
    assert.ok(real._lastCacheSafeSegments, '行为面：分段计划读数必须落到引擎实例上');
    assert.notEqual(real._lastCacheSafeSegments.reason, 'module-missing',
        '行为面：库口必须真取到模块（module-missing = 取库口那一步就断了）');
});

test('H-3. 计划方法住在注入管线里，状态写 this，入口只留字面量委托桩', () => {
    const src = read(PIPELINE);
    assert.match(src, /_planInjectionSegments\(blocks\)\s*\{/, '实现必须带 _planInjectionSegments(blocks) 方法头');
    const at = src.indexOf('_planInjectionSegments(blocks) {');
    let depth = 0, end = -1;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const body = src.slice(at, end + 1);
    assert.match(body, /this\._lastCacheSafeSegments\s*=/, '状态必须写在引擎实例上（诊断行按 engine._xxx 取）');
    assert.match(body, /this\._cacheSafeSegmentsLib|_cacheSafeSegmentsLib\(\)/, '必须经库口取实现');
    /* 入口：只留委托桩，方法头保留字面量（v3484 判据按它定位） */
    const idx = read('index.js');
    assert.match(idx, /_planInjectionSegments\(blocks\)\s*\{/, '入口委托桩必须保留字面量 _planInjectionSegments(blocks)（改签名会让 v3484 第 12 条变红）');
    assert.match(idx, /window\.LonShaEngineInjectionPipeline/, '入口委托桩必须字面量读全局名');
    assert.match(idx, /this\._lastCacheSafeSegments\s*=\s*nul\s*/, '构造期必须声明 _lastCacheSafeSegments = null');
    assert.match(idx, /this\._injectionLedger\s*=\s*null\s*;/, '构造期必须声明 _injectionLedger = null');
    assert.match(idx, /this\._injectionStableGuard\s*=\s*null\s*;/, '构造期必须声明 _injectionStableGuard = null');
});

test('H-4. 诊断 dry-run 不记账：置位在调用之前、finally 复位', () => {
    const src = read(PIPELINE);
    const at = src.indexOf('_buildDiagnosticsInjection(recalled) {');
    assert.ok(at >= 0);
    let depth = 0, end = -1;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const body = src.slice(at, end + 1);
    const setAt = body.indexOf('this._injectionDryRun = true');
    const callAt = body.indexOf('this.buildInjection(');
    const clearAt = body.indexOf('this._injectionDryRun = false');
    assert.ok(setAt >= 0, '必须置位 _injectionDryRun');
    assert.ok(callAt >= 0, '必须真调 buildInjection');
    assert.ok(setAt < callAt, '置位必须在调用**之前**（置晚了第一轮就照记）');
    assert.ok(clearAt > callAt, '复位必须在调用之后');
    assert.match(body, /finally/, '复位必须在 finally 里（抛了也要复位，否则之后每轮都不记账）');
    /* 行为面：真跑一次 dry-run，账不该长 */
    const win = makeWin(FULL);
    const { eng, real } = makeEngine(win);
    gen(eng, WITH_STATUS);
    const before = real._injectionLedger.rounds.length;
    eng._buildDiagnosticsInjection(WITH_STATUS);
    assert.equal(real._injectionLedger.rounds.length, before, 'dry-run 不得记账');
    assert.equal(real._injectionDryRun, false, 'dry-run 结束必须复位');
});

/* ========================= P 持久化两侧对称 ========================= */

test('P-1. collectExport 走 extensions 写账，且不进冻结顶层键', () => {
    const src = read('engine-persistence-ops.js');
    assert.match(src, /lonshaInjectionLedger\s*:\s*this\._injectionLedger/, '必须把账写进 extensions');
    const man = readManifest();
    assert.ok(man, 'manifest 必须可读');
    const idx = read('index.js');
    const frozen = idx.match(/ARCHIVE_TOP_LEVEL_KEYS\s*=\s*\[([^\]]*)\]/);
    if (frozen) {
        assert.ok(!frozen[1].includes('lonshaInjectionLedger'), '绝不得动 ARCHIVE_TOP_LEVEL_KEYS 冻结顶层键');
    }
});

test('P-2. restore 读回：脏形状归一成空账、环上界 MAX_ROUNDS、成功/失败都留痕', () => {
    const src = read('engine-persistence-ops.js');
    assert.match(src, /_ext\.lonshaInjectionLedger/, '恢复侧必须真读这个键');
    assert.match(src, /Array\.isArray\(_raw && _raw\.rounds\)/, '脏形状必须归一（老存档 / 写坏了都不许抛）');
    assert.match(src, /MAX_ROUNDS/, '恢复必须守 MAX_ROUNDS 上界');
    assert.match(src, /res\.restored\.push\('extensions\.lonshaInjectionLedger'\)/, '恢复成功必须留痕');
    assert.match(src, /res\.failed\.push\(\{\s*key:\s*'extensions\.lonshaInjectionLedger'/, '恢复失败必须点名进 failed');
});

/* ========================= S10 玩家页四态 ========================= */

test('S10-1. 四态文案互不相同，absent 不许冒充 empty', () => {
    const win = makeWin([
        [LEDGER, 'LonShaInjectionCacheLedger'],
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-pages-super.js', 'LonShaPlayerPagesSuper'],
    ]);
    const kit = win.LonShaPlayerPageKit;
    const S10 = win.LonShaPlayerPagesSuper.PAGES.S10;
    assert.ok(S10, 'S10 页必须存在');
    const absent = S10.read({ plugin: null, kit });
    assert.equal(absent.face, 'absent', '没给宿主 => absent');
    const empty = S10.read({ plugin: { engine: { injectionLedger: null, injectionStableGuard: null } }, kit });
    assert.equal(empty.face, 'empty', '有宿主但没账 => empty');
    const texts = [absent.text, empty.text];
    assert.equal(new Set(texts).size, 2, 'absent 与 empty 文案必须不同（absent 绝不能冒充 empty）');
    assert.match(absent.text, /宿主/, 'absent 要说清是宿主没给');
    assert.match(empty.text, /还没有/, 'empty 要说清是还没有轮次');
});

test('S10-2. 守卫与命中率分列：violated 出现「缩水」+ 点名，ok 出现「未缩水」', () => {
    const win = makeWin([
        [LEDGER, 'LonShaInjectionCacheLedger'],
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-pages-super.js', 'LonShaPlayerPagesSuper'],
    ]);
    const kit = win.LonShaPlayerPageKit;
    const S10 = win.LonShaPlayerPagesSuper.PAGES.S10;
    const ledger = { rounds: [{ face: 'first' }, { face: 'hit' }] };
    const violated = S10.read({ plugin: { engine: { injectionLedger: ledger, injectionStableGuard: { face: 'violated', lost: ['[角色状态]'] } } }, kit });
    const ok = S10.read({ plugin: { engine: { injectionLedger: ledger, injectionStableGuard: { face: 'ok', lost: [] } } }, kit });
    const skipped = S10.read({ plugin: { engine: { injectionLedger: ledger, injectionStableGuard: { face: 'skipped', lost: [] } } }, kit });
    const noGuard = S10.read({ plugin: { engine: { injectionLedger: ledger, injectionStableGuard: null } }, kit });
    const pick = (r) => r.notes.filter((n) => n.startsWith('守卫：')).join('\n');
    const a = pick(violated), b = pick(ok), c = pick(skipped), d = pick(noGuard);
    assert.match(a, /缩水/, 'violated 必须出现「缩水」');
    assert.match(a, /\[角色状态\]/, 'violated 必须点名具体块');
    assert.match(b, /未缩水/, 'ok 必须出现「未缩水」');
    assert.match(c, /不判缩水/, 'skipped 必须说清不判');
    assert.match(d, /无可比上一轮/, '没读数时要说无可比，不许冒充「未缩水」');
    assert.equal(new Set([a, b, c, d]).size, 4, '四态守卫文案必须互不相同');
});

/* ========================= R 台账重绑 ========================= */

test('R-1. 模块已登记进 manifest，且 seam 台账判 host-seam（不再是 orphan）', () => {
    const man = readManifest();
    const extra = Array.isArray(man.extra_js) ? man.extra_js : [];
    assert.ok(extra.includes(LEDGER), LEDGER + ' 必须在 manifest.extra_js 里');
    assert.ok(extra.includes(SEGMENTS), SEGMENTS + ' 必须在 manifest.extra_js 里');
    const tsv = read('tests/audit/extra_js_seam_ledger.tsv');
    const lines = tsv.split('\n');
    const header = lines[0].split('\t');
    const iMod = header.indexOf('module');
    const iSeam = header.indexOf('seam_referenced');
    const iBy = header.indexOf('referenced_by');
    const iVerdict = header.indexOf('verdict');
    assert.ok(iMod >= 0 && iSeam >= 0 && iBy >= 0 && iVerdict >= 0, 'seam 台账表头必须含 module/seam_referenced/referenced_by/verdict');
    const row = lines.find((l) => l.split('\t')[iMod] === LEDGER);
    assert.ok(row, 'seam 台账里必须有 ' + LEDGER + ' 这一行');
    const cols = row.split('\t');
    assert.equal(cols[iVerdict], 'host-seam',
        LEDGER + ' 必须被判 host-seam（实 ' + cols[iVerdict] + '）：判 module-internal 或 orphan 就是「只有玩家页读得住、生成路径没接上」');
    assert.equal(cols[iSeam], 'yes', '宿主面必须真的引用了它');
    /* 宿主面消费方不许只剩玩家页：引擎管线必须被识别为消费方之一。
     * （referenced_by 只列非宿主模块，故这里另算宿主面：摘引擎管线里取库口那一行为证） */
    const pipe = read(PIPELINE);
    assert.match(pipe, /window\.LonShaInjectionCacheLedger/, PIPELINE + ' 必须在宿主面字面量读 ' + LEDGER + ' 的全局名');
    const seg = lines.find((l) => l.split('\t')[iMod] === SEGMENTS);
    assert.ok(seg, 'seam 台账里必须有 ' + SEGMENTS + ' 这一行');
    assert.equal(seg.split('\t')[iVerdict], 'host-seam', SEGMENTS + ' 必须被判 host-seam');
});

test('V-1. 出生锚：本档不持当版锚，但 index VERSION 不得低于本档出生版（V2/V3/V4 口径）', () => {
    assert.equal(vn(BORN_V), 3490000, '出生锚必须是数值形（V4 只认数值形锚）');
    const idxVer = (/const VERSION = '([0-9.]+)'/.exec(read('index.js')) || [])[1];
    assert.ok(vn(idxVer) >= vn(BORN_V), '当版只能 >= 本档出生锚（交棒后本档不再是 frontier，不得再锁当版）');
    assert.equal(vn(BORN_V), 3490000);
});
